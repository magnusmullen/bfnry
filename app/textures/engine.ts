// What a texture is and everything the Texture Lab does to one. Nothing here touches the page, so tests
// can run it directly. Textures are immutable: every edit returns a new one, and untouched layers are
// shared between the two, which keeps undo simple and small.
//
// `wrap` means the repeating view is on: squares past one edge are really squares at the opposite edge.

export const DEFAULT_SIZE = 128;
export const MAX_SIZE = 512;
export const MAX_LAYERS = 24;
export type Color = readonly [red: number, green: number, blue: number, alpha: number];
export type Point = { x: number; y: number };
export type Rect = Point & { w: number; h: number };
/** A selected area. `mask` has a 1 for each square that counts, row by row; without one, they all do. */
export type Area = Rect & { mask?: Uint8Array };
export type Pixels = Uint8ClampedArray<ArrayBuffer>;
/** `opacity` runs from 0 to 1. */
export type Layer = { id: number; name: string; visible: boolean; opacity: number; pixels: Pixels };
/** Layers go from the bottom up. */
export type Texture = { w: number; h: number; layers: readonly Layer[] };
/** Squares picked up off a layer. */
export type Clip = { w: number; h: number; pixels: Pixels; mask?: Uint8Array };

export const CLEAR: Color = [0, 0, 0, 0];
export const isSize = (value: number) => Number.isInteger(value) && value >= 1 && value <= MAX_SIZE;
export const wrapTo = (value: number, size: number) => ((value % size) + size) % size;
const emptyPixels = (w: number, h: number): Pixels => new Uint8ClampedArray(w * h * 4);

export function blankTexture(w: number, h: number): Texture {
  return { w, h, layers: [{ id: 1, name: "Layer 1", visible: true, opacity: 1, pixels: emptyPixels(w, h) }] };
}

/** Which pixel a square is, or -1 if it's off the texture. */
export function pixelAt(texture: Texture, x: number, y: number, wrap: boolean): number {
  const { w, h } = texture;
  if (wrap) return wrapTo(y, h) * w + wrapTo(x, w);
  return x >= 0 && y >= 0 && x < w && y < h ? y * w + x : -1;
}

/** Whether a square is inside an area. A wrapped area can run off one edge and back in at the other. */
export function inArea(texture: Texture, area: Area, x: number, y: number, wrap: boolean): boolean {
  const across = wrap ? wrapTo(x - area.x, texture.w) : x - area.x, down = wrap ? wrapTo(y - area.y, texture.h) : y - area.y;
  return across >= 0 && down >= 0 && across < area.w && down < area.h && (!area.mask || area.mask[down * area.w + across] === 1);
}

/** The area between two corners, kept to what the texture can hold. */
export function areaBetween(texture: Texture, a: Point, b: Point, wrap: boolean): Rect {
  const keep = (value: number, size: number) => wrap ? value : Math.min(size - 1, Math.max(0, value));
  const ax = keep(a.x, texture.w), ay = keep(a.y, texture.h), bx = keep(b.x, texture.w), by = keep(b.y, texture.h);
  const w = Math.min(texture.w, Math.abs(ax - bx) + 1), h = Math.min(texture.h, Math.abs(ay - by) + 1);
  // Past a full lap, the corner you started from stays put.
  return { x: bx < ax ? ax - w + 1 : ax, y: by < ay ? ay - h + 1 : ay, w, h };
}

/** Every square on a straight line, ends included. */
export function linePoints(from: Point, to: Point): Point[] {
  const dx = Math.abs(to.x - from.x), dy = -Math.abs(to.y - from.y);
  const stepX = from.x < to.x ? 1 : -1, stepY = from.y < to.y ? 1 : -1;
  const found: Point[] = [];
  let { x, y } = from, slip = dx + dy;
  for (;;) {
    found.push({ x, y });
    if (x === to.x && y === to.y) return found;
    const twice = slip * 2;
    if (twice >= dy) { slip += dy; x += stepX; }
    if (twice <= dx) { slip += dx; y += stepY; }
  }
}

/** The squares of a box: all of them, or just its outline. */
export function boxPoints(area: Rect, filled: boolean): Point[] {
  const found: Point[] = [];
  for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
    if (filled || x === 0 || y === 0 || x === area.w - 1 || y === area.h - 1) found.push({ x: area.x + x, y: area.y + y });
  }
  return found;
}

