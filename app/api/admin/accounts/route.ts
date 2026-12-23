import { env } from "cloudflare:workers";
import { hashPassword, temporaryPassword } from "../../../social/password";
import { ACCOUNTS_PER_PAGE } from "../../../social/rules";
import { handle, limitAttempts, noteAttempt, Problem, requireAdmin } from "../../../social/server";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/** Lists accounts, newest first. Name the columns: hashes and player keys must never reach the browser. */
export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin(request);
    const params = new URL(request.url).searchParams;
    const search = (params.get("q") ?? "").trim().toLowerCase().slice(0, 20);
    const total = (await env.DB.prepare("SELECT COUNT(*) AS total FROM accounts WHERE instr(username_key, ?) > 0").bind(search).first<{ total: number }>())?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / ACCOUNTS_PER_PAGE));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(params.get("page"))) || 1));
    const rows = await env.DB.prepare(`SELECT a.username, a.avatar_id AS avatar, a.created_at AS joined, COALESCE(p.balance, 0) AS balance,
      EXISTS (SELECT 1 FROM bans WHERE account_id = a.id) AS banned, EXISTS (SELECT 1 FROM admins WHERE account_id = a.id) AS admin
      FROM accounts a LEFT JOIN players p ON p.email = a.player_key WHERE instr(a.username_key, ?) > 0
      ORDER BY a.created_at DESC, a.id LIMIT ? OFFSET ?`).bind(search, ACCOUNTS_PER_PAGE, (page - 1) * ACCOUNTS_PER_PAGE)
      .all<{ username: string; avatar: string | null; joined: number; balance: number; banned: number; admin: number }>();
    // A banned account's picture isn't served, so don't point at it.
    const accounts = rows.results.map((row) => ({ ...row, avatar: row.banned ? null : row.avatar, banned: Boolean(row.banned), admin: Boolean(row.admin) }));
    return Response.json({ accounts, total, page, pages }, NO_STORE);
  });
}

/**
 * Swaps an account's password for a random one and signs it out everywhere.
 * The new password is in this one response and nowhere else: only its hash is saved, so don't log it.
 */
export async function POST(request: Request) {
  return handle(async () => {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => null) as { action?: unknown; username?: unknown } | null;
    if (body?.action !== "reset-password") throw new Problem("Unknown action.");
    const username = String(body.username ?? "").toLowerCase();
    const target = await env.DB.prepare("SELECT id, username, EXISTS (SELECT 1 FROM admins WHERE account_id = accounts.id) AS admin FROM accounts WHERE username_key = ?").bind(username).first<{ id: string; username: string; admin: number }>();
    if (!target) throw new Problem("Couldn’t find that buffoon.", 404);
    // Covers the admin's own account too, so a borrowed admin session can't take over or lock out any admin.
    if (target.admin) throw new Problem("Admins’ passwords can’t be reset here.", 403);
    await limitAttempts(`reset:${admin.id}`, 10, 60);
    await noteAttempt(`reset:${admin.id}`);

    const password = temporaryPassword();
    await env.DB.batch([
      env.DB.prepare("UPDATE accounts SET password_hash = ? WHERE id = ?").bind(await hashPassword(password), target.id),
      env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(target.id),
      // Someone who just guessed too often would otherwise still be locked out with the new password.
      env.DB.prepare("DELETE FROM auth_attempts WHERE attempt_key LIKE 'login:%' AND substr(attempt_key, ?) = ?").bind(-(username.length + 1), `:${username}`),
    ]);
    return Response.json({ username: target.username, password }, NO_STORE);
  });
}
