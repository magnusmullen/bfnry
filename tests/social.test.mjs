import assert from "node:assert/strict";
import test from "node:test";
import { checkPassword, hashPassword } from "../app/social/password.ts";
import { contentProblem, imageMime, passwordProblem, usernameProblem } from "../app/social/rules.ts";

test("passwords are salted, hashed and checked", async () => {
  const [first, second] = await Promise.all([hashPassword("bubble bath"), hashPassword("bubble bath")]);
  assert.notEqual(first, second);
  assert.doesNotMatch(first, /bubble/);
  assert.equal(await checkPassword("bubble bath", first), true);
  assert.equal(await checkPassword("Bubble bath", first), false);
});

test("usernames and passwords follow the rules", () => {
  assert.equal(usernameProblem("Magnus_01"), null);
  for (const name of ["ab", "a".repeat(21), "has space", "<b>hi</b>", "Admin"]) assert.notEqual(usernameProblem(name), null);
  assert.equal(passwordProblem("12345678"), null);
  assert.notEqual(passwordProblem("1234567"), null);
});

test("pictures are identified by their bytes", () => {
  assert.equal(imageMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(imageMime(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(imageMime(new TextEncoder().encode("RIFF1234WEBPVP8 ")), "image/webp");
  assert.equal(imageMime(new TextEncoder().encode("<svg onload=alert(1)>")), null);
});

test("posts need words or a matching picture", () => {
  assert.equal(contentProblem("text", "hello", false, 10), null);
  assert.equal(contentProblem("drawing", "", true, 10), null);
  assert.equal(contentProblem("photo", "caption", true, 10), null);
  assert.notEqual(contentProblem("text", "", false, 10), null);
  assert.notEqual(contentProblem("photo", "caption", false, 10), null);
  assert.notEqual(contentProblem("text", "x".repeat(11), false, 10), null);
  assert.notEqual(contentProblem("video", "", true, 10), null);
});