/** How far a brush reaches up and left of the square it's on. */
export const brushReach = (size: number) => Math.floor((size - 1) / 2);

/** The pixels a square brush covers along some points. Nothing outside `within` is touched. */
export function brushPixels(texture: Texture, points: readonly Point[], size: number, wrap: boolean, within: Area | null): Set<number> {
  const found = new Set<number>(), reach = brushReach(size);
  for (const point of points) for (let y = point.y - reach; y < point.y - reach + size; y++) for (let x = point.x - reach; x < point.x - reach + size; x++) {
    const index = pixelAt(texture, x, y, wrap);
    if (index >= 0 && (!within || inArea(texture, within, x, y, wrap))) found.add(index);
  }
  return found;
}

/** Every pixel in an area. */
export const areaPixels = (texture: Texture, area: Area, wrap: boolean) => brushPixels(texture, boxPoints(area, true), 1, wrap, area);

/** The shortest stretch that holds every used row or column. A wrapped one may run past the end. */
function stretchOf(used: boolean[], wrap: boolean): [start: number, length: number] {
  const size = used.length, first = used.indexOf(true), last = used.lastIndexOf(true);
  let best: [number, number] = [first, last - first + 1];
  if (!wrap) return best;
  // Going the long way around, from just after a gap to just before it, can be shorter.
  for (let index = first, before = first; index <= last; index++) {
    if (!used[index]) continue;
    if (before + size - index + 1 < best[1]) best = [index, before + size - index + 1];
    before = index;
  }
  return best;
}
/** Turns loose pixels into an area that fits snugly around them, or null if there are none. */
export function areaOf(texture: Texture, pixels: ReadonlySet<number>, wrap: boolean): Area | null {
  if (!pixels.size) return null;
  const columns = new Array<boolean>(texture.w).fill(false), rows = new Array<boolean>(texture.h).fill(false);
  for (const index of pixels) { columns[index % texture.w] = true; rows[Math.floor(index / texture.w)] = true; }
  const [x, w] = stretchOf(columns, wrap), [y, h] = stretchOf(rows, wrap), mask = new Uint8Array(w * h);
  for (const index of pixels) mask[wrapTo(Math.floor(index / texture.w) - y, texture.h) * w + wrapTo(index % texture.w - x, texture.w)] = 1;
  return { x, y, w, h, mask };
}
/** The straight edges around a mask's squares, as [x1, y1, x2, y2]. */
export function maskEdges(mask: Uint8Array, w: number, h: number): [number, number, number, number][] {
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const edges: [number, number, number, number][] = [];
  for (let y = 0; y <= h; y++) for (let x = 0, from = -1; x <= w; x++) {
    const edge = x < w && on(x, y) !== on(x, y - 1);
    if (edge && from < 0) from = x;
    if (!edge && from >= 0) { edges.push([from, y, x, y]); from = -1; }
  }
  for (let x = 0; x <= w; x++) for (let y = 0, from = -1; y <= h; y++) {
    const edge = y < h && on(x, y) !== on(x - 1, y);
    if (edge && from < 0) from = y;
    if (!edge && from >= 0) { edges.push([x, from, x, y]); from = -1; }
  }
  return edges;
}

const layerOf = (texture: Texture, id: number) => texture.layers.find((layer) => layer.id === id)!;
const colorAt = (pixels: Pixels, index: number): Color => [pixels[index * 4], pixels[index * 4 + 1], pixels[index * 4 + 2], pixels[index * 4 + 3]];

/**
 * The joined-up pixels of one color around a square, on one layer. `tolerance` is how far each color channel may
 * stray, and `joined` false finds that color everywhere.
 */
export function fillPixels(texture: Texture, id: number, from: Point, wrap: boolean, within: Area | null, tolerance = 0, joined = true): Set<number> {
  const { pixels } = layerOf(texture, id), found = new Set<number>(), stack = [from];
  const start = pixelAt(texture, from.x, from.y, wrap);
  if (start < 0) return found;
  const wanted = colorAt(pixels, start);
  // See-through pixels all look alike, whatever color they used to be.
  const matches = (index: number) => {
    const color = colorAt(pixels, index);
    if (!color[3] || !wanted[3]) return color[3] === wanted[3];
    return color.every((value, channel) => Math.abs(value - wanted[channel]) <= tolerance);
  };
  if (!joined) {
    for (let index = 0; index < texture.w * texture.h; index++) {
      if (matches(index) && (!within || inArea(texture, within, index % texture.w, Math.floor(index / texture.w), wrap))) found.add(index);
    }
    return found;
  }
  while (stack.length) {
    const { x, y } = stack.pop()!, index = pixelAt(texture, x, y, wrap);
    if (index < 0 || found.has(index) || !matches(index) || (within && !inArea(texture, within, x, y, wrap))) continue;
    found.add(index);
    stack.push({ x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 });
  }
  return found;
}

