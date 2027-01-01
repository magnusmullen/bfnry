"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AccountControl } from "../social/AccountControl";
import { api, errorText, type Me } from "../social/client";
import {
  BLANK, blankSkin, brushTexels, changeModel, CLEAR, clearArea, copyArea, faceRect, FACES, fillTexels, fromHex, importSkin, mirrorTexel, netRect, netTexel, paint, partCenter, PARTS, partSize, pickTexel,
  randomBuffoon, readTexel, SIZE, speckle, stampClip, swapHead, toHex, type Camera, type Clip, type Layer, type Part, type Rect, type Skin, type Texel,
} from "./engine";
import { createView } from "./view3d";

type Tool = "brush" | "eraser" | "fill" | "picker" | "select";
type Point = { x: number; y: number };
type Stroke = Point & { before: Skin; painted: Set<string>; locate: (point: Point) => Texel | null };

/** Squares picked up off the skin: what was under them, and the skin they were last put down on. */
type Lifted = { clip: Clip; base: Skin; result: Skin };
type Selection = Rect & { part: Part; layer: Layer; lifted?: Lifted };

const PART_NAMES: Record<Part, string> = { head: "Head", body: "Body", rightArm: "Right arm", leftArm: "Left arm", rightLeg: "Right leg", leftLeg: "Left leg" };
const TOOLS: Record<Tool, string> = { brush: "Brush", eraser: "Eraser", fill: "Fill", picker: "Pick color", select: "Select" };
const COLORS = [
  "#f6d3b8", "#eab68f", "#c98a5e", "#9a623c", "#6d4229", "#2b211d", "#ffffff", "#c9d3d8", "#7b8791", "#33363f", "#e8505b", "#a52a3a",
  "#ff9f45", "#ffe06f", "#75d95b", "#3c8a4a", "#2fb8a6", "#4dc7e7", "#2f7fd1", "#2c4a78", "#8d6be8", "#5b3a9e", "#f58fc4", "#6b4d33",
];
const UNDO_STEPS = 60;
const STORAGE_KEY = "bfnry-skin";
const START_ANGLE = { yaw: -.5, pitch: .16 };

function loadSaved(): Skin | null {
  try {
    const [model, data] = (localStorage.getItem(STORAGE_KEY) ?? "").split(":");
    const pixels = Uint8ClampedArray.from(atob(data), (letter) => letter.charCodeAt(0));
    return (model === "classic" || model === "slim") && pixels.length === SIZE * SIZE * 4 ? { model, pixels } : null;
  } catch { return null; }
}
function save(skin: Skin) {
  try { localStorage.setItem(STORAGE_KEY, `${skin.model}:${btoa(Array.from(skin.pixels, (value) => String.fromCharCode(value)).join(""))}`); }
  catch { /* Private windows can refuse storage. The skin still works until the page closes. */ }
}

const subscribe = () => () => {};
export function SkinLab() {
  const [me, setMe] = useState<Me | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  // The saved skin lives in the browser, so the editor waits until the page is running there.
  const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
  useEffect(() => {
    // The lab works fine without an account, so a failure here stays quiet.
    api<{ balance: number; account: Me | null }>("/api/account").then((next) => { setMe(next.account); setBalance(next.balance); }, () => {});
  }, []);

  return <main className="site-shell pulse-shell">
    <div className="ambient" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    <header className="nav-shell"><Link className="brand" href="/" aria-label="BFNRY home"><span className="brand-mark"><b /></span><span><strong>BFNRY</strong><small>Whimsy online</small></span></Link><nav aria-label="Primary navigation"><Link href="/#play">Play</Link><Link href="/pulse">Pulse</Link><Link className="active" href="/skins" aria-current="page">Skins</Link><Link href="/textures">Textures</Link><Link href="/#about">About</Link></nav></header>
    <aside className="status-dock"><div className="player-pill"><strong>{balance === null ? "—" : `${balance.toLocaleString()} Suds`}</strong>{balance !== null && <AccountControl me={me} />}</div></aside>
    <section className="pulse-hero"><h1>skin <em>lab</em></h1><p>Dress up a buffoon for Minecraft.</p></section>
    {inBrowser ? <SkinEditor /> : <p className="feed-note">Mixing the paint…</p>}
    <p className="skin-legal">Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</p>
  </main>;
}

