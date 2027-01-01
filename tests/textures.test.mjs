import assert from "node:assert/strict";
import test from "node:test";
import { addLayer, areaBetween, areaOf, areaPixels, blankTexture, boxPoints, brushPixels, CLEAR, clearArea, copyArea, copyLayer, fillPixels, fitView, flatten, inArea, linePoints, maskEdges, mergeDown, moveLayer, over, paint, pixelAt, removeLayer, resize, seenColor, stampClip, trimClip, updateLayer, zoomAround, ZOOMS } from "../app/textures/engine.ts";

const RED = [255, 0, 0, 255], BLUE = [0, 0, 255, 255];
const dot = (texture, x, y, color, id = 1) => paint(texture, id, [y * texture.w + x], () => color);
const seen = (texture, x, y) => seenColor(texture, y * texture.w + x);

test("repeating textures wrap around every edge, and plain ones stop there", () => {
  const texture = blankTexture(8, 4);
  assert.equal(pixelAt(texture, -1, -1, true), 31);
  assert.equal(pixelAt(texture, 8, 4, true), 0);
  assert.equal(pixelAt(texture, -17, 0, true), 7);
  assert.equal(pixelAt(texture, -1, 0, false), -1);
  assert.equal(pixelAt(texture, 0, 4, false), -1);
});

test("a brush on the corner paints the far sides only when repeating", () => {
  const texture = blankTexture(8, 8);
  assert.deepEqual([...brushPixels(texture, [{ x: 0, y: 0 }], 3, true, null)].sort((a, b) => a - b), [0, 1, 7, 8, 9, 15, 56, 57, 63]);
  assert.equal(brushPixels(texture, [{ x: 0, y: 0 }], 3, false, null).size, 4);
});

test("painting leaves the original alone and stays inside a selection", () => {
  const before = blankTexture(8, 8), pixels = brushPixels(before, linePoints({ x: 0, y: 2 }, { x: 7, y: 2 }), 1, false, { x: 2, y: 2, w: 3, h: 3 });
  const after = paint(before, 1, pixels, () => RED);
  assert.deepEqual([...pixels], [18, 19, 20]);
  assert.deepEqual(seen(after, 2, 2), RED);
  assert.deepEqual(seen(before, 2, 2), CLEAR);
});

test("lines have no gaps and reach both ends", () => {
  for (const to of [{ x: 9, y: 4 }, { x: -3, y: 8 }, { x: 0, y: -5 }, { x: 0, y: 0 }]) {
    const points = linePoints({ x: 0, y: 0 }, to);
    assert.deepEqual(points.at(-1), to);
    assert.equal(points.length, Math.max(Math.abs(to.x), Math.abs(to.y)) + 1);
  }
});

test("boxes can be filled or just outlined", () => {
  assert.equal(boxPoints({ x: 0, y: 0, w: 4, h: 3 }, true).length, 12);
  assert.equal(boxPoints({ x: 0, y: 0, w: 4, h: 3 }, false).length, 10);
});

test("the bucket stops at walls, but goes around them when repeating", () => {
  let texture = blankTexture(8, 8);
  for (let y = 0; y < 8; y++) texture = dot(texture, 3, y, RED);
  assert.equal(fillPixels(texture, 1, { x: 0, y: 0 }, false, null).size, 24);
  assert.equal(fillPixels(texture, 1, { x: 0, y: 0 }, true, null).size, 56);
  assert.equal(fillPixels(texture, 1, { x: 0, y: 0 }, true, { x: 0, y: 0, w: 2, h: 2 }).size, 4);
  assert.equal(fillPixels(texture, 1, { x: -1, y: 0 }, false, null).size, 0);
});

test("selections can cross an edge when repeating, but never grow past the texture", () => {
  const texture = blankTexture(8, 8);
  const across = areaBetween(texture, { x: 6, y: 0 }, { x: 9, y: 1 }, true);
  assert.deepEqual(across, { x: 6, y: 0, w: 4, h: 2 });
  assert.ok(inArea(texture, across, 1, 0, true));
  assert.ok(!inArea(texture, across, 2, 0, true));
  assert.deepEqual(areaBetween(texture, { x: 6, y: 0 }, { x: 9, y: 1 }, false), { x: 6, y: 0, w: 2, h: 2 });
  assert.deepEqual(areaBetween(texture, { x: 5, y: 5 }, { x: -20, y: 5 }, true), { x: -2, y: 5, w: 8, h: 1 });
});

test("moving the whole texture by half and back loses nothing when repeating", () => {
  const all = { x: 0, y: 0, w: 8, h: 8 }, texture = dot(dot(blankTexture(8, 8), 0, 0, RED), 7, 5, BLUE);
  const shift = (from) => stampClip(clearArea(from, 1, all, true), 1, copyArea(from, 1, all, true), 4, 4, true);
  assert.deepEqual(seen(shift(texture), 4, 4), RED);
  assert.deepEqual(seen(shift(texture), 3, 1), BLUE);
  assert.deepEqual(flatten(shift(shift(texture))), flatten(texture));
});

test("see-through squares in a copy leave what's under them alone", () => {
  const texture = dot(blankTexture(4, 4), 1, 0, RED), clip = copyArea(dot(blankTexture(4, 4), 0, 0, BLUE), 1, { x: 0, y: 0, w: 2, h: 1 }, false);
  const stamped = stampClip(texture, 1, clip, 0, 0, false);
  assert.deepEqual(seen(stamped, 0, 0), BLUE);
  assert.deepEqual(seen(stamped, 1, 0), RED);
  const small = trimClip(clip, 1, 4);
  assert.deepEqual([small.w, small.h, ...small.pixels], [1, 1, ...BLUE]);
});

