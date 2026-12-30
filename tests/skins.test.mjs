import assert from "node:assert/strict";
import test from "node:test";
import { blankSkin, brushTexels, changeModel, CLEAR, clearArea, copyArea, FACES, faceCorners, faceRect, fillTexels, importSkin, LENS, mirrorTexel, netTexel, paint, PARTS, partCenter, partTexels, pickTexel, randomBuffoon, readTexel, SIZE, stampClip, swapHead } from "../app/skins/engine.ts";

const RED = [255, 0, 0, 255];
const seeded = (seed) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const alphaAt = (skin, x, y) => skin.pixels[(y * SIZE + x) * 4 + 3];
const at = (part, layer, face, x, y) => ({ part, layer, face, x, y });

test("faces sit where Minecraft looks for them", () => {
  assert.deepEqual(faceRect("head", "skin", "front", "classic"), { x: 8, y: 8, w: 8, h: 8 });
  assert.deepEqual(faceRect("head", "outer", "front", "classic"), { x: 40, y: 8, w: 8, h: 8 });
  assert.deepEqual(faceRect("body", "skin", "front", "classic"), { x: 20, y: 20, w: 8, h: 12 });
  assert.deepEqual(faceRect("rightArm", "skin", "front", "classic"), { x: 44, y: 20, w: 4, h: 12 });
  assert.deepEqual(faceRect("leftArm", "skin", "back", "slim"), { x: 43, y: 52, w: 3, h: 12 });
  assert.deepEqual(faceRect("leftLeg", "outer", "bottom", "classic"), { x: 8, y: 48, w: 4, h: 4 });
});

test("no two squares share a pixel, on either body shape", () => {
  for (const model of ["classic", "slim"]) {
    const seen = new Set();
    for (const part of PARTS) for (const layer of ["skin", "outer"]) for (const texel of partTexels(part, layer, model)) {
      const rect = faceRect(part, layer, texel.face, model);
      const x = rect.x + texel.x, y = rect.y + texel.y;
      assert.ok(x < SIZE && y < SIZE);
      assert.ok(!seen.has(y * SIZE + x)); seen.add(y * SIZE + x);
    }
    assert.equal(seen.size, model === "classic" ? 3264 : 3264 - 4 * 32);
  }
});

test("the flat view's empty corners aren't paintable", () => {
  assert.equal(netTexel("head", "skin", "classic", 0, 0), null);
  assert.equal(netTexel("head", "skin", "classic", 31, 7), null);
  assert.deepEqual(netTexel("head", "skin", "classic", 8, 8), at("head", "skin", "front", 0, 0));
});

test("painting leaves the original alone, and the brush stays on its face", () => {
  const before = blankSkin("classic"), corner = at("head", "skin", "front", 0, 0);
  const texels = brushTexels(corner, 3, "classic");
  assert.equal(texels.length, 4);
  const after = paint(before, texels, () => RED);
  assert.deepEqual(readTexel(after, corner), RED);
  assert.notDeepEqual(readTexel(before, corner), RED);
});

test("fill stops at other colors and at the edge of the face", () => {
  const wall = Array.from({ length: 8 }, (_, y) => at("head", "skin", "front", 3, y));
  const skin = paint(blankSkin("classic"), wall, () => RED);
  assert.equal(fillTexels(skin, at("head", "skin", "front", 0, 0)).length, 24);
  assert.equal(fillTexels(skin, at("head", "skin", "back", 0, 0)).length, 64);
});

test("mirroring swaps sides and undoes itself", () => {
  assert.deepEqual(mirrorTexel(at("rightArm", "skin", "right", 0, 5), "slim"), at("leftArm", "skin", "left", 3, 5));
  assert.deepEqual(mirrorTexel(at("rightArm", "outer", "front", 0, 5), "slim"), at("leftArm", "outer", "front", 2, 5));
  for (const part of PARTS) for (const texel of partTexels(part, "skin", "classic")) assert.deepEqual(mirrorTexel(mirrorTexel(texel, "classic"), "classic"), texel);
});

test("slim skins survive a trip to classic arms and back", () => {
  const slim = randomBuffoon("slim", seeded(7));
  assert.deepEqual(changeModel(changeModel(slim, "classic"), "slim").pixels, slim.pixels);
});

test("opening a saved skin gives back the same skin and arm shape", () => {
  for (const model of ["classic", "slim"]) for (let seed = 1; seed < 30; seed++) {
    const skin = randomBuffoon(model, seeded(seed));
    const opened = importSkin(SIZE, SIZE, skin.pixels);
    assert.equal(opened.model, model);
    assert.deepEqual(opened.pixels, skin.pixels);
  }
});

test("opened skins get a solid skin layer and lose stray pixels", () => {
  const skin = importSkin(SIZE, SIZE, new Uint8ClampedArray(SIZE * SIZE * 4).fill(120));
  assert.equal(alphaAt(skin, 8, 8), 255);
  assert.equal(alphaAt(skin, 40, 8), 120);
  assert.equal(alphaAt(skin, 0, 0), 0);
  assert.throws(() => importSkin(128, 128, new Uint8ClampedArray(128 * 128 * 4)), /64×64/);
});

