// The Minecraft skin format and everything the Skin Lab does to one. Nothing here touches the page,
// so tests can run it directly. Skins are immutable: every edit returns a new one, which keeps undo simple.

export const SIZE = 64;
export type Model = "classic" | "slim";
export type Layer = "skin" | "outer";
export type Skin = { model: Model; pixels: Uint8ClampedArray<ArrayBuffer> };
export type Color = readonly [red: number, green: number, blue: number, alpha: number];

export const PARTS = ["head", "body", "rightArm", "leftArm", "rightLeg", "leftLeg"] as const;
export type Part = typeof PARTS[number];
export const FACES = ["top", "bottom", "right", "front", "left", "back"] as const;
export type Face = typeof FACES[number];
/** One square of one face. `x` and `y` count from the face's own top left corner. */
export type Texel = { part: Part; layer: Layer; face: Face; x: number; y: number };
export type Rect = { x: number; y: number; w: number; h: number };
export type Vec = [x: number, y: number, z: number];

/** The skin layer can't be see-through in the game, so rubbing it out leaves this instead. */
export const BLANK: Color = [255, 255, 255, 255];
export const CLEAR: Color = [0, 0, 0, 0];

// Where each part's unfolded box starts in the picture, for both layers.
const ORIGIN: Record<Part, Record<Layer, [number, number]>> = {
  head: { skin: [0, 0], outer: [32, 0] },
  body: { skin: [16, 16], outer: [16, 32] },
  rightArm: { skin: [40, 16], outer: [40, 32] },
  leftArm: { skin: [32, 48], outer: [48, 48] },
  rightLeg: { skin: [0, 16], outer: [0, 32] },
  leftLeg: { skin: [16, 48], outer: [0, 48] },
};
const TWIN: Record<Part, Part> = { head: "head", body: "body", rightArm: "leftArm", leftArm: "rightArm", rightLeg: "leftLeg", leftLeg: "rightLeg" };
const FACE_TWIN: Record<Face, Face> = { top: "top", bottom: "bottom", front: "front", back: "back", left: "right", right: "left" };

/** Width, height and depth of a part, in skin pixels. */
export function partSize(part: Part, model: Model): Vec {
  if (part === "head") return [8, 8, 8];
  if (part === "body") return [8, 12, 4];
  return [model === "slim" && part.endsWith("Arm") ? 3 : 4, 12, 4];
}

/** The area of the picture that holds a part's whole unfolded box. */
export function netRect(part: Part, layer: Layer, model: Model): Rect {
  const [w, h, d] = partSize(part, model);
  const [x, y] = ORIGIN[part][layer];
  return { x, y, w: 2 * (w + d), h: h + d };
}

export function faceRect(part: Part, layer: Layer, face: Face, model: Model): Rect {
  const [w, h, d] = partSize(part, model);
  const [u, v] = ORIGIN[part][layer];
  switch (face) {
    case "top": return { x: u + d, y: v, w, h: d };
    case "bottom": return { x: u + d + w, y: v, w, h: d };
    case "right": return { x: u, y: v + d, w: d, h };
    case "front": return { x: u + d, y: v + d, w, h };
    case "left": return { x: u + d + w, y: v + d, w: d, h };
    case "back": return { x: u + 2 * d + w, y: v + d, w, h };
  }
}

/** Which face square sits at a spot on a part's unfolded box, or null in its empty corners. */
export function netTexel(part: Part, layer: Layer, model: Model, column: number, row: number): Texel | null {
  const net = netRect(part, layer, model);
  for (const face of FACES) {
    const rect = faceRect(part, layer, face, model);
    const x = net.x + column - rect.x, y = net.y + row - rect.y;
    if (x >= 0 && y >= 0 && x < rect.w && y < rect.h) return { part, layer, face, x, y };
  }
  return null;
}

