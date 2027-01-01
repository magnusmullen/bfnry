"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fromHex, speckle, toHex } from "../skins/engine";
import { AccountControl } from "../social/AccountControl";
import { api, errorText, type Me } from "../social/client";
import { Board } from "./Board";
import {
  addLayer, areaBetween, areaOf, areaPixels, blankTexture, boxPoints, brushPixels, CLEAR, clearArea, copyArea, copyLayer, DEFAULT_SIZE, fillPixels, flatten, inArea, isSize, linePoints, MAX_LAYERS, MAX_SIZE, mergeDown, moveLayer,
  paint, pixelAt, removeLayer, resize, seenColor, stampClip, trimClip, updateLayer, wrapTo, type Area, type Clip, type Layer, type Point, type Texture,
} from "./engine";
import { loadTexture, saveTexture } from "./storage";

type Tool = "pencil" | "eraser" | "bucket" | "picker" | "line" | "box" | "select" | "wand" | "hand";
/** Moved squares remember what they covered, until something else changes the texture. */
type Lifted = { clip: Clip; base: Texture; result: Texture; layer: number };
type Selection = Area & { lifted?: Lifted };
type Moment = { texture: Texture; selection: Selection | null };
type Drag =
  | { kind: "paint"; before: Moment; start: Point; last: Point; grain: Map<number, number> }
  | { kind: "select"; before: Moment; start: Point }
  | { kind: "move"; before: Moment; start: Point; from: Point; lifted: Lifted };

const TOOLS: Record<Tool, { name: string; key: string; hint: string }> = {
  pencil: { name: "Pencil", key: "B", hint: "Hold Shift to draw a straight line from where you left off, or Alt to pick a color." },
  eraser: { name: "Eraser", key: "E", hint: "Rubs out squares on this layer." },
  bucket: { name: "Bucket", key: "G", hint: "Fills joined-up squares of one color on this layer." },
  picker: { name: "Eyedropper", key: "I", hint: "Click the texture to pick up a color." },
  line: { name: "Line", key: "L", hint: "Drag to draw a straight line." },
  box: { name: "Box", key: "R", hint: "Drag to draw a box." },
  select: { name: "Select", key: "S", hint: "Drag a box around some squares, then drag it to move them. Hold Alt to leave a copy behind." },
  wand: { name: "Magic wand", key: "W", hint: "Click a color to select it. Hold Shift to add more, or Alt to take some away. Move it with Select." },
  hand: { name: "Hand", key: "H", hint: "Drag to look around. Right-dragging does this with any tool." },
};
const COLORS = [
  "#1d1f27", "#474b57", "#7b8087", "#a9adb0", "#d9dcdb", "#ffffff", "#3b271c", "#62422b", "#8b6140", "#b98a5a", "#dcb987", "#f3e2b8",
  "#24452c", "#3c7a3a", "#63a944", "#a5d65a", "#173f5f", "#2f7fd1", "#4dc7e7", "#b5ecf2", "#7c2231", "#d8434e", "#ff9f45", "#ffe06f",
  "#4b2f7a", "#8d6be8", "#d77bd8", "#f9b9d4",
];
const SIZES = [16, 32, 64, 128, 256, 512];
const UNDO_STEPS = 60;