export function updateLayer(texture: Texture, id: number, change: Partial<Omit<Layer, "id">>): Texture {
  return { ...texture, layers: texture.layers.map((layer) => layer.id === id ? { ...layer, ...change } : layer) };
}

export function paint(texture: Texture, id: number, pixels: Iterable<number>, color: (index: number) => Color): Texture {
  const next = layerOf(texture, id).pixels.slice();
  for (const index of pixels) next.set(color(index), index * 4);
  return updateLayer(texture, id, { pixels: next });
}

/** Lays one color over another. */
export function over(top: Color, bottom: Color): Color {
  if (top[3] === 255 || !bottom[3]) return top;
  if (!top[3]) return bottom;
  const cover = top[3] / 255, rest = bottom[3] / 255 * (1 - cover), alpha = cover + rest;
  const mix = (channel: 0 | 1 | 2) => Math.round((top[channel] * cover + bottom[channel] * rest) / alpha);
  return [mix(0), mix(1), mix(2), Math.round(alpha * 255)];
}
const faded = (layer: Layer, index: number): Color => {
  const [red, green, blue, alpha] = colorAt(layer.pixels, index);
  return [red, green, blue, Math.round(alpha * layer.opacity)];
};

/** The color you see at a pixel, with every visible layer counted. */
export function seenColor(texture: Texture, index: number): Color {
  return texture.layers.reduce<Color>((below, layer) => layer.visible ? over(faded(layer, index), below) : below, CLEAR);
}
/** The finished picture, all visible layers squashed together. */
export function flatten(texture: Texture): Pixels {
  const pixels = emptyPixels(texture.w, texture.h);
  for (let index = 0; index < texture.w * texture.h; index++) pixels.set(seenColor(texture, index), index * 4);
  return pixels;
}

const nextId = (texture: Texture) => Math.max(0, ...texture.layers.map((layer) => layer.id)) + 1;
const insertAbove = (texture: Texture, id: number, layer: Layer): Texture => {
  const at = texture.layers.findIndex((item) => item.id === id) + 1;
  return { ...texture, layers: [...texture.layers.slice(0, at), layer, ...texture.layers.slice(at)] };
};
/** Adds a layer above another one. Returns the new layer's id too, so it can be chosen. */
export function addLayer(texture: Texture, above: number, picture?: Clip & { name: string }): [Texture, number] {
  const id = nextId(texture), empty = emptyPixels(texture.w, texture.h);
  const added = insertAbove(texture, above, { id, name: picture?.name ?? `Layer ${id}`, visible: true, opacity: 1, pixels: empty });
  return [picture ? stampClip(added, id, picture, 0, 0, false) : added, id];
}
export function copyLayer(texture: Texture, id: number): [Texture, number] {
  const from = layerOf(texture, id), copy = nextId(texture);
  return [insertAbove(texture, id, { ...from, id: copy, name: `${from.name} copy`.slice(0, 40) }), copy];
}
export const removeLayer = (texture: Texture, id: number): Texture => texture.layers.length < 2 ? texture : { ...texture, layers: texture.layers.filter((layer) => layer.id !== id) };
/** Moves a layer up (1) or down (-1) the stack. */
export function moveLayer(texture: Texture, id: number, by: 1 | -1): Texture {
  const layers = [...texture.layers], from = layers.findIndex((layer) => layer.id === id), to = from + by;
  if (to < 0 || to >= layers.length) return texture;
  [layers[from], layers[to]] = [layers[to], layers[from]];
  return { ...texture, layers };
}
/** Squashes a layer into the one under it, which keeps its name. */
export function mergeDown(texture: Texture, id: number): Texture {
  const at = texture.layers.findIndex((layer) => layer.id === id), top = texture.layers[at], bottom = texture.layers[at - 1];
  if (!bottom) return texture;
  const pixels = emptyPixels(texture.w, texture.h);
  for (let index = 0; index < texture.w * texture.h; index++) pixels.set(over(faded(top, index), faded(bottom, index)), index * 4);
  return updateLayer(removeLayer(texture, id), bottom.id, { pixels, opacity: 1 });
}

