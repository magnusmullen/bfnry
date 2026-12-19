import { env } from "cloudflare:workers";
import { getChatGPTUser } from "./chatgpt-auth";
import { randomHex, sha256 } from "./social/password";

const PLAYER_COOKIE = "bfnry_player";
const SESSION_COOKIE = "bfnry_session";
const SESSION_SECONDS = 60 * 60 * 24 * 90;

export type PlayerIdentity = {
  email: string;
  displayName: string;
  demo: boolean;
  cookie?: string;
};

export type Account = { id: string; username: string; bio: string; avatar: string | null; playerKey: string; admin: boolean };

/** The signed-in account, or null for guests. Call ensureDatabase() first. */
export async function getAccount(request: Request): Promise<Account | null> {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (!token) return null;
  const account = await env.DB.prepare(`SELECT a.id, a.username, a.bio, a.avatar_id AS avatar, a.player_key AS playerKey, EXISTS (SELECT 1 FROM admins WHERE account_id = a.id) AS admin
    FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ? AND a.id NOT IN (SELECT account_id FROM bans)`)
    .bind(await sha256(token), Date.now()).first<Account>();
  return account && { ...account, admin: Boolean(account.admin) };
}

export async function startSession(accountId: string, request: Request): Promise<string> {
  const token = randomHex(32);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)").bind(await sha256(token), accountId, now + SESSION_SECONDS * 1000),
  ]);
  return serializeCookie(SESSION_COOKIE, token, SESSION_SECONDS, request);
}

export async function endSession(request: Request): Promise<string> {
  const token = readCookie(request.headers.get("cookie"), SESSION_COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return serializeCookie(SESSION_COOKIE, "", 0, request);
}

export async function getPlayerIdentity(request: Request): Promise<PlayerIdentity> {
  const account = await getAccount(request);
  if (account) return { email: account.playerKey, displayName: account.username, demo: false };

  const user = await getChatGPTUser();
  if (user) {
    return { email: user.email, displayName: user.displayName, demo: false };
  }

  const existingId = readCookie(request.headers.get("cookie"), PLAYER_COOKIE);
  const id = existingId && /^[a-f0-9-]{36}$/i.test(existingId)
    ? existingId
    : crypto.randomUUID();

  return {
    email: `guest-${id}@bfnry.local`,
    displayName: `Player ${id.slice(0, 6).toUpperCase()}`,
    demo: true,
    cookie: existingId === id ? undefined : serializeCookie(PLAYER_COOKIE, id, 31536000, request),
  };
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;

  for (const item of header.split(";")) {
    const [key, ...value] = item.trim().split("=");
    if (key === name) return decodeURIComponent(value.join("="));
  }

  return null;
}

function serializeCookie(name: string, value: string, maxAge: number, request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}