test("old 64×32 skins get a mirrored left arm and leg, and no solid hat", () => {
  const source = new Uint8ClampedArray(SIZE * 32 * 4).fill(255);
  source.set(RED, (20 * SIZE + 44) * 4); // The outer edge of the right arm's front.
  const skin = importSkin(SIZE, 32, source);
  assert.equal(skin.model, "classic");
  assert.deepEqual(readTexel(skin, at("rightArm", "skin", "front", 0, 0)), RED);
  assert.deepEqual(readTexel(skin, at("leftArm", "skin", "front", 3, 0)), RED);
  assert.deepEqual(readTexel(skin, at("leftLeg", "skin", "back", 1, 1)), [255, 255, 255, 255]);
  assert.deepEqual(readTexel(skin, at("head", "outer", "front", 1, 1)), CLEAR);
});

test("copied squares land where they're put, on any part, and skip empty corners", () => {
  const skin = paint(blankSkin("classic"), [at("head", "skin", "front", 0, 0)], () => RED);
  const clip = copyArea(skin, "head", "skin", { x: 7, y: 7, w: 2, h: 2 });
  assert.deepEqual(clip.colors[0], null);
  assert.deepEqual(clip.colors[3], RED);
  const pasted = stampClip(skin, "body", "skin", clip, 3, 3);
  assert.deepEqual(readTexel(pasted, at("body", "skin", "front", 0, 0)), RED);
  assert.deepEqual(stampClip(skin, "body", "skin", clip, -5, 40).pixels, skin.pixels);
});

test("see-through squares don't rub out what they're pasted on", () => {
  const skin = paint(blankSkin("slim"), [at("head", "outer", "top", 0, 0)], () => RED);
  const clip = copyArea(skin, "head", "outer", { x: 9, y: 0, w: 1, h: 1 });
  assert.deepEqual(stampClip(skin, "head", "outer", clip, 8, 0).pixels, skin.pixels);
});

test("clearing an area leaves white skin or an empty outer layer, and nothing else changes", () => {
  const area = { x: 8, y: 8, w: 2, h: 1 }, skin = randomBuffoon("classic", seeded(3));
  const changed = (after) => { let count = 0; for (let i = 0; i < SIZE * SIZE; i++) if ([0, 1, 2, 3].some((c) => after.pixels[i * 4 + c] !== skin.pixels[i * 4 + c])) count++; return count; };
  const cleared = clearArea(skin, "head", "skin", area);
  assert.equal(changed(cleared), 2);
  assert.deepEqual(readTexel(cleared, at("head", "skin", "front", 1, 0)), [255, 255, 255, 255]);
  assert.deepEqual(readTexel(clearArea(skin, "head", "outer", area), at("head", "outer", "front", 0, 0)), CLEAR);
});

test("borrowing a head takes both layers and leaves the body and arms alone", () => {
  const mine = randomBuffoon("slim", seeded(5)), theirs = randomBuffoon("classic", seeded(9)), mixed = swapHead(mine, theirs);
  assert.equal(mixed.model, "slim");
  for (const part of PARTS) for (const layer of ["skin", "outer"]) for (const texel of partTexels(part, layer, "slim")) {
    assert.deepEqual(readTexel(mixed, texel), readTexel(part === "head" ? theirs : mine, texel));
  }
});

test("pointing at the 3D figure finds the square drawn there", () => {
  const aspect = .8;
  for (const model of ["classic", "slim"]) for (const layer of ["skin", "outer"]) for (const part of PARTS) for (const [yaw, pitch] of [[0, 0], [.6, .3], [-2.5, -.4], [1.6, 1.2], [3.1, -1.2]]) {
    const camera = { yaw, pitch, distance: 40, target: partCenter(part, model) };
    let hits = 0;
    for (const face of FACES) {
      const [corner, across, down] = faceCorners(part, layer, face, model), { w, h } = faceRect(part, layer, face, model);
      for (const [x, y] of [[0, 0], [w - 1, 0], [1, h - 1]]) {
        // Draw the square's middle the way the shader in view3d.ts does.
        const p = corner.map((value, axis) => value + (across[axis] - value) * (x + .5) / w + (down[axis] - value) * (y + .5) / h - camera.target[axis]);
        const turned = [Math.cos(yaw) * p[0] + Math.sin(yaw) * p[2], p[1], Math.cos(yaw) * p[2] - Math.sin(yaw) * p[0]];
        const up = Math.cos(pitch) * turned[1] - Math.sin(pitch) * turned[2], near = Math.sin(pitch) * turned[1] + Math.cos(pitch) * turned[2];
        const away = camera.distance - near;
        const found = pickTexel(camera, turned[0] * LENS / aspect / away, up * LENS / away, aspect, layer, model, [part]);
        assert.ok(found);
        // Squares on the far side are hidden behind a nearer face.
        if (found.face === face) { assert.deepEqual(found, at(part, layer, face, x, y)); hits++; }
      }
    }
    assert.ok(hits >= 3);
  }
});