export function copyArea(texture: Texture, id: number, area: Area, wrap: boolean): Clip {
  const from = layerOf(texture, id).pixels, pixels = emptyPixels(area.w, area.h);
  for (let y = 0; y < area.h; y++) for (let x = 0; x < area.w; x++) {
    const index = pixelAt(texture, area.x + x, area.y + y, wrap);
    if (index >= 0 && (!area.mask || area.mask[y * area.w + x])) pixels.set(colorAt(from, index), (y * area.w + x) * 4);
  }
  return { w: area.w, h: area.h, pixels, mask: area.mask };
}
export function clearArea(texture: Texture, id: number, area: Area, wrap: boolean): Texture {
  return paint(texture, id, areaPixels(texture, area, wrap), () => CLEAR);
}
/** Puts copied squares down with their top left at a spot. See-through ones leave what's there alone. */
export function stampClip(texture: Texture, id: number, clip: Clip, left: number, top: number, wrap: boolean): Texture {
  const pixels = layerOf(texture, id).pixels.slice();
  for (let y = 0; y < clip.h; y++) for (let x = 0; x < clip.w; x++) {
    const index = pixelAt(texture, left + x, top + y, wrap);
    if (index >= 0) pixels.set(over(colorAt(clip.pixels, y * clip.w + x), colorAt(pixels, index)), index * 4);
  }
  return updateLayer(texture, id, { pixels });
}
/** Cuts a clip down to the most a texture can hold. */
export function trimClip(clip: Clip, w: number, h: number): Clip {
  if (clip.w <= w && clip.h <= h) return clip;
  const size = { w: Math.min(w, clip.w), h: Math.min(h, clip.h) }, pixels = emptyPixels(size.w, size.h);
  for (let y = 0; y < size.h; y++) pixels.set(clip.pixels.subarray(y * clip.w * 4, (y * clip.w + size.w) * 4), y * size.w * 4);
  return { ...size, pixels, mask: clip.mask && Uint8Array.from({ length: size.w * size.h }, (_, index) => clip.mask![Math.floor(index / size.w) * clip.w + index % size.w]) };
}

/** Changes the resolution. Stretching keeps hard pixel edges; cropping keeps the top left corner. */
export function resize(texture: Texture, w: number, h: number, how: "stretch" | "crop"): Texture {
  if (w === texture.w && h === texture.h) return texture;
  const layers = texture.layers.map((layer) => {
    const pixels = emptyPixels(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const index = how === "crop" ? pixelAt(texture, x, y, false) : Math.floor(y * texture.h / h) * texture.w + Math.floor(x * texture.w / w);
      if (index >= 0) pixels.set(colorAt(layer.pixels, index), (y * w + x) * 4);
    }
    return { ...layer, pixels };
  });
  return { w, h, layers };
}

// The view. Zoom counts screen pixels per texture pixel, in steps that keep every square the same size.
export const ZOOMS = [.25, .5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64, 96];
/** `x` and `y` are where the texture's top left corner sits on the canvas. */
export type View = Point & { zoom: number };

/** Centers the texture. The repeating view leaves room for its neighbors. */
export function fitView(texture: { w: number; h: number }, box: { width: number; height: number }, repeat: boolean): View {
  const room = (repeat ? .5 : .96) * Math.min(box.width / texture.w, box.height / texture.h);
  const zoom = ZOOMS.findLast((step) => step <= room) ?? ZOOMS[0];
  return { zoom, x: Math.round((box.width - texture.w * zoom) / 2), y: Math.round((box.height - texture.h * zoom) / 2) };
}
/** Zooms while keeping one spot of the canvas still. */
export function zoomAround(view: View, spot: Point, zoom: number): View {
  return { zoom, x: Math.round(spot.x - (spot.x - view.x) * zoom / view.zoom), y: Math.round(spot.y - (spot.y - view.y) * zoom / view.zoom) };
}
export const nearestZoom = (wanted: number) => ZOOMS.reduce((best, step) => Math.abs(Math.log(step / wanted)) < Math.abs(Math.log(best / wanted)) ? step : best);
