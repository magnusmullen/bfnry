// Runs the built site (npm test builds it first) against a throwaway in-memory database.
import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import test, { after, before } from "node:test";
import { fileURLToPath } from "node:url";
import { temporaryPassword } from "../app/social/password.ts";
import { ACCOUNTS_PER_PAGE, passwordProblem } from "../app/social/rules.ts";

const { Miniflare } = createRequire(createRequire(import.meta.url).resolve("wrangler"))("miniflare");
const server = fileURLToPath(new URL("../dist/server/", import.meta.url));
const OLD_PASSWORD = "old bubble bath";
let site, db;

async function call(path, { body, cookie } = {}) {
  const response = await site.dispatchFetch(`http://localhost${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...(cookie && { cookie }), ...(body && { "content-type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text), headers: response.headers, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
const logIn = (username, password) => call("/api/auth", { body: { action: "login", username, password } });
const list = (cookie, query = "") => call(`/api/admin/accounts${query}`, { cookie });
const reset = (cookie, username) => call("/api/admin/accounts", { cookie, body: { action: "reset-password", username } });
const signedInAs = async (cookie) => (await call("/api/account", { cookie })).json.account?.username ?? null;
const cookies = {};

before(async () => {
  const files = (await readdir(server, { recursive: true })).filter((file) => file.endsWith(".js"));
  site = new Miniflare({
    modulesRoot: server, modules: ["index.js", ...files.filter((file) => file !== "index.js")].map((file) => ({ type: "ESModule", path: join(server, file) })),
    compatibilityDate: "2026-05-15", compatibilityFlags: ["nodejs_compat"], d1Databases: ["DB"],
  });
  db = await site.getD1Database("DB");
  for (const username of ["Boss", "OtherBoss", "Bub_ble", "Bubxble"]) {
    const made = await call("/api/auth", { body: { action: "signup", username, password: OLD_PASSWORD } });
    assert.equal(made.status, 200, made.text);
    cookies[username] = made.cookie;
  }
  await db.prepare("INSERT INTO admins (account_id, created_at) SELECT id, 1 FROM accounts WHERE username LIKE '%Boss'").run();
});
after(() => site?.dispose());

test("temporary passwords are long, random and easy to read out", () => {
  const passwords = Array.from({ length: 200 }, temporaryPassword);
  assert.equal(new Set(passwords).size, 200);
  for (const password of passwords) assert.match(password, /^[a-km-np-z2-9]{4}(-[a-km-np-z2-9]{4}){3}$/);
  assert.equal(passwordProblem(passwords[0]), null);
});

test("guests and ordinary accounts can’t list accounts or reset passwords", async () => {
  for (const [cookie, status] of [[undefined, 401], ["bfnry_session=made-up", 401], [cookies.Bubxble, 403]]) {
    for (const response of [await list(cookie), await reset(cookie, "Bub_ble")]) {
      assert.equal(response.status, status);
      assert.deepEqual(Object.keys(response.json), ["error"]);
    }
  }
  assert.equal(await signedInAs(cookies.Bub_ble), "Bub_ble");
});

test("admins see accounts without any private details", async () => {
  const response = await list(cookies.Boss);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.json.total, 4);
  for (const account of response.json.accounts) assert.deepEqual(Object.keys(account).sort(), ["admin", "avatar", "balance", "banned", "joined", "username"]);
  assert.doesNotMatch(response.text, /bfnry\.local|100000:/);
  assert.equal(response.json.accounts.find(({ username }) => username === "Boss").admin, true);
  assert.equal(response.json.accounts.find(({ username }) => username === "Bub_ble").balance, 100);
});

test("a reset replaces the password and signs the account out everywhere", async () => {
  const second = (await logIn("Bub_ble", OLD_PASSWORD)).cookie;
  for (let tries = 0; tries < 8; tries++) await logIn("Bub_ble", "wrong guess");
  assert.equal((await logIn("Bub_ble", OLD_PASSWORD)).status, 429);

  const response = await reset(cookies.Boss, "bub_BLE");
  assert.equal(response.status, 200, response.text);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(Object.keys(response.json).sort(), ["password", "username"]);
  assert.equal(await signedInAs(cookies.Bub_ble), null);
  assert.equal(await signedInAs(second), null);
  assert.equal((await logIn("Bub_ble", OLD_PASSWORD)).status, 401);
  assert.equal(await signedInAs((await logIn("Bub_ble", response.json.password)).cookie), "Bub_ble");

  // Nobody else is affected, and the password itself isn't saved anywhere.
  assert.equal(await signedInAs(cookies.Bubxble), "Bubxble");
  assert.equal(await signedInAs(cookies.Boss), "Boss");
  for (const table of ["accounts", "sessions", "auth_attempts"]) {
    const { results } = await db.prepare(`SELECT * FROM ${table}`).all();
    assert.ok(!JSON.stringify(results).includes(response.json.password), `${table} holds the password`);
  }
});

test("no admin’s password can be reset, including your own", async () => {
  for (const username of ["OtherBoss", "Boss"]) assert.equal((await reset(cookies.Boss, username)).status, 403);
  assert.equal(await signedInAs(cookies.OtherBoss), "OtherBoss");
  assert.equal(await signedInAs(cookies.Boss), "Boss");
  assert.equal((await reset(cookies.Boss, "nobody")).status, 404);
});

test("the list can be searched and paged", async () => {
  // An underscore is a letter here, not a wildcard.
  assert.deepEqual((await list(cookies.Boss, "?q=BUB_")).json.accounts.map(({ username }) => username), ["Bub_ble"]);
  await db.batch(Array.from({ length: ACCOUNTS_PER_PAGE }, (_, index) =>
    db.prepare("INSERT INTO accounts (id, username, username_key, password_hash, player_key, created_at) VALUES (?1, ?1, ?1, 'x', ?1, ?2)").bind(`filler${index}`, index)));
  const pages = await Promise.all([1, 2, 99].map((page) => list(cookies.Boss, `?page=${page}`)));
  assert.deepEqual(pages.map(({ json }) => [json.page, json.pages, json.accounts.length]), [[1, 2, ACCOUNTS_PER_PAGE], [2, 2, 4], [2, 2, 4]]);
  assert.equal(new Set(pages.slice(0, 2).flatMap(({ json }) => json.accounts.map(({ username }) => username))).size, ACCOUNTS_PER_PAGE + 4);
});

test("banned accounts are marked, and their hidden picture isn’t linked", async () => {
  await db.prepare("UPDATE accounts SET avatar_id = 'pic' WHERE username = 'Bubxble'").run();
  assert.equal((await call("/api/admin", { cookie: cookies.Boss, body: { action: "ban", username: "Bubxble" } })).status, 200);
  const [account] = (await list(cookies.Boss, "?q=bubxble")).json.accounts;
  assert.deepEqual([account.banned, account.avatar], [true, null]);
});

test("each admin gets ten resets an hour", async () => {
  const statuses = [];
  for (let count = 0; count < 11; count++) statuses.push((await reset(cookies.OtherBoss, "filler1")).status);
  assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
});

const changePassword = (cookie, password, newPassword) => call("/api/auth", { cookie, body: { action: "change-password", password, newPassword } });
const NEW_PASSWORD = "new bubble bath";

test("changing a password needs a session, the current password and a valid new one", async () => {
  cookies.Changer = (await call("/api/auth", { body: { action: "signup", username: "Changer", password: OLD_PASSWORD } })).cookie;
  assert.equal((await changePassword(undefined, OLD_PASSWORD, NEW_PASSWORD)).status, 401);
  assert.equal((await changePassword(cookies.Changer, "wrong guess", NEW_PASSWORD)).status, 403);
  for (const password of ["short", "x".repeat(129), OLD_PASSWORD, undefined]) assert.equal((await changePassword(cookies.Changer, OLD_PASSWORD, password)).status, 400);
  assert.equal(await signedInAs(cookies.Changer), "Changer");
  assert.equal((await logIn("Changer", OLD_PASSWORD)).status, 200);
});

test("changing a password keeps this browser signed in and signs out the rest", async () => {
  for (const username of ["Changer", "Boss"]) {
    const other = (await logIn(username, OLD_PASSWORD)).cookie;
    const response = await changePassword(cookies[username], OLD_PASSWORD, NEW_PASSWORD);
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.json, { ok: true });
    assert.equal(await signedInAs(response.cookie), username);
    assert.equal(await signedInAs(other), null);
    assert.equal(await signedInAs(cookies[username]), null);
    assert.equal((await logIn(username, OLD_PASSWORD)).status, 401);
    assert.equal((await logIn(username, NEW_PASSWORD)).status, 200);
    cookies[username] = response.cookie;
  }
  assert.equal(await signedInAs(cookies.OtherBoss), "OtherBoss");
});

test("wrong current passwords are limited", async () => {
  await db.prepare("DELETE FROM auth_attempts").run();
  const statuses = [];
  for (let count = 0; count < 9; count++) statuses.push((await changePassword(cookies.Changer, "wrong guess", OLD_PASSWORD)).status);
  assert.deepEqual(statuses, [...Array(8).fill(403), 429]);
  assert.equal((await changePassword(cookies.Changer, NEW_PASSWORD, OLD_PASSWORD)).status, 429);
});
