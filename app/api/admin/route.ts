import { env } from "cloudflare:workers";
import { handle, Problem, requireAccount } from "../../social/server";

async function requireAdmin(request: Request) {
  const account = await requireAccount(request);
  if (!account.admin) throw new Problem("Admins only.", 403);
}

export async function GET(request: Request) {
  return handle(async () => {
    await requireAdmin(request);
    const rows = await env.DB.prepare("SELECT a.username, a.avatar_id AS avatar, b.created_at AS bannedAt FROM bans b JOIN accounts a ON a.id = b.account_id ORDER BY b.created_at DESC").all();
    return Response.json({ banned: rows.results });
  });
}

/** Bans hide everything the account posted; lifting one brings it all back. */
export async function POST(request: Request) {
  return handle(async () => {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({})) as { action?: string; username?: unknown };
    if (body.action !== "ban" && body.action !== "unban") throw new Problem("Unknown action.");
    const target = await env.DB.prepare("SELECT id, EXISTS (SELECT 1 FROM admins WHERE account_id = accounts.id) AS admin FROM accounts WHERE username_key = ?").bind(String(body.username ?? "").toLowerCase()).first<{ id: string; admin: number }>();
    if (!target) throw new Problem("Couldn’t find that buffoon.", 404);
    if (body.action === "unban") await env.DB.prepare("DELETE FROM bans WHERE account_id = ?").bind(target.id).run();
    else {
      if (target.admin) throw new Problem("Admins can’t be banned.", 403);
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO bans (account_id, created_at) VALUES (?, ?)").bind(target.id, Date.now()),
        env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(target.id),
      ]);
    }
    return Response.json({ ok: true });
  });
}
