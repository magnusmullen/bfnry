"use client";

import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { canvasToFile } from "./client";

export type DrawingHandle = { toFile: () => Promise<File | null> };
type Tool = "brush" | "eraser" | "fill";

const COLORS = ["#1f3f57", "#ffffff", "#e8505b", "#ff9f45", "#ffe06f", "#75d95b", "#2fb8a6", "#4dc7e7", "#2f7fd1", "#8d6be8", "#f58fc4", "#8a5a3c"];
const SIZES = [4, 10, 22, 44];
const UNDO_STEPS = 20;

function fill(context: CanvasRenderingContext2D, startX: number, startY: number, color: string) {
  const { width, height } = context.canvas;
  const image = context.getImageData(0, 0, width, height);
  const pixels = image.data;
  const start = (Math.floor(startY) * width + Math.floor(startX)) * 4;
  const from = [pixels[start], pixels[start + 1], pixels[start + 2]];
  const to = [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16));
  // A little tolerance lets the fill reach into the soft edges of brush strokes.
  const matches = (at: number) => Math.abs(pixels[at] - from[0]) + Math.abs(pixels[at + 1] - from[1]) + Math.abs(pixels[at + 2] - from[2]) < 90;
  const seen = new Uint8Array(width * height);
  const stack = [start / 4];
  while (stack.length) {
    const index = stack.pop()!;
    if (seen[index] || !matches(index * 4)) continue;
    seen[index] = 1;
    const x = index % width;
    if (x > 0) stack.push(index - 1);
    if (x < width - 1) stack.push(index + 1);
    if (index >= width) stack.push(index - width);
    if (index < width * (height - 1)) stack.push(index + width);
  }
  for (let index = 0; index < seen.length; index++) if (seen[index]) pixels.set(to, index * 4);
  context.putImageData(image, 0, 0);
}

export function DrawingPad({ ref, width = 800, height = 560 }: { ref: React.Ref<DrawingHandle>; width?: number; height?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const history = useRef<ImageData[]>([]);
  const [steps, setSteps] = useState(0);
  const [tool, setTool] = useState<Tool>("brush");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(SIZES[1]);
  const getContext = () => canvasRef.current!.getContext("2d", { willReadFrequently: true })!;

  useEffect(() => { const context = getContext(); context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); }, [width, height]);
  useImperativeHandle(ref, () => ({
    async toFile() {
      const pixels = new Uint32Array(getContext().getImageData(0, 0, width, height).data.buffer);
      return pixels.every((pixel) => pixel === 0xffffffff) ? null : canvasToFile(canvasRef.current!, true);
    },
  }), [width, height]);

  const remember = () => { history.current = [...history.current.slice(1 - UNDO_STEPS), getContext().getImageData(0, 0, width, height)]; setSteps(history.current.length); };
  const undo = () => { const previous = history.current.pop(); if (previous) getContext().putImageData(previous, 0, 0); setSteps(history.current.length); };
  const clear = () => { remember(); const context = getContext(); context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); };
  const locate = (event: { clientX: number; clientY: number }) => {
    const box = canvasRef.current!.getBoundingClientRect();
    return { x: (event.clientX - box.left) * width / box.width, y: (event.clientY - box.top) * height / box.height };
  };
  const strokeTo = (point: { x: number; y: number }) => {
    const context = getContext(); const from = last.current ?? point;
    context.strokeStyle = tool === "eraser" ? "#fff" : color; context.lineWidth = size; context.lineCap = "round";
    context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(point.x, point.y); context.stroke();
    last.current = point;
  };
  const begin = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = locate(event); remember();
    if (tool === "fill") { fill(getContext(), Math.min(width - 1, Math.max(0, point.x)), Math.min(height - 1, Math.max(0, point.y)), color); return; }
    event.currentTarget.setPointerCapture(event.pointerId);
    last.current = null; strokeTo(point);
  };
  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current || !event.isPrimary) return;
    const points = event.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const point of points.length ? points : [event.nativeEvent]) strokeTo(locate(point));
  };
  const end = () => { last.current = null; };

  return <div className="drawing-pad">
    <canvas ref={canvasRef} width={width} height={height} aria-label="Drawing canvas" onPointerDown={begin} onPointerMove={move} onPointerUp={end} onPointerCancel={end} />
    <div className="drawing-tools">
      <div role="group" aria-label="Tool">{(["brush", "eraser", "fill"] as const).map((name) => <button type="button" key={name} aria-pressed={tool === name} onClick={() => setTool(name)}>{name[0].toUpperCase() + name.slice(1)}</button>)}</div>
      <div role="group" aria-label="Brush size">{SIZES.map((value) => <button type="button" className="size-button" key={value} aria-label={`Size ${value}`} aria-pressed={size === value} onClick={() => setSize(value)}><i style={{ width: 4 + value / 2.6, height: 4 + value / 2.6 }} /></button>)}</div>
      <div role="group" aria-label="History"><button type="button" onClick={undo} disabled={!steps}>Undo</button><button type="button" onClick={clear}>Clear</button></div>
    </div>
    <div className="drawing-colors" role="group" aria-label="Color">{COLORS.map((value) => <button type="button" key={value} style={{ background: value }} aria-label={`Color ${value}`} aria-pressed={color === value} onClick={() => { setColor(value); if (tool === "eraser") setTool("brush"); }} />)}<input type="color" value={color} aria-label="Custom color" onChange={(event) => { setColor(event.target.value); if (tool === "eraser") setTool("brush"); }} /></div>
  </div>;
}