function SkinEditor() {
  const [skin, setSkin] = useState<Skin>(() => loadSaved() ?? randomBuffoon("classic", Math.random));
  const [history, setHistory] = useState<{ past: Skin[]; future: Skin[] }>({ past: [], future: [] });
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState(COLORS[10]);
  const [size, setSize] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [grainy, setGrainy] = useState(false);
  const [layer, setLayer] = useState<Layer>("skin");
  const [showOuter, setShowOuter] = useState(true);
  const [part, setPart] = useState<Part>("head");
  // The camera follows the part you choose, not the part you happen to paint, so it never moves mid-stroke.
  const [focus, setFocus] = useState<Part>("head");
  const [solo, setSolo] = useState(false);
  const [turnOnly, setTurnOnly] = useState(false);
  const [angle, setAngle] = useState(START_ANGLE);
  const [zoom, setZoom] = useState(1);
  const [message, setMessage] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [clipboard, setClipboard] = useState<(Clip & { x: number; y: number }) | null>(null);
  const live = useRef(skin);
  const stroke = useRef<Stroke | null>(null);
  const drag = useRef<{ before: Skin; selection: Selection; lifted: Lifted } | null>(null);

  const model = skin.model;
  const selected = tool === "select" && selection?.part === part && selection.layer === layer ? selection : null;
  const parts = useMemo<readonly Part[]>(() => solo ? [focus] : PARTS, [solo, focus]);
  const camera = useMemo<Camera>(() => {
    const center = partCenter(focus, model), closeness = solo ? 1 : Math.min(1, (zoom - 1) * 1.5);
    return { ...angle, distance: (solo ? 34 : 64) / zoom, target: [center[0] * closeness, 16 + (center[1] - 16) * closeness, 0] };
  }, [angle, zoom, solo, focus, model]);

  useEffect(() => { const timer = window.setTimeout(() => save(skin), 250); return () => window.clearTimeout(timer); }, [skin]);

  const show = (next: Skin) => { live.current = next; setSkin(next); };
  const remember = (before: Skin) => setHistory(({ past }) => ({ past: [...past.slice(1 - UNDO_STEPS), before], future: [] }));
  const replace = (next: Skin) => { if (stroke.current || drag.current) return; if (next !== live.current) { remember(live.current); show(next); } setSelection(null); setMessage(""); };
  const step = (back: boolean) => {
    const from = back ? history.past : history.future, next = from[from.length - 1];
    if (!next || stroke.current || drag.current) return;
    const now = live.current;
    setHistory(back ? { past: from.slice(0, -1), future: [...history.future, now] } : { past: [...history.past, now], future: from.slice(0, -1) });
    show(next); setSelection(null);
  };

  const copy = () => { if (selected) setClipboard({ ...copyArea(live.current, part, layer, selected), x: selected.x, y: selected.y }); };
  const paste = () => {
    if (!clipboard || stroke.current || drag.current) return;
    const net = netRect(part, layer, live.current.model), base = live.current;
    // It lands where it was copied from, or as near as this part allows.
    const x = Math.max(0, Math.min(clipboard.x, net.w - clipboard.w)), y = Math.max(0, Math.min(clipboard.y, net.h - clipboard.h));
    const result = stampClip(base, part, layer, clipboard, x, y);
    remember(base); show(result);
    setSelection({ part, layer, x, y, w: clipboard.w, h: clipboard.h, lifted: { clip: clipboard, base, result } });
  };
  /** Picks up the selected squares. `keep` leaves a copy behind. */
  const grab = (keep: boolean) => {
    if (!selected) return;
    const now = live.current;
    // Squares moved a moment ago still remember what they covered, so moving them again puts it back.
    const held = selected.lifted?.result === now ? selected.lifted : null;
    const clip = held?.clip ?? copyArea(now, part, layer, selected);
    const base = keep ? now : held?.base ?? clearArea(now, part, layer, selected);
    drag.current = { before: now, selection: selected, lifted: { clip, base, result: now } };
  };
  const dragTo = (x: number, y: number) => {
    const current = drag.current;
    if (!current || (x === current.selection.x && y === current.selection.y)) return;
    current.lifted = { ...current.lifted, result: stampClip(current.lifted.base, part, layer, current.lifted.clip, x, y) };
    current.selection = { ...current.selection, x, y, lifted: current.lifted };
    show(current.lifted.result); setSelection(current.selection);
  };
  const drop = () => {
    if (drag.current && drag.current.before !== live.current) remember(drag.current.before);
    drag.current = null;
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.target as Element).closest?.("input:not([type=color]):not([type=checkbox]),textarea,dialog")) return;
      if (event.key === "Escape" && !drag.current) setSelection(null);
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "c" && selected && !window.getSelection()?.toString()) { event.preventDefault(); copy(); return; }
      if (key === "v" && tool === "select" && clipboard) { event.preventDefault(); paste(); return; }
      if (key !== "z" && key !== "y") return;
      event.preventDefault(); step(key === "z" && !event.shiftKey);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const switchToPaint = () => { if (tool !== "brush" && tool !== "fill") setTool("brush"); };
  const dab = (texel: Texel, painted: Set<string>) => {
    const now = live.current;
    const texels = tool === "fill" ? fillTexels(now, texel) : brushTexels(texel, size, now.model);
    const fresh = (mirror ? [...texels, ...texels.map((item) => mirrorTexel(item, now.model))] : texels).filter((item) => {
      const key = [item.part, item.face, item.x, item.y].join();
      return !painted.has(key) && painted.add(key);
    });
    if (!fresh.length) return;
    const ink = tool === "eraser" ? layer === "skin" ? BLANK : CLEAR : fromHex(color);
    show(paint(now, fresh, () => grainy && tool !== "eraser" ? speckle(ink, Math.random()) : ink));
  };
  /** Starts painting if the pointer is on something paintable. */
  const beginPaint = (point: Point, locate: Stroke["locate"]) => {
    const texel = tool === "select" ? null : locate(point);
    if (!texel) return false;
    setPart(texel.part);
    if (tool === "picker") {
      const seen = readTexel(live.current, texel);
      setColor(toHex(seen[3] ? seen : readTexel(live.current, { ...texel, layer: "skin" }))); setTool("brush");
      return true;
    }
    // Get clothes out of the way when painting the skin beneath them, or the paint would seem to do nothing.
    if (layer === "skin" && readTexel(live.current, { ...texel, layer: "outer" })[3]) setShowOuter(false);
    if (layer === "outer") setShowOuter(true);
    stroke.current = { ...point, before: live.current, painted: new Set(), locate };
    dab(texel, stroke.current.painted);
    return true;
  };
  const movePaint = (event: React.PointerEvent) => {
    const current = stroke.current;
    if (!current || tool === "fill") return;
    // Fast strokes skip squares, so walk the gap in small steps.
    const steps = Math.max(1, Math.ceil(Math.hypot(event.clientX - current.x, event.clientY - current.y) / 4));
    for (let index = 1; index <= steps; index++) {
      const texel = current.locate({ x: current.x + (event.clientX - current.x) * index / steps, y: current.y + (event.clientY - current.y) * index / steps });
      if (texel) dab(texel, current.painted);
    }
    current.x = event.clientX; current.y = event.clientY;
  };
  const endPaint = () => {
    if (stroke.current && stroke.current.before !== live.current) remember(stroke.current.before);
    stroke.current = null;
  };

  const choosePart = (next: Part) => { setPart(next); setFocus(next); };
  const chooseLayer = (next: Layer) => { setLayer(next); if (next === "outer") setShowOuter(true); };
  const open = async (file: File, headOnly: boolean) => {
    try {
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file isn’t a picture I can open."); });
      const { width, height } = bitmap;
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = SIZE;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0); bitmap.close();
      // importSkin checks the size, so a picture that's too big never gets past this line.
      const opened = importSkin(width, height, context.getImageData(0, 0, SIZE, Math.min(SIZE, height)).data);
      replace(headOnly ? swapHead(live.current, opened) : opened);
      if (headOnly) setMessage("New head, same body.");
    } catch (error) { setMessage(errorText(error)); }
  };
  const download = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    canvas.getContext("2d")!.putImageData(new ImageData(live.current.pixels.slice(), SIZE, SIZE), 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) { setMessage("Couldn’t make the file. Try again."); return; }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = "bfnry-skin.png"; link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setMessage(`Saved as bfnry-skin.png. In the Minecraft launcher, open Skins, add a new skin and choose ${model === "slim" ? "Slim" : "Classic"}.`);
    }, "image/png");
  };

  return <div className="skin-lab">
    <section className="skin-panel skin-stage" aria-label="3D view">
      <Figure skin={skin} camera={camera} showOuter={showOuter} parts={parts} layer={layer} turnOnly={turnOnly} onTurn={(x, y) => setAngle(({ yaw, pitch }) => ({ yaw: yaw + x, pitch: Math.min(1.5, Math.max(-1.5, pitch + y)) }))} onBegin={beginPaint} onMove={movePaint} onEnd={endPaint} />
      <p className="quiet">{turnOnly || tool === "select" ? "Drag anywhere to turn." : "Paint right on the buffoon. Drag the space around it to turn."}</p>
      <div className="drawing-tools">
        <div role="group" aria-label="Turn"><button type="button" aria-label="Turn left" onClick={() => setAngle({ ...angle, yaw: angle.yaw - Math.PI / 4 })}>↶</button><button type="button" onClick={() => setAngle(START_ANGLE)}>Front</button><button type="button" onClick={() => setAngle({ yaw: Math.PI + START_ANGLE.yaw, pitch: START_ANGLE.pitch })}>Back</button><button type="button" aria-label="Turn right" onClick={() => setAngle({ ...angle, yaw: angle.yaw + Math.PI / 4 })}>↷</button></div>
        <div role="group" aria-label="Zoom"><button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - .25))}>−</button><button type="button" aria-label="Zoom in" disabled={zoom >= 2.5} onClick={() => setZoom(Math.min(2.5, zoom + .25))}>+</button></div>
      </div>
      <div className="skin-checks">
        <label><input type="checkbox" checked={turnOnly} onChange={(event) => setTurnOnly(event.target.checked)} />Only turn, don’t paint</label>
        <label><input type="checkbox" checked={showOuter} onChange={(event) => setShowOuter(event.target.checked)} />Show outer layer</label>
        <label><input type="checkbox" checked={solo} onChange={(event) => { setSolo(event.target.checked); setFocus(part); }} />Show only the {PART_NAMES[solo ? focus : part].toLowerCase()}</label>
      </div>
    </section>

    <section className="skin-panel skin-desk" aria-label="Paint tools">
      <div className="skin-row">
        <div className="aero-tabs" role="group" aria-label="Layer"><button type="button" aria-pressed={layer === "skin"} onClick={() => chooseLayer("skin")}>Skin</button><button type="button" aria-pressed={layer === "outer"} onClick={() => chooseLayer("outer")}>Outer layer</button></div>
        <div className="drawing-tools"><div role="group" aria-label="History"><button type="button" disabled={!history.past.length} onClick={() => step(true)}>Undo</button><button type="button" disabled={!history.future.length} onClick={() => step(false)}>Redo</button></div></div>
      </div>
      <p className="quiet">{layer === "skin" ? "The body itself." : "Hats, hair and jackets that puff out over the skin."}</p>
      <div className="drawing-tools">
        <div role="group" aria-label="Tool">{(Object.keys(TOOLS) as Tool[]).map((name) => <button type="button" key={name} aria-pressed={tool === name} onClick={() => setTool(name)}>{TOOLS[name]}</button>)}</div>
        <div role="group" aria-label="Brush size">{[1, 2, 3].map((value) => <button type="button" className="size-button" key={value} aria-label={`Size ${value}`} aria-pressed={size === value} onClick={() => setSize(value)}><i style={{ width: value * 5, height: value * 5, borderRadius: 1 }} /></button>)}</div>
      </div>
      <div className="drawing-colors" role="group" aria-label="Color">{COLORS.map((value) => <button type="button" key={value} style={{ background: value }} aria-label={`Color ${value}`} aria-pressed={color === value} onClick={() => { setColor(value); switchToPaint(); }} />)}<input type="color" value={color} aria-label="Custom color" onChange={(event) => { setColor(event.target.value); switchToPaint(); }} /><span className="skin-ink" style={{ background: color }} aria-hidden="true" /></div>
      <div className="skin-checks">
        <label><input type="checkbox" checked={mirror} onChange={(event) => setMirror(event.target.checked)} />Paint both sides at once</label>
        <label><input type="checkbox" checked={grainy} onChange={(event) => setGrainy(event.target.checked)} />Grainy paint</label>
      </div>
      <div className="aero-tabs skin-parts" role="group" aria-label="Body part">{PARTS.map((name) => <button type="button" key={name} aria-pressed={part === name} onClick={() => choosePart(name)}>{PART_NAMES[name]}</button>)}</div>
      {tool === "select" && <div className="skin-select">
        <div className="drawing-tools"><div role="group" aria-label="Selection"><button type="button" disabled={!selected} onClick={copy}>Copy</button><button type="button" disabled={!clipboard} onClick={paste}>Paste</button><button type="button" disabled={!selected} onClick={() => setSelection(null)}>Deselect</button></div></div>
        <p className="quiet">{selected ? "Drag the selection to move it, or hold Alt while dragging to leave a copy behind." : "Drag a box on the flat view below. Copies can be pasted on any body part."}</p>
      </div>}
      <FlatView skin={skin} part={part} layer={layer} selecting={tool === "select"} selection={selected} onSelect={(area) => setSelection({ ...area, part, layer })} onGrab={grab} onDrag={dragTo} onDrop={drop} onBegin={beginPaint} onMove={movePaint} onEnd={endPaint} />
    </section>

    <section className="skin-panel skin-finish" aria-label="Start over or save">
      <div className="aero-tabs" role="group" aria-label="Arm shape"><button type="button" aria-pressed={model === "classic"} onClick={() => replace(changeModel(live.current, "classic"))}>Classic arms</button><button type="button" aria-pressed={model === "slim"} onClick={() => replace(changeModel(live.current, "slim"))}>Slim arms</button></div>
      <div className="skin-actions">
        <button className="aero-button soft" type="button" onClick={() => replace(randomBuffoon(model, Math.random))}>Random buffoon</button>
        <button className="aero-button soft" type="button" onClick={() => replace(blankSkin(model))}>Blank skin</button>
        <div className="skin-open">{([false, true] as const).map((headOnly) => <label key={String(headOnly)} className="aero-button soft">{headOnly ? "Just the head" : "Open a skin"}<input className="sr-only" type="file" accept="image/png" aria-label={headOnly ? "Open a skin and use just its head" : undefined} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void open(file, headOnly); }} /></label>)}</div>
        <button className="aero-button" type="button" onClick={download}>Download skin</button>
      </div>
      <p className="quiet" role="status">{message || "Your skin is kept in this browser. Download it to use it in Minecraft."}</p>
    </section>
  </div>;
}