const texelAt = (texel: Texel, model: Model) => {
  const rect = faceRect(texel.part, texel.layer, texel.face, model);
  return ((rect.y + texel.y) * SIZE + rect.x + texel.x) * 4;
};
export function readTexel(skin: Skin, texel: Texel): Color {
  const at = texelAt(texel, skin.model);
  return [skin.pixels[at], skin.pixels[at + 1], skin.pixels[at + 2], skin.pixels[at + 3]];
}

/** The same square on the other side of the body. */
export function mirrorTexel(texel: Texel, model: Model): Texel {
  const { w } = faceRect(texel.part, texel.layer, texel.face, model);
  return { ...texel, part: TWIN[texel.part], face: FACE_TWIN[texel.face], x: w - 1 - texel.x };
}

/** The squares a brush covers. It stays on the face it was put down on. */
export function brushTexels(texel: Texel, size: number, model: Model): Texel[] {
  const { w, h } = faceRect(texel.part, texel.layer, texel.face, model);
  const back = Math.floor((size - 1) / 2), found: Texel[] = [];
  for (let y = texel.y - back; y < texel.y - back + size; y++) for (let x = texel.x - back; x < texel.x - back + size; x++) {
    if (x >= 0 && y >= 0 && x < w && y < h) found.push({ ...texel, x, y });
  }
  return found;
}

/** The joined-up squares of one color around a square, on its face. */
export function fillTexels(skin: Skin, texel: Texel): Texel[] {
  const { w, h } = faceRect(texel.part, texel.layer, texel.face, skin.model);
  const from = readTexel(skin, texel).join();
  const seen = new Set<number>(), found: Texel[] = [], stack = [texel];
  while (stack.length) {
    const next = stack.pop()!, { x, y } = next;
    if (x < 0 || y < 0 || x >= w || y >= h || seen.has(y * w + x)) continue;
    seen.add(y * w + x);
    if (readTexel(skin, next).join() !== from) continue;
    found.push(next);
    stack.push({ ...next, x: x - 1 }, { ...next, x: x + 1 }, { ...next, y: y - 1 }, { ...next, y: y + 1 });
  }
  return found;
}

export function paint(skin: Skin, texels: Texel[], color: (texel: Texel) => Color): Skin {
  const pixels = skin.pixels.slice();
  for (const texel of texels) pixels.set(color(texel), texelAt(texel, skin.model));
  return { model: skin.model, pixels };
}

/** Squares lifted from the flat view. Empty corners are null. */
export type Clip = { w: number; h: number; colors: (Color | null)[] };

/** Copies an area of a part's unfolded box. */
export function copyArea(skin: Skin, part: Part, layer: Layer, area: Rect): Clip {
  const colors = Array.from({ length: area.w * area.h }, (_, index) => {
    const texel = netTexel(part, layer, skin.model, area.x + index % area.w, area.y + Math.floor(index / area.w));
    return texel && readTexel(skin, texel);
  });
  return { w: area.w, h: area.h, colors };
}

/** Puts copied squares down with their top left at a spot. See-through ones leave what's there alone. */
export function stampClip(skin: Skin, part: Part, layer: Layer, clip: Clip, column: number, row: number): Skin {
  const colors = new Map<Texel, Color>();
  clip.colors.forEach((color, index) => {
    const texel = color?.[3] ? netTexel(part, layer, skin.model, column + index % clip.w, row + Math.floor(index / clip.w)) : null;
    if (texel) colors.set(texel, color!);
  });
  return paint(skin, [...colors.keys()], (texel) => colors.get(texel)!);
}

/** Rubs out an area of a part's unfolded box. */
export function clearArea(skin: Skin, part: Part, layer: Layer, area: Rect): Skin {
  const texels = partTexels(part, layer, skin.model).filter((texel) => {
    const net = netRect(part, layer, skin.model), face = faceRect(part, layer, texel.face, skin.model);
    const x = face.x - net.x + texel.x, y = face.y - net.y + texel.y;
    return x >= area.x && y >= area.y && x < area.x + area.w && y < area.y + area.h;
  });
  return paint(skin, texels, () => layer === "skin" ? BLANK : CLEAR);
}

