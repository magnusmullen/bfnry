import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("uses a persistent guest player when no authenticated user is available", async () => {
  const [player, account, game] = await Promise.all([
    readFile(new URL("app/player.ts", root), "utf8"),
    readFile(new URL("app/api/account/route.ts", root), "utf8"),
    readFile(new URL("app/api/game/route.ts", root), "utf8"),
  ]);

  assert.match(player, /crypto\.randomUUID\(\)/);
  assert.match(player, /HttpOnly; SameSite=Lax/);
  assert.match(account, /getPlayerIdentity\(request\)/);
  assert.match(account, /Set-Cookie/);
  assert.match(game, /getPlayerIdentity\(request\)/);
  assert.match(game, /Set-Cookie/);
  assert.doesNotMatch(account, /Sign in required/);
  assert.doesNotMatch(game, /Sign in required/);
});

test("homepage offers all four games, the Pulse, the Skin Lab, the Texture Lab and account controls", async () => {
  const [arcade, pulsePage] = await Promise.all([
    readFile(new URL("app/Arcade.tsx", root), "utf8"),
    readFile(new URL("app/pulse/page.tsx", root), "utf8"),
  ]);

  for (const game of ["slots", "blackjack", "odd", "garden"]) {
    assert.ok(arcade.includes(`aria-selected={game === "${game}"}`), `${game} needs a tab`);
  }
  assert.match(arcade, /<BlackjackTable /);
  assert.match(arcade, /<Garden onProfile=\{setProfile\} \/>/);
  assert.match(arcade, /type="radio" name="choice" value="odd"/);
  assert.match(arcade, /type="radio" name="choice" value="even"/);
  assert.match(arcade, /<Link href="\/pulse">Pulse<\/Link>/);
  assert.match(arcade, /<Link href="\/skins">Skins<\/Link>/);
  assert.match(arcade, /<Link href="\/textures">Textures<\/Link>/);
  assert.match(pulsePage, /<Pulse \/>/);
  assert.match(arcade, /<AccountControl me=\{account\} \/>/);
});

test("homepage reports account and game errors with a way to retry", async () => {
  const arcade = await readFile(new URL("app/Arcade.tsx", root), "utf8");

  assert.match(arcade, /\{accountError && <div className="message error" role="alert">/);
  assert.match(arcade, /onClick=\{\(\) => void loadAccount\(\)\}>Try again/);
  assert.match(arcade, /\{gameError && <p className="message error" role="alert">/);
});

test("defines promo-code rewards and repeatability", async () => {
  const redeem = await readFile(new URL("app/api/redeem/route.ts", root), "utf8");

  assert.match(redeem, /"muertos rojos": \{ reward: 175, repeatable: false \}/);
  assert.match(redeem, /"for god so loved the world": \{ reward: 190, repeatable: true \}/);
  assert.match(redeem, /balance = balance \+ \?/);
});