export function TextureLab() {
  const [me, setMe] = useState<Me | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [start, setStart] = useState<Texture | null>(null);
  useEffect(() => {
    // The lab works fine without an account, so a failure here stays quiet.
    api<{ balance: number; account: Me | null }>("/api/account").then((next) => { setMe(next.account); setBalance(next.balance); }, () => {});
    void loadTexture().then((saved) => setStart(saved ?? blankTexture(DEFAULT_SIZE, DEFAULT_SIZE)));
  }, []);

  return <main className="site-shell pulse-shell">
    <div className="ambient" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    <header className="nav-shell"><Link className="brand" href="/" aria-label="BFNRY home"><span className="brand-mark"><b /></span><span><strong>BFNRY</strong><small>Whimsy online</small></span></Link><nav aria-label="Primary navigation"><Link href="/#play">Play</Link><Link href="/pulse">Pulse</Link><Link href="/skins">Skins</Link><Link className="active" href="/textures" aria-current="page">Textures</Link><Link href="/#about">About</Link></nav></header>
    <aside className="status-dock"><div className="player-pill"><strong>{balance === null ? "—" : `${balance.toLocaleString()} Suds`}</strong>{balance !== null && <AccountControl me={me} />}</div></aside>
    <section className="pulse-hero"><h1>texture <em>lab</em></h1><p>Pixel art that goes on and on, no seams in sight.</p></section>
    {start ? <TextureEditor start={start} /> : <p className="feed-note">Unrolling the wallpaper…</p>}
  </main>;
}