type PaintHandlers = { onBegin: (point: Point, locate: Stroke["locate"]) => boolean; onMove: (event: React.PointerEvent) => void; onEnd: () => void };

function Figure({ skin, camera, showOuter, parts, layer, turnOnly, onTurn, onBegin, onMove, onEnd }: PaintHandlers & { skin: Skin; camera: Camera; showOuter: boolean; parts: readonly Part[]; layer: Layer; turnOnly: boolean; onTurn: (x: number, y: number) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draw = useRef<ReturnType<typeof createView>>(null);
  const turning = useRef<Point | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current!;
    draw.current = createView(canvas);
    const observer = new ResizeObserver(() => {
      setBroken(!draw.current);
      setBox({ width: Math.round(canvas.clientWidth * devicePixelRatio), height: Math.round(canvas.clientHeight * devicePixelRatio) });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const canvas = canvasRef.current!;
    if (!box.width || !box.height) return;
    if (canvas.width !== box.width || canvas.height !== box.height) { canvas.width = box.width; canvas.height = box.height; }
    draw.current?.(skin, { camera, showOuter, parts });
  }, [skin, camera, showOuter, parts, box]);

  const locate = (point: Point) => {
    const area = canvasRef.current!.getBoundingClientRect();
    return pickTexel(camera, (point.x - area.left) / area.width * 2 - 1, 1 - (point.y - area.top) / area.height * 2, area.width / area.height, layer, skin.model, parts);
  };
  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary || event.button === 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    if (turnOnly || event.button === 2 || !onBegin(point, locate)) turning.current = point;
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary) return;
    if (!turning.current) { onMove(event); return; }
    onTurn((event.clientX - turning.current.x) * .011, (event.clientY - turning.current.y) * .011);
    turning.current = { x: event.clientX, y: event.clientY };
  };
  const end = () => { turning.current = null; onEnd(); };
  return <div className="skin-figure">
    <canvas ref={canvasRef} className={turnOnly ? "turn-only" : undefined} role="img" aria-label="Your skin in 3D" onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onContextMenu={(event) => event.preventDefault()} />
    {broken && <p>Your browser can’t show the 3D view, but the flat one still works.</p>}
  </div>;
}

