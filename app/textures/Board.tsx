"use client";

import { useEffect, useRef, useState } from "react";
import { brushReach, fitView, maskEdges, nearestZoom, wrapTo, zoomAround, ZOOMS, type Area, type Point, type Texture, type View } from "./engine";

type Props = {
  texture: Texture; repeat: boolean; grid: boolean; edges: boolean; selection: Area | null;
  /** Dragging moves the view instead of using a tool. */
  panning: boolean;
  /** The size of the square outlined under the pointer. */
  cursorSize: number;
  onBegin: (cell: Point, event: React.PointerEvent) => void; onMove: (cell: Point) => void; onEnd: () => void;
  /** A second finger landed, so the drag was a pinch all along. */
  onCancel: () => void;
};
type Gesture = { kind: "tool" } | { kind: "pan"; at: Point } | { kind: "pinch"; at: Point; spread: number; zoom: number } | { kind: "over" };

/** Draws one layer at a time onto a small canvas, redoing only the layers that changed. */
function createMixer() {
  const canvas = document.createElement("canvas");
  let drawn = new Map<number, { pixels: unknown; canvas: HTMLCanvasElement }>(), last: Texture | null = null;
  return (texture: Texture) => {
    if (texture === last) return canvas;
    const context = canvas.getContext("2d")!, kept: typeof drawn = new Map();
    canvas.width = texture.w; canvas.height = texture.h;
    for (const layer of texture.layers) {
      let entry = drawn.get(layer.id);
      if (!entry || entry.pixels !== layer.pixels) {
        const sheet = entry?.canvas ?? document.createElement("canvas");
        if (sheet.width !== texture.w || sheet.height !== texture.h) { sheet.width = texture.w; sheet.height = texture.h; }
        sheet.getContext("2d")!.putImageData(new ImageData(layer.pixels, texture.w, texture.h), 0, 0);
        entry = { pixels: layer.pixels, canvas: sheet };
      }
      kept.set(layer.id, entry);
      if (layer.visible) { context.globalAlpha = layer.opacity; context.drawImage(entry.canvas, 0, 0); }
    }
    drawn = kept; last = texture;
    return canvas;
  };
}
// Past this many edges (a speckled selection), outlines would be slow and a mess, so it gets a tint.
const MOST_EDGES = 4000;
/** Works out how to draw a wand selection, once per selection. */
function createMasker() {
  let last: Uint8Array | null = null, made: { edges: ReturnType<typeof maskEdges> | null; tint: HTMLCanvasElement | null } = { edges: null, tint: null };
  return ({ w, h, mask }: Area) => {
    if (mask === last || !mask) return made;
    last = mask;
    const edges = maskEdges(mask, w, h);
    if (edges.length <= MOST_EDGES) return made = { edges, tint: null };
    const tint = document.createElement("canvas"), sheet = new ImageData(w, h);
    tint.width = w; tint.height = h;
    mask.forEach((on, index) => { if (on) sheet.data.set([255, 64, 200, 150], index * 4); });
    tint.getContext("2d")!.putImageData(sheet, 0, 0);
    return made = { edges: null, tint };
  };
}
function createChecks() {
  const canvas = document.createElement("canvas"), context = canvas.getContext("2d")!;
  canvas.width = canvas.height = 16;
  context.fillStyle = "#fff"; context.fillRect(0, 0, 16, 16);
  context.fillStyle = "#d5e6ec"; context.fillRect(0, 0, 8, 8); context.fillRect(8, 8, 8, 8);
  return canvas;
}