function TextureEditor({ start }: { start: Texture }) {
  const [texture, setTexture] = useState(start);
  const [history, setHistory] = useState<{ past: Moment[]; future: Moment[] }>({ past: [], future: [] });
  const [chosen, setChosen] = useState(start.layers[start.layers.length - 1].id);
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState(COLORS[14]);
  const [size, setSize] = useState(1);
  const [grainy, setGrainy] = useState(false);
  const [filled, setFilled] = useState(false);
  const [tolerance, setTolerance] = useState(0);
  const [joined, setJoined] = useState(true);
  const [repeat, setRepeat] = useState(false);
  const [edges, setEdges] = useState(true);
  const [grid, setGrid] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [clipboard, setClipboard] = useState<(Clip & Point) | null>(null);
  const [notice, setNotice] = useState("");
  const [message, setMessage] = useState("");
  const live = useRef<Moment>({ texture: start, selection: null });
  const drag = useRef<Drag | null>(null);
  const lastSpot = useRef<Point | null>(null);
  // Sliding a slider or typing a name is one undo step, not dozens.
  const ongoing = useRef("");

  // Undoing can take the chosen layer away.
  const active = texture.layers.find((layer) => layer.id === chosen) ?? texture.layers[texture.layers.length - 1];
  const at = texture.layers.indexOf(active), below = texture.layers[at - 1];

  useEffect(() => {
    const timer = window.setTimeout(() => void saveTexture(texture).then((saved) => { if (!saved) setMessage("This browser won’t keep your texture, so download it before you leave."); }), 400);
    return () => window.clearTimeout(timer);
  }, [texture]);

  const show = (next: Partial<Moment>) => {
    live.current = { ...live.current, ...next };
    setTexture(live.current.texture); setSelection(live.current.selection);
  };
  const remember = (before: Moment) => setHistory(({ past }) => ({ past: [...past.slice(1 - UNDO_STEPS), before], future: [] }));
  /** Makes one undoable change. Changes with the same `name` in a row count as one. */
  const change = (next: Texture, name = "") => {
    if (drag.current || next === live.current.texture) return;
    if (!name || ongoing.current !== name) remember(live.current);
    ongoing.current = name;
    const sameSize = next.w === live.current.texture.w && next.h === live.current.texture.h;
    show({ texture: next, selection: sameSize ? live.current.selection : null });
    setNotice(""); setMessage("");
  };
  const step = (back: boolean) => {
    const from = back ? history.past : history.future, next = from[from.length - 1];
    if (!next || drag.current) return;
    const now = live.current;
    setHistory(back ? { past: from.slice(0, -1), future: [...history.future, now] } : { past: [...history.past, now], future: from.slice(0, -1) });
    ongoing.current = "";
    show(next);
  };
  const select = (next: Selection | null) => { if (!drag.current) show({ selection: next }); };
  /** Hidden layers can't be edited, or the edit would seem to do nothing. */
  const ready = () => {
    if (!active.visible) setNotice(`“${active.name}” is hidden. Show it to work on it.`);
    return active.visible;
  };

  const copy = () => { if (selection) setClipboard({ ...copyArea(live.current.texture, active.id, selection, repeat), x: selection.x, y: selection.y }); };
  const erase = () => { if (selection && ready()) change(clearArea(live.current.texture, active.id, selection, repeat)); };
  const paste = () => {
    if (!clipboard || drag.current || !ready()) return;
    const base = live.current.texture, clip = trimClip(clipboard, base.w, base.h);
    // It lands where it was copied from, or as near as this texture allows.
    const x = Math.max(0, Math.min(clipboard.x, base.w - clip.w)), y = Math.max(0, Math.min(clipboard.y, base.h - clip.h));
    const result = stampClip(base, active.id, clip, x, y, repeat);
    change(result);
    show({ selection: { x, y, w: clip.w, h: clip.h, mask: clip.mask, lifted: { clip, base, result, layer: active.id } } });
    setTool("select");
  };
  /** Picks up the selected squares. `keep` leaves a copy behind. */
  const lift = (area: Selection, keep: boolean): Lifted => {
    const now = live.current.texture, held = area.lifted?.result === now && area.lifted.layer === active.id ? area.lifted : null;
    const clip = held?.clip ?? copyArea(now, active.id, area, repeat);
    return { clip, base: keep ? now : held?.base ?? clearArea(now, active.id, area, repeat), result: now, layer: active.id };
  };
  const putDown = (lifted: Lifted, to: Point) => {
    const { w, h } = live.current.texture, { clip } = lifted;
    // Without repeating, part of it can hang off the edge, but never all of it.
    const x = repeat ? wrapTo(to.x, w) : Math.min(w - 1, Math.max(1 - clip.w, to.x)), y = repeat ? wrapTo(to.y, h) : Math.min(h - 1, Math.max(1 - clip.h, to.y));
    if (x === live.current.selection?.x && y === live.current.selection.y) return;
    const result = stampClip(lifted.base, lifted.layer, clip, x, y, repeat);
    show({ texture: result, selection: { x, y, w: clip.w, h: clip.h, mask: clip.mask, lifted: { ...lifted, result } } });
  };
  const nudge = (dx: number, dy: number) => {
    if (!selection || drag.current || !ready()) return;
    const before = live.current;
    putDown(lift(selection, false), { x: selection.x + dx, y: selection.y + dy });
    if (live.current === before) return;
    if (ongoing.current !== "nudge") remember(before);
    ongoing.current = "nudge";
  };

  const draw = (current: Extract<Drag, { kind: "paint" }>, cell: Point) => {
    const shape = tool === "line" || tool === "box";
    // Shapes start over from the untouched texture each time the pointer moves.
    const base = shape ? current.before.texture : live.current.texture;
    const points = tool === "box" ? boxPoints(areaBetween(base, current.start, cell, repeat), filled) : linePoints(shape ? current.start : current.last, cell);
    const pixels = tool === "bucket" ? fillPixels(base, active.id, cell, repeat, selection) : brushPixels(base, points, size, repeat, selection);
    current.last = cell;
    if (!pixels.size) { if (shape) show({ texture: base }); return; }
    const ink = tool === "eraser" ? CLEAR : fromHex(color);
    show({ texture: paint(base, active.id, pixels, (index) => {
      if (!grainy || tool === "eraser") return ink;
      // Each square keeps its own grain for the whole stroke, so it doesn't flicker.
      if (!current.grain.has(index)) current.grain.set(index, Math.random());
      return speckle(ink, current.grain.get(index)!);
    }) });
  };
  const begin = (cell: Point, event: React.PointerEvent) => {
    const before = live.current, now = before.texture;
    setNotice(""); ongoing.current = "";
    if (tool === "picker" || (event.altKey && tool !== "select" && tool !== "wand")) {
      const index = pixelAt(now, cell.x, cell.y, repeat), seen = index < 0 ? CLEAR : seenColor(now, index);
      if (!seen[3]) { setNotice("Nothing to pick up there."); return; }
      setColor(toHex(seen)); if (tool === "picker") setTool("pencil");
      return;
    }
    if (tool === "wand") {
      if (!ready()) return;
      const found = fillPixels(now, active.id, cell, repeat, null, tolerance, joined);
      if (!event.shiftKey && !event.altKey) { select(areaOf(now, found, repeat)); return; }
      const pixels = selection ? areaPixels(now, selection, repeat) : new Set<number>();
      for (const index of found) if (event.altKey) pixels.delete(index); else pixels.add(index);
      select(areaOf(now, pixels, repeat));
      return;
    }
    if (tool === "select") {
      if (selection && inArea(now, selection, cell.x, cell.y, repeat)) {
        if (ready()) drag.current = { kind: "move", before, start: cell, from: { x: selection.x, y: selection.y }, lifted: lift(selection, event.altKey) };
      } else if (pixelAt(now, cell.x, cell.y, repeat) < 0) select(null);
      else {
        show({ selection: areaBetween(now, cell, cell, repeat) });
        drag.current = { kind: "select", before, start: cell };
      }
      return;
    }
    if (!ready()) return;
    const from = tool === "pencil" && event.shiftKey && lastSpot.current || cell;
    const current: Drag = { kind: "paint", before, start: cell, last: from, grain: new Map() };
    drag.current = current;
    draw(current, cell);
  };
  const move = (cell: Point) => {
    const current = drag.current;
    if (!current) return;
    if (current.kind === "select") show({ selection: areaBetween(live.current.texture, current.start, cell, repeat) });
    else if (current.kind === "move") putDown(current.lifted, { x: current.from.x + cell.x - current.start.x, y: current.from.y + cell.y - current.start.y });
    else if (tool !== "bucket" && (cell.x !== current.last.x || cell.y !== current.last.y)) draw(current, cell);
  };
  const end = () => {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    if (current.kind === "paint") lastSpot.current = current.last;
    if (current.before.texture !== live.current.texture) remember(current.before);
  };
  const cancel = () => { if (drag.current) show(drag.current.before); drag.current = null; };

  const pickTool = (next: Tool) => { if (!drag.current) { setTool(next); setNotice(""); } };
  const chooseColor = (next: string) => { setColor(next); if (["eraser", "picker", "select", "wand", "hand"].includes(tool)) setTool("pencil"); };
  // A selection made across an edge only makes sense while the texture repeats.
  const toggleRepeat = () => { if (!drag.current) { setRepeat(!repeat); select(null); lastSpot.current = null; } };
  const selectAll = () => { select({ x: 0, y: 0, w: texture.w, h: texture.h }); pickTool("select"); };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as Element;
      if (target.closest?.("input:not([type=color]):not([type=checkbox]):not([type=range]),textarea,dialog")) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey) return;
        const copying = (key === "c" || key === "x") && selection && !window.getSelection()?.toString();
        if (key === "z" || key === "y") step(key === "z" && !event.shiftKey);
        else if (copying) { copy(); if (key === "x") erase(); }
        else if (key === "v" && clipboard) paste();
        else if (key === "a") selectAll();
        else return;
        event.preventDefault(); return;
      }
      if (event.altKey) return;
      const arrow = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, [number, number]>)[key];
      if (arrow && selection && (tool === "select" || tool === "wand") && !target.closest?.("input")) { event.preventDefault(); nudge(...arrow); return; }
      if (key === "escape") select(null);
      if ((key === "delete" || key === "backspace") && selection) { event.preventDefault(); erase(); }
      const named = (Object.keys(TOOLS) as Tool[]).find((name) => TOOLS[name].key.toLowerCase() === key);
      if (named) pickTool(named);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const addAndChoose = ([next, id]: [Texture, number]) => { if (drag.current) return; change(next); setChosen(id); };
  const open = async (file: File, asLayer: boolean) => {
    try {
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file isn’t a picture I can open."); });
      const { width: w, height: h } = bitmap;
      if (!isSize(w) || !isSize(h)) { bitmap.close(); throw new Error(`That picture is ${w}×${h}. The most that fits is ${MAX_SIZE}×${MAX_SIZE}.`); }
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const context = canvas.getContext("2d")!;
      context.drawImage(bitmap, 0, 0); bitmap.close();
      const picture = { w, h, pixels: context.getImageData(0, 0, w, h).data as Clip["pixels"], name: file.name.replace(/\.\w+$/, "").slice(0, 40) || "Picture" };
      const now = live.current.texture;
      if (asLayer) {
        if (now.layers.length >= MAX_LAYERS) throw new Error(`That’s all ${MAX_LAYERS} layers used up. Merge or delete one first.`);
        addAndChoose(addLayer(now, active.id, picture));
        if (w > now.w || h > now.h) setMessage("That picture is bigger than your texture, so its right or bottom side got cut off.");
      } else {
        const blank = blankTexture(w, h);
        change(updateLayer(blank, 1, { name: picture.name, pixels: picture.pixels })); setChosen(1);
      }
    } catch (error) { setMessage(errorText(error)); }
  };
  const download = () => {
    const { w, h } = texture, canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d")!.putImageData(new ImageData(flatten(texture), w, h), 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) { setMessage("Couldn’t make the file. Try again."); return; }
      const link = document.createElement("a"), name = `bfnry-texture-${w}x${h}.png`;
      link.href = URL.createObjectURL(blob); link.download = name; link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      setMessage(`Saved as ${name}, with every visible layer squashed together.`);
    }, "image/png");
  };

  const squares = selection?.mask?.reduce((sum, on) => sum + on, 0);
  const full = texture.layers.length >= MAX_LAYERS;
  const hasBrush = tool === "pencil" || tool === "eraser" || tool === "line" || tool === "box";
  return <div className="texture-lab">
    <section className="skin-panel texture-stage" aria-label="Canvas">
      <div className="skin-row">
        <button className="aero-button soft texture-repeat" type="button" aria-pressed={repeat} onClick={toggleRepeat}>{repeat ? "Repeating" : "Repeat it"}</button>
        <div className="skin-checks">
          <label><input type="checkbox" checked={grid} onChange={(event) => setGrid(event.target.checked)} />Pixel grid</label>
          {repeat && <label><input type="checkbox" checked={edges} onChange={(event) => setEdges(event.target.checked)} />Show tile edges</label>}
        </div>
        <div className="drawing-tools"><div role="group" aria-label="History"><button type="button" disabled={!history.past.length} onClick={() => step(true)}>Undo</button><button type="button" disabled={!history.future.length} onClick={() => step(false)}>Redo</button></div></div>
      </div>
      <Board texture={texture} repeat={repeat} grid={grid} edges={edges} selection={selection} panning={tool === "hand"} cursorSize={hasBrush ? size : 1} onBegin={begin} onMove={move} onEnd={end} onCancel={cancel} />
      <p className="quiet" role="status">{notice || (repeat && tool !== "wand" ? "Draw on any copy, even across the edges. They’re all the same texture." : TOOLS[tool].hint)}</p>
    </section>

    <div className="texture-side">
      <section className="skin-panel skin-desk" aria-label="Tools">
        <div className="texture-tools" role="group" aria-label="Tool">{(Object.keys(TOOLS) as Tool[]).map((name) => <button type="button" key={name} aria-pressed={tool === name} aria-keyshortcuts={TOOLS[name].key} title={`${TOOLS[name].name} (${TOOLS[name].key})`} onClick={() => pickTool(name)}>{TOOLS[name].name}</button>)}</div>
        <div className="skin-row">
          <div className="drawing-tools"><div role="group" aria-label="Brush size">{[1, 2, 3, 4, 8].map((value) => <button type="button" className="size-button" key={value} aria-label={`Size ${value}`} aria-pressed={size === value} onClick={() => setSize(value)}><i style={{ width: 2 + value * 2, height: 2 + value * 2, borderRadius: 1 }} /></button>)}</div></div>
          <div className="skin-checks">
            <label><input type="checkbox" checked={grainy} onChange={(event) => setGrainy(event.target.checked)} />Grainy paint</label>
            {tool === "box" && <label><input type="checkbox" checked={filled} onChange={(event) => setFilled(event.target.checked)} />Fill it in</label>}
          </div>
        </div>
        <div className="drawing-colors" role="group" aria-label="Color">{COLORS.map((value) => <button type="button" key={value} style={{ background: value }} aria-label={`Color ${value}`} aria-pressed={color === value} onClick={() => chooseColor(value)} />)}<input type="color" value={color} aria-label="Custom color" onChange={(event) => chooseColor(event.target.value)} /><span className="skin-ink" style={{ background: color }} aria-hidden="true" /></div>
        {tool === "wand" && <>
          <label className="texture-field">Tolerance<input type="range" min="0" max="128" value={tolerance} onChange={(event) => setTolerance(Number(event.target.value))} /><output>{tolerance}</output></label>
          <div className="skin-checks"><label><input type="checkbox" checked={joined} onChange={(event) => setJoined(event.target.checked)} />Only joined-up squares</label></div>
          <p className="quiet">Turn the tolerance up to catch similar shades. Around 26 picks up grainy paint.</p>
        </>}
        {(tool === "select" || tool === "wand" || selection) && <div className="skin-select">
          <div className="drawing-tools"><div role="group" aria-label="Selection"><button type="button" onClick={selectAll}>All</button><button type="button" disabled={!selection} onClick={copy}>Copy</button><button type="button" disabled={!clipboard} onClick={paste}>Paste</button><button type="button" disabled={!selection} onClick={erase}>Clear</button><button type="button" disabled={!selection} onClick={() => select(null)}>Deselect</button></div></div>
          {selection && <p className="quiet">{squares ? `${squares.toLocaleString()} ${squares === 1 ? "square" : "squares"}` : `${selection.w}×${selection.h}`} selected. Painting stays inside it.</p>}
        </div>}
      </section>

      <section className="skin-panel skin-desk" aria-label="Layers">
        <div className="skin-row"><h2>Layers</h2><button className="aero-button soft" type="button" disabled={full} onClick={() => addAndChoose(addLayer(live.current.texture, active.id))}>Add layer</button></div>
        <ul className="texture-layers">{[...texture.layers].reverse().map((layer) => <LayerRow key={layer.id} layer={layer} active={layer === active} onChoose={() => { if (!drag.current) { setChosen(layer.id); setNotice(""); } }} onShow={(visible) => change(updateLayer(live.current.texture, layer.id, { visible }))} />)}</ul>
        <label className="texture-field">Name<input type="text" value={active.name} maxLength={40} onChange={(event) => change(updateLayer(live.current.texture, active.id, { name: event.target.value }), `name ${active.id}`)} onBlur={() => { ongoing.current = ""; }} /></label>
        <label className="texture-field">Opacity<input type="range" min="0" max="100" value={Math.round(active.opacity * 100)} onChange={(event) => change(updateLayer(live.current.texture, active.id, { opacity: Number(event.target.value) / 100 }), `opacity ${active.id}`)} onPointerUp={() => { ongoing.current = ""; }} /><output>{Math.round(active.opacity * 100)}%</output></label>
        <div className="drawing-tools"><div role="group" aria-label="Change this layer">
          <button type="button" disabled={at === texture.layers.length - 1} onClick={() => change(moveLayer(live.current.texture, active.id, 1))}>Up</button>
          <button type="button" disabled={!below} onClick={() => change(moveLayer(live.current.texture, active.id, -1))}>Down</button>
          <button type="button" disabled={full} onClick={() => addAndChoose(copyLayer(live.current.texture, active.id))}>Duplicate</button>
          <button type="button" disabled={!below?.visible || !active.visible} onClick={() => { change(mergeDown(live.current.texture, active.id)); setChosen(below.id); }}>Merge down</button>
          <button type="button" disabled={texture.layers.length < 2} onClick={() => { change(removeLayer(live.current.texture, active.id)); setChosen((below ?? texture.layers[1]).id); }}>Delete</button>
        </div></div>
      </section>
    </div>

    <section className="skin-panel skin-finish" aria-label="Resolution and files">
      <Resolution key={`${texture.w}x${texture.h}`} texture={texture} onNew={(w, h) => { change(blankTexture(w, h)); setChosen(1); }} onResize={(w, h, how) => change(resize(live.current.texture, w, h, how))} />
      <div className="skin-actions">
        {([false, true] as const).map((asLayer) => <label key={String(asLayer)} className="aero-button soft">{asLayer ? "Add as layer" : "Open a picture"}<input className="sr-only" type="file" accept="image/png,image/webp,image/jpeg,image/gif" aria-label={asLayer ? "Add a picture as a new layer" : undefined} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) void open(file, asLayer); }} /></label>)}
        <button className="aero-button" type="button" onClick={download}>Download texture</button>
      </div>
      <p className="quiet" role="status">{message || "Your texture is kept in this browser. Download it to use it somewhere else."}</p>
    </section>
  </div>;
}