const CELL = 24;
type SelectHandlers = { selecting: boolean; selection: Rect | null; onSelect: (area: Rect) => void; onGrab: (keep: boolean) => void; onDrag: (x: number, y: number) => void; onDrop: () => void };
function FlatView({ skin, part, layer, selecting, selection, onSelect, onGrab, onDrag, onDrop, onBegin, onMove, onEnd }: PaintHandlers & SelectHandlers & { skin: Skin; part: Part; layer: Layer }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Where a selection drag began. `from` is the selection's own corner when it's being moved.
  const pull = useRef<(Point & { from: Point | null }) | null>(null);
  const [width, , depth] = partSize(part, skin.model);
  const net = netRect(part, layer, skin.model);

  useEffect(() => {
    const canvas = canvasRef.current!, context = canvas.getContext("2d")!;
    const area = netRect(part, layer, skin.model);
    canvas.width = area.w * CELL; canvas.height = area.h * CELL;
    const square = (style: string, x: number, y: number) => { context.fillStyle = style; context.fillRect(x * CELL, y * CELL, CELL, CELL); };
    for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
      const texel = netTexel(part, layer, skin.model, x, y);
      if (!texel) continue;
      const [red, green, blue, alpha] = readTexel(skin, texel);
      if (alpha < 255) {
        // A faint copy of the skin shows where the outer layer will land.
        const under = readTexel(skin, { ...texel, layer: "skin" });
        square((x + y) % 2 ? "#e3f1f5" : "#fff", x, y); square(`rgba(${under[0]},${under[1]},${under[2]},.3)`, x, y);
      }
      if (alpha) square(`rgba(${red},${green},${blue},${alpha / 255})`, x, y);
      context.strokeStyle = "rgba(40,81,110,.16)"; context.lineWidth = 1;
      context.strokeRect(x * CELL + .5, y * CELL + .5, CELL, CELL);
    }
    context.strokeStyle = "#2b86b3"; context.lineWidth = 3;
    for (const face of FACES) {
      const rect = faceRect(part, layer, face, skin.model);
      context.strokeRect((rect.x - area.x) * CELL + 1.5, (rect.y - area.y) * CELL + 1.5, rect.w * CELL - 3, rect.h * CELL - 3);
    }
  }, [skin, part, layer]);

  const cellAt = (point: Point): Point => {
    const area = canvasRef.current!.getBoundingClientRect();
    return { x: Math.floor((point.x - area.left) / area.width * net.w), y: Math.floor((point.y - area.top) / area.height * net.h) };
  };
  const locate = (point: Point) => { const cell = cellAt(point); return netTexel(part, layer, skin.model, cell.x, cell.y); };
  const keepInside = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
  const inside = (cell: Point) => !!selection && cell.x >= selection.x && cell.y >= selection.y && cell.x < selection.x + selection.w && cell.y < selection.y + selection.h;
  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!selecting) { onBegin({ x: event.clientX, y: event.clientY }, locate); return; }
    const cell = cellAt({ x: event.clientX, y: event.clientY }), moving = inside(cell);
    pull.current = { ...cell, from: moving ? { x: selection!.x, y: selection!.y } : null };
    if (moving) onGrab(event.altKey); else onSelect({ ...cell, w: 1, h: 1 });
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!event.isPrimary) return;
    if (!selecting) { onMove(event); return; }
    const cell = cellAt({ x: event.clientX, y: event.clientY }), start = pull.current;
    if (!start) { event.currentTarget.style.cursor = inside(cell) ? "move" : ""; return; }
    if (start.from && selection) {
      // Part of it can hang off the edge, but never all of it.
      onDrag(keepInside(start.from.x + cell.x - start.x, 1 - selection.w, net.w - 1), keepInside(start.from.y + cell.y - start.y, 1 - selection.h, net.h - 1));
      return;
    }
    const x = keepInside(cell.x, 0, net.w - 1), y = keepInside(cell.y, 0, net.h - 1);
    onSelect({ x: Math.min(x, start.x), y: Math.min(y, start.y), w: Math.abs(x - start.x) + 1, h: Math.abs(y - start.y) + 1 });
  };
  const end = () => { pull.current = null; onDrop(); onEnd(); };
  const columns = { gridTemplateColumns: `${depth}fr ${width}fr ${depth}fr ${width}fr` };
  return <div className="skin-flat" style={{ maxWidth: net.w / net.h * 330 }}>
    <div style={{ gridTemplateColumns: `${depth}fr ${width}fr ${width}fr ${depth}fr` }} aria-hidden="true"><span /><span>Top</span><span>Under</span><span /></div>
    <div className="skin-net">
      <canvas ref={canvasRef} role="img" aria-label={`${PART_NAMES[part]}, unfolded flat`} onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
      {selection && <i className="skin-marquee" style={{ left: `${selection.x / net.w * 100}%`, top: `${selection.y / net.h * 100}%`, width: `${selection.w / net.w * 100}%`, height: `${selection.h / net.h * 100}%` }} />}
    </div>
    <div style={columns} aria-hidden="true"><span>Right</span><span>Front</span><span>Left</span><span>Back</span></div>
  </div>;
}