test("layers stack from the bottom up, and hidden ones don't count", () => {
  const [two, top] = addLayer(dot(blankTexture(4, 4), 0, 0, RED), 1);
  const texture = dot(two, 0, 0, BLUE, top);
  assert.deepEqual(seen(texture, 0, 0), BLUE);
  assert.deepEqual(seen(updateLayer(texture, top, { visible: false }), 0, 0), RED);
  assert.deepEqual(seen(moveLayer(texture, top, -1), 0, 0), RED);
  assert.equal(moveLayer(texture, top, 1), texture);
  assert.deepEqual(seen(updateLayer(texture, top, { opacity: 0 }), 0, 0), RED);
  const [copied, copy] = copyLayer(texture, 1);
  assert.deepEqual(copied.layers.map((layer) => layer.id), [1, copy, top]);
  assert.equal(removeLayer(removeLayer(texture, top), 1).layers.length, 1);
});

test("merging down looks the same as before", () => {
  const [two, top] = addLayer(dot(blankTexture(4, 4), 0, 0, RED), 1);
  const texture = updateLayer(dot(dot(two, 0, 0, BLUE, top), 1, 1, BLUE, top), top, { opacity: .5 });
  const merged = mergeDown(texture, top);
  assert.equal(merged.layers.length, 1);
  assert.equal(merged.layers[0].name, "Layer 1");
  assert.deepEqual(flatten(merged), flatten(texture));
  assert.deepEqual(over([0, 0, 255, 128], [0, 0, 0, 0]), [0, 0, 255, 128]);
});

test("resizing keeps every layer, with hard edges when stretched", () => {
  const texture = dot(addLayer(blankTexture(4, 4), 1)[0], 1, 1, RED), big = resize(texture, 8, 8, "stretch");
  assert.equal(big.layers.length, 2);
  for (const [x, y] of [[2, 2], [3, 2], [2, 3], [3, 3]]) assert.deepEqual(seen(big, x, y), RED);
  assert.deepEqual(seen(big, 4, 2), CLEAR);
  assert.deepEqual(flatten(resize(big, 4, 4, "stretch")), flatten(texture));
  const cropped = resize(texture, 2, 6, "crop");
  assert.deepEqual(seen(cropped, 1, 1), RED);
  assert.equal(cropped.layers[0].pixels.length, 2 * 6 * 4);
});

test("the view fits the texture, and zooming keeps the pointer's spot still", () => {
  const view = fitView({ w: 128, h: 128 }, { width: 700, height: 600 }, false);
  assert.deepEqual(view, { zoom: 4, x: 94, y: 44 });
  assert.ok(ZOOMS.includes(fitView({ w: 512, h: 512 }, { width: 0, height: 0 }, true).zoom));
  const near = zoomAround(view, { x: 294, y: 244 }, 8);
  assert.equal((294 - near.x) / near.zoom, (294 - view.x) / view.zoom);
});

test("the wand can allow similar shades, and look past gaps", () => {
  let texture = dot(dot(dot(blankTexture(8, 8), 0, 0, RED), 1, 0, [240, 10, 0, 255]), 5, 5, RED);
  const count = (...options) => fillPixels(texture, 1, { x: 0, y: 0 }, false, null, ...options).size;
  assert.equal(count(), 1);
  assert.equal(count(14), 1);
  assert.equal(count(15), 2);
  assert.equal(count(0, false), 2);
  assert.equal(count(15, false), 3);
  assert.equal(fillPixels(texture, 1, { x: 3, y: 3 }, false, null, 255).size, 61);
});

test("wand selections fit snugly, even across an edge", () => {
  const texture = blankTexture(8, 8), pixels = new Set([7, 0, 8]);
  const wrapped = areaOf(texture, pixels, true);
  assert.deepEqual({ ...wrapped, mask: [...wrapped.mask] }, { x: 7, y: 0, w: 2, h: 2, mask: [1, 1, 0, 1] });
  assert.equal(areaOf(texture, pixels, false).w, 8);
  for (const wrap of [true, false]) assert.deepEqual([...areaPixels(texture, areaOf(texture, pixels, wrap), wrap)].sort(), [0, 7, 8]);
  assert.equal(areaOf(texture, new Set(), true), null);
  assert.equal(maskEdges(wrapped.mask, 2, 2).length, 6);
});

test("only the wand's own squares get copied, cleared or painted", () => {
  const texture = dot(dot(blankTexture(4, 4), 0, 0, RED), 1, 0, BLUE), area = areaOf(texture, new Set([0, 5]), false);
  const cleared = clearArea(texture, 1, area, false);
  assert.deepEqual(seen(cleared, 0, 0), CLEAR);
  assert.deepEqual(seen(cleared, 1, 0), BLUE);
  const clip = copyArea(texture, 1, area, false);
  assert.equal(clip.pixels[7], 0);
  assert.deepEqual([...trimClip(clip, 1, 2).mask], [1, 0]);
  assert.deepEqual([...brushPixels(texture, [{ x: 0, y: 0 }], 4, false, area)], [0, 5]);
});