function LayerRow({ layer, active, onChoose, onShow }: { layer: Layer; active: boolean; onChoose: () => void; onShow: (visible: boolean) => void }) {
  const name = layer.name || "Untitled";
  return <li className={active ? "active" : undefined}>
    <input type="checkbox" checked={layer.visible} aria-label={`Show ${name}`} title="Show or hide" onChange={(event) => onShow(event.target.checked)} />
    <button type="button" aria-pressed={active} onClick={onChoose}>{name}</button>
  </li>;
}

function Resolution({ texture, onNew, onResize }: { texture: Texture; onNew: (w: number, h: number) => void; onResize: (w: number, h: number, how: "stretch" | "crop") => void }) {
  const [width, setWidth] = useState(String(texture.w));
  const [height, setHeight] = useState(String(texture.h));
  const w = Number(width), h = Number(height), good = isSize(w) && isSize(h), same = w === texture.w && h === texture.h;
  return <div className="texture-size">
    <div className="skin-row">
      <div className="aero-tabs skin-parts" role="group" aria-label="Resolution">{SIZES.map((size) => <button type="button" key={size} aria-pressed={w === size && h === size} onClick={() => { setWidth(String(size)); setHeight(String(size)); }}>{size}×{size}</button>)}</div>
      <div className="texture-custom"><input type="number" min="1" max={MAX_SIZE} value={width} aria-label="Width" onChange={(event) => setWidth(event.target.value)} />×<input type="number" min="1" max={MAX_SIZE} value={height} aria-label="Height" onChange={(event) => setHeight(event.target.value)} /></div>
    </div>
    <div className="skin-actions">
      <button className="aero-button soft" type="button" disabled={!good} onClick={() => onNew(w, h)}>Start new</button>
      <button className="aero-button soft" type="button" disabled={!good || same} onClick={() => onResize(w, h, "stretch")}>Stretch to this size</button>
      <button className="aero-button soft" type="button" disabled={!good || same} onClick={() => onResize(w, h, "crop")}>{good && w >= texture.w && h >= texture.h ? "Add empty space" : "Crop to this size"}</button>
    </div>
    <p className="quiet">{!good ? `Each side can be 1 to ${MAX_SIZE} pixels.` : same ? `Your texture is ${texture.w}×${texture.h}.` : `Your texture is ${texture.w}×${texture.h}. Choose how to get to ${w}×${h}.`}</p>
  </div>;
}