/** Gives a skin another skin's head, hat and hair included. */
export function swapHead(skin: Skin, from: Skin): Skin {
  return paint(skin, [...partTexels("head", "skin", skin.model), ...partTexels("head", "outer", skin.model)], (texel) => readTexel(from, texel));
}

/** Nudges a color a little lighter or darker, for the grainy look most skins have. */
export function speckle([red, green, blue, alpha]: Color, random: number): Color {
  const shift = Math.round((random - .5) * 26);
  const nudge = (value: number) => Math.min(255, Math.max(0, value + shift));
  return [nudge(red), nudge(green), nudge(blue), alpha];
}

export const fromHex = (hex: string): Color => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255];
export const toHex = ([red, green, blue]: Color) => `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;

/** Copies one skin's faces into a clean picture: no stray pixels, and a solid skin layer. */
function rebuild(skin: Skin, model: Model): Skin {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (const part of PARTS) for (const layer of ["skin", "outer"] as const) for (const face of FACES) {
    const { w, h } = faceRect(part, layer, face, model);
    const oldWidth = faceRect(part, layer, face, skin.model).w;
    // Slim arms are a column narrower. Doubling the middle column and dropping it again loses nothing.
    const columns = w === oldWidth ? null : w === 3 ? [0, 1, 3] : [0, 1, 1, 2];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [red, green, blue, alpha] = readTexel(skin, { part, layer, face, x: columns ? columns[x] : x, y });
      const color = layer === "skin" ? [red, green, blue, 255] : alpha ? [red, green, blue, alpha] : CLEAR;
      pixels.set(color, texelAt({ part, layer, face, x, y }, model));
    }
  }
  return { model, pixels };
}
export const changeModel = (skin: Skin, model: Model) => skin.model === model ? skin : rebuild(skin, model);

/** Reads a skin picture's pixels. Old 64×32 skins get their missing left arm and leg. */
export function importSkin(width: number, height: number, source: Uint8ClampedArray): Skin {
  if (width !== SIZE || (height !== SIZE && height !== SIZE / 2)) throw new Error("Skins need to be 64×64 pixels (or 64×32 for really old ones).");
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  pixels.set(source);
  if (height === SIZE) {
    // Slim arms leave this spot empty.
    const model = pixels[(20 * SIZE + 54) * 4 + 3] ? "classic" : "slim";
    return rebuild({ model, pixels }, model);
  }
  let skin: Skin = { model: "classic", pixels };
  for (const part of ["rightArm", "rightLeg"] as const) for (const face of FACES) {
    const { w, h } = faceRect(part, "skin", face, "classic");
    const texels: Texel[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) texels.push(mirrorTexel({ part, layer: "skin", face, x, y }, "classic"));
    const old = skin;
    skin = paint(skin, texels, (texel) => readTexel(old, mirrorTexel(texel, "classic")));
  }
  // Like the game, treat a completely solid hat on an old skin as no hat.
  const hat = partTexels("head", "outer", "classic");
  if (hat.every((texel) => readTexel(skin, texel)[3] === 255)) skin = paint(skin, hat, () => CLEAR);
  return rebuild(skin, "classic");
}

export function partTexels(part: Part, layer: Layer, model: Model, only: readonly Face[] = FACES): Texel[] {
  return only.flatMap((face) => {
    const { w, h } = faceRect(part, layer, face, model);
    return Array.from({ length: w * h }, (_, index) => ({ part, layer, face, x: index % w, y: Math.floor(index / w) }));
  });
}

export function blankSkin(model: Model): Skin {
  const empty: Skin = { model, pixels: new Uint8ClampedArray(SIZE * SIZE * 4) };
  return paint(empty, PARTS.flatMap((part) => partTexels(part, "skin", model)), () => BLANK);
}

const SKIN_TONES = ["#f6d3b8", "#eab68f", "#c98a5e", "#9a623c", "#6d4229", "#8fd672", "#7cc9e8"];
const HAIR = ["#2b211d", "#5a3825", "#a5622d", "#e3b655", "#d8d8d8", "#e8505b", "#4dc7e7", "#8d6be8", "#f58fc4"];
const CLOTHES = ["#2fb8a6", "#4dc7e7", "#2f7fd1", "#75d95b", "#ffc93d", "#ff9f45", "#e8505b", "#8d6be8", "#f58fc4", "#ffffff"];
const TROUSERS = ["#2c4a78", "#3b3f4a", "#6b4d33", "#4c7a4a", "#7a4a7d", "#c9b38a"];

/** Dresses up a random character to start from. `random` works like Math.random. */
export function randomBuffoon(model: Model, random: () => number): Skin {
  const pick = (colors: string[]) => fromHex(colors[Math.floor(random() * colors.length)]);
  const tone = pick(SKIN_TONES), hair = pick(HAIR), shirt = pick(CLOTHES), trousers = pick(TROUSERS), eyes = pick(["#2f7fd1", "#3c8a4a", "#5a3825", "#1f3f57"]);
  const trim = pick(CLOTHES.filter((color) => color !== toHex(shirt)));
  const shoes = fromHex("#33363f"), white = fromHex("#ffffff"), nose = fromHex("#f0434f"), mouth = fromHex("#8c3340");
  const longHair = random() < .5, longSleeves = random() < .5, hat = random() < .6, pattern = Math.floor(random() * 3);
  let skin = blankSkin(model);
  const dress = (part: Part, layer: Layer, color: (texel: Texel) => Color | null) => {
    const colors = new Map<Texel, Color>();
    for (const texel of partTexels(part, layer, model)) {
      const chosen = color(texel);
      if (chosen) colors.set(texel, speckle(chosen, random()));
    }
    skin = paint(skin, [...colors.keys()], (texel) => colors.get(texel)!);
  };

  dress("head", "skin", ({ face, x, y }) => {
    if (face === "top") return hair;
    if (face === "bottom") return tone;
    if (face === "back") return y < (longHair ? 8 : 6) ? hair : tone;
    if (face !== "front") {
      const fromBack = face === "right" ? x : 7 - x;
      return y < 3 || (fromBack < 3 && y < (longHair ? 8 : 5)) ? hair : tone;
    }
    if (y < 2 || (y === 2 && (x < 2 || x > 5))) return hair;
    if (y === 4 && (x === 1 || x === 6)) return white;
    if (y === 4 && (x === 2 || x === 5)) return eyes;
    if (y === 5 && (x === 3 || x === 4)) return nose;
    if ((y === 6 && (x === 2 || x === 5)) || (y === 7 && (x === 3 || x === 4))) return mouth;
    return tone;
  });
  dress("body", "skin", ({ face, x, y }) => {
    if (face === "top") return shirt;
    if (face === "bottom" || y > 10) return trousers;
    if (pattern === 0) return y % 4 > 1 ? trim : shirt;
    if (pattern === 1) return face === "front" && x > 1 && x < 6 && y > 2 && y < 7 ? trim : shirt;
    return face === "front" && (x === 3 || x === 4) && y % 3 === 1 ? trim : shirt;
  });
  for (const part of ["rightArm", "leftArm"] as const) dress(part, "skin", ({ face, y }) => {
    if (face === "top") return shirt;
    if (face === "bottom") return tone;
    const cuff = longSleeves ? 9 : 4;
    return y < cuff ? shirt : y === cuff ? trim : tone;
  });
  for (const part of ["rightLeg", "leftLeg"] as const) dress(part, "skin", ({ face, y }) => face === "bottom" || (face !== "top" && y > 8) ? shoes : trousers);
  if (hat) dress("head", "outer", ({ face, y }) => face === "bottom" ? null : face === "top" || y === 0 ? shirt : y === 1 ? trim : null);
  return skin;
}

// The 3D figure. It faces +z, stands on y = 0, and its right arm is at -x (the viewer's left).
export type Camera = { yaw: number; pitch: number; distance: number; target: Vec };
/** 1 / tan(half the field of view). */
export const LENS = 3.2;
export function partCenter(part: Part, model: Model): Vec {
  const arm = 4 + partSize("leftArm", model)[0] / 2;
  switch (part) {
    case "head": return [0, 28, 0];
    case "body": return [0, 18, 0];
    case "rightArm": return [-arm, 18, 0];
    case "leftArm": return [arm, 18, 0];
    case "rightLeg": return [-2, 6, 0];
    case "leftLeg": return [2, 6, 0];
  }
}
// How far the outer layer floats off the skin. Neighbors differ slightly so their faces never share a plane.
const PUFF: Record<Part, number> = { head: .5, body: .25, rightArm: .27, leftArm: .27, rightLeg: .23, leftLeg: .21 };

/** A face's corners in order: top left, top right, bottom left, bottom right, as they appear in the picture. */
export function faceCorners(part: Part, layer: Layer, face: Face, model: Model): [Vec, Vec, Vec, Vec] {
  const center = partCenter(part, model), size = partSize(part, model), puff = layer === "outer" ? PUFF[part] : 0;
  const [x0, y0, z0] = center.map((value, axis) => value - size[axis] / 2 - puff);
  const [x1, y1, z1] = center.map((value, axis) => value + size[axis] / 2 + puff);
  switch (face) {
    case "top": return [[x0, y1, z0], [x1, y1, z0], [x0, y1, z1], [x1, y1, z1]];
    case "bottom": return [[x0, y0, z0], [x1, y0, z0], [x0, y0, z1], [x1, y0, z1]];
    case "right": return [[x0, y1, z0], [x0, y1, z1], [x0, y0, z0], [x0, y0, z1]];
    case "front": return [[x0, y1, z1], [x1, y1, z1], [x0, y0, z1], [x1, y0, z1]];
    case "left": return [[x1, y1, z1], [x1, y1, z0], [x1, y0, z1], [x1, y0, z0]];
    case "back": return [[x1, y1, z0], [x0, y1, z0], [x1, y0, z0], [x0, y0, z0]];
  }
}

/** Finds the square under a point of the 3D view. `x` and `y` run from -1 to 1, with y pointing up. */
export function pickTexel(camera: Camera, x: number, y: number, aspect: number, layer: Layer, model: Model, parts: readonly Part[] = PARTS): Texel | null {
  const cosYaw = Math.cos(camera.yaw), sinYaw = Math.sin(camera.yaw), cosPitch = Math.cos(camera.pitch), sinPitch = Math.sin(camera.pitch);
  // Undoes the turning that view3d.ts does when it draws.
  const unturn = ([a, b, c]: Vec): Vec => {
    const up = cosPitch * b + sinPitch * c, near = cosPitch * c - sinPitch * b;
    return [cosYaw * a - sinYaw * near, up, sinYaw * a + cosYaw * near];
  };
  const eye = unturn([0, 0, camera.distance]).map((value, axis) => value + camera.target[axis]);
  const ray = unturn([x * aspect / LENS, y / LENS, -1]);
  let nearest = Infinity, found: Texel | null = null;
  for (const part of parts) for (const face of FACES) {
    const [corner, across, down] = faceCorners(part, layer, face, model);
    const axis = face === "left" || face === "right" ? 0 : face === "top" || face === "bottom" ? 1 : 2;
    const outward = face === "left" || face === "top" || face === "front" ? 1 : -1;
    if (ray[axis] * outward >= 0) continue;
    const time = (corner[axis] - eye[axis]) / ray[axis];
    if (time <= 0 || time >= nearest) continue;
    const along = (to: Vec) => {
      const side = to.findIndex((value, index) => value !== corner[index]);
      return (eye[side] + ray[side] * time - corner[side]) / (to[side] - corner[side]);
    };
    const u = along(across), v = along(down);
    if (u < 0 || v < 0 || u >= 1 || v >= 1) continue;
    const { w, h } = faceRect(part, layer, face, model);
    nearest = time;
    found = { part, layer, face, x: Math.floor(u * w), y: Math.floor(v * h) };
  }
  return found;
}