export function Board({ texture, repeat, grid, edges, selection, panning, cursorSize, onBegin, onMove, onEnd, onCancel }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tools = useRef<{ mix: ReturnType<typeof createMixer>; checks: HTMLCanvasElement; shape: ReturnType<typeof createMasker> } | null>(null);
  const fingers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);
  const wheel = useRef(0);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<Point | null>(null);
  // A view belongs to one size and mode. Once either changes, the board goes back to fitting the texture.
  const [held, setHeld] = useState<{ key: string; view: View } | null>(null);
  const key = `${texture.w}x${texture.h}${repeat ? " repeating" : ""}`;
  const fitted = fitView(texture, box, repeat);
  const view = held?.key === key ? held.view : fitted;
  const changeView = (change: (view: View) => View) => setHeld((now) => ({ key, view: change(now?.key === key ? now.view : fitted) }));
  const zoomStep = (by: 1 | -1, spot?: Point) => changeView((now) => zoomAround(now, spot ?? { x: box.width / 2, y: box.height / 2 }, ZOOMS[ZOOMS.indexOf(now.zoom) + by] ?? now.zoom));

  useEffect(() => {
    const canvas = canvasRef.current!;
    // Everything here is measured in real screen pixels, so squares stay sharp at any display scaling.
    const observer = new ResizeObserver(() => setBox({ width: Math.round(canvas.clientWidth * devicePixelRatio), height: Math.round(canvas.clientHeight * devicePixelRatio) }));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  const spotOf = (event: { clientX: number; clientY: number }): Point => {
    const canvas = canvasRef.current!, area = canvas.getBoundingClientRect();
    return { x: (event.clientX - area.left) / area.width * canvas.width, y: (event.clientY - area.top) / area.height * canvas.height };
  };
  const cellAt = (spot: Point): Point => ({ x: Math.floor((spot.x - view.x) / view.zoom), y: Math.floor((spot.y - view.y) / view.zoom) });

  useEffect(() => {
    // React's own wheel handler can't stop the page from scrolling.
    const canvas = canvasRef.current!;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      // Touchpads send lots of tiny scrolls, so save them up into whole steps.
      wheel.current += event.deltaMode ? event.deltaY * 40 : event.deltaY;
      if (Math.abs(wheel.current) < 50) return;
      zoomStep(wheel.current < 0 ? 1 : -1, spotOf(event)); wheel.current = 0;
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  });

  useEffect(() => {
    const canvas = canvasRef.current!, context = canvas.getContext("2d")!;
    if (!box.width || !box.height) return;
    if (canvas.width !== box.width || canvas.height !== box.height) { canvas.width = box.width; canvas.height = box.height; }
    tools.current ??= { mix: createMixer(), checks: createChecks(), shape: createMasker() };
    const picture = tools.current.mix(texture), { zoom, x, y } = view, { width, height } = canvas;
    const tileW = texture.w * zoom, tileH = texture.h * zoom;
    const area = repeat ? { x: 0, y: 0, w: width, h: height } : { x, y, w: tileW, h: tileH };
    context.setTransform(1, 0, 0, 1, 0, 0); context.clearRect(0, 0, width, height);
    context.fillStyle = context.createPattern(tools.current.checks, "repeat")!;
    context.fillRect(area.x, area.y, area.w, area.h);

    context.imageSmoothingEnabled = zoom < 1;
    context.setTransform(zoom, 0, 0, zoom, x, y);
    context.fillStyle = context.createPattern(picture, "repeat")!;
    context.fillRect((area.x - x) / zoom, (area.y - y) / zoom, area.w / zoom, area.h / zoom);
    context.setTransform(1, 0, 0, 1, 0, 0);

    const left = Math.max(0, area.x), top = Math.max(0, area.y), right = Math.min(width, area.x + area.w), bottom = Math.min(height, area.y + area.h);
    const lines = (stepX: number, stepY: number, style: string, thick: number) => {
      context.fillStyle = style;
      for (let at = x + Math.ceil((left - x) / stepX) * stepX; at <= right; at += stepX) context.fillRect(at - Math.floor(thick / 2), top, thick, bottom - top);
      for (let at = y + Math.ceil((top - y) / stepY) * stepY; at <= bottom; at += stepY) context.fillRect(left, at - Math.floor(thick / 2), right - left, thick);
    };
    if (grid && zoom >= 6) lines(zoom, zoom, "rgba(40,81,110,.22)", 1);
    if (repeat && edges && Math.min(tileW, tileH) >= 12) lines(tileW, tileH, "rgba(232,80,91,.85)", 2);

    // Outlines show on every copy, unless the copies are tiny.
    const outline = (rect: Area, dashed: boolean) => {
      const shape = rect.mask && tools.current!.shape(rect), path = new Path2D();
      for (const [x1, y1, x2, y2] of shape?.edges ?? []) { path.moveTo(x1 * zoom, y1 * zoom); path.lineTo(x2 * zoom, y2 * zoom); }
      const everywhere = repeat && Math.min(tileW, tileH) >= 32;
      const startX = x + (everywhere ? wrapTo(rect.x, texture.w) : rect.x) * zoom, startY = y + (everywhere ? wrapTo(rect.y, texture.h) : rect.y) * zoom;
      const w = rect.w * zoom, h = rect.h * zoom;
      const firstX = everywhere ? startX - Math.ceil((startX + w) / tileW) * tileW : startX, firstY = everywhere ? startY - Math.ceil((startY + h) / tileH) * tileH : startY;
      for (let atY = firstY; atY < height; atY += tileH) {
        for (let atX = firstX; atX < width; atX += tileW) {
          if (shape) {
            context.setTransform(1, 0, 0, 1, atX, atY);
            if (shape.tint) context.drawImage(shape.tint, 0, 0, w, h);
            context.lineWidth = 3; context.strokeStyle = "#123f57"; context.stroke(path);
            context.lineWidth = 1; context.strokeStyle = "#fff"; context.stroke(path);
            context.setTransform(1, 0, 0, 1, 0, 0);
            if (everywhere) continue;
            break;
          }
          context.lineWidth = 2; context.setLineDash([]); context.strokeStyle = dashed ? "#123f57" : "rgba(18,63,87,.8)";
          context.strokeRect(atX, atY, w, h);
          context.lineWidth = dashed ? 2 : 1; context.setLineDash(dashed ? [6, 6] : []); context.strokeStyle = "#fff";
          context.strokeRect(atX, atY, w, h);
          if (!everywhere) break;
        }
        if (!everywhere) break;
      }
      context.setLineDash([]);
    };
    if (selection) outline(selection, true);
    if (hover && !panning && zoom >= 2) {
      const reach = brushReach(cursorSize);
      outline({ x: hover.x - reach, y: hover.y - reach, w: cursorSize, h: cursorSize }, false);
    }
  });

  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const spot = spotOf(event), held = fingers.current;
    // A mouse is one pointer however many buttons are down.
    if (held.has(event.pointerId)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    held.set(event.pointerId, spot);
    if (held.size === 1) {
      if (panning || event.button === 1 || event.button === 2) gesture.current = { kind: "pan", at: spot };
      else { gesture.current = { kind: "tool" }; onBegin(cellAt(spot), event); }
      return;
    }
    if (held.size > 2) return;
    if (gesture.current?.kind === "tool") onCancel();
    const [a, b] = [...held.values()];
    gesture.current = { kind: "pinch", at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: view.zoom };
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const spot = spotOf(event), now = gesture.current;
    if (event.pointerType !== "touch") {
      const cell = cellAt(spot);
      setHover((old) => old?.x === cell.x && old.y === cell.y ? old : cell);
    }
    if (!now || !fingers.current.has(event.pointerId)) return;
    fingers.current.set(event.pointerId, spot);
    if (now.kind === "tool") onMove(cellAt(spot));
    if (now.kind === "pan") {
      const dx = Math.round(spot.x - now.at.x), dy = Math.round(spot.y - now.at.y);
      now.at = { x: now.at.x + dx, y: now.at.y + dy };
      changeView((old) => ({ ...old, x: old.x + dx, y: old.y + dy }));
    }
    if (now.kind === "pinch") {
      const [a, b] = [...fingers.current.values()], middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const dx = Math.round(middle.x - now.at.x), dy = Math.round(middle.y - now.at.y), zoom = nearestZoom(now.zoom * Math.hypot(a.x - b.x, a.y - b.y) / now.spread);
      now.at = { x: now.at.x + dx, y: now.at.y + dy };
      changeView((old) => zoomAround({ ...old, x: old.x + dx, y: old.y + dy }, middle, zoom));
    }
  };
  const end = (event: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    if (!fingers.current.delete(event.pointerId)) return;
    if (gesture.current?.kind === "tool") { if (cancelled) onCancel(); else onEnd(); }
    // After a pinch, the finger still down shouldn't start drawing.
    gesture.current = fingers.current.size ? { kind: "over" } : null;
  };

  return <>
    <div className="texture-board">
      <canvas ref={canvasRef} className={panning ? "panning" : undefined} role="img" aria-label={`Your texture, ${texture.w} by ${texture.h}${repeat ? ", repeating" : ""}`}
        onPointerDown={begin} onPointerMove={move} onPointerUp={(event) => end(event, false)} onPointerCancel={(event) => end(event, true)} onPointerLeave={() => setHover(null)}
        onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }} onContextMenu={(event) => event.preventDefault()} />
    </div>
    <div className="drawing-tools texture-zoom"><div role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom out" disabled={view.zoom === ZOOMS[0]} onClick={() => zoomStep(-1)}>−</button>
      <output aria-label="Zoom level">{view.zoom * 100}%</output>
      <button type="button" aria-label="Zoom in" disabled={view.zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => zoomStep(1)}>+</button>
      <button type="button" onClick={() => setHeld(null)}>Fit</button>
    </div></div>
  </>;
}
