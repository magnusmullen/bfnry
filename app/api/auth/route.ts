import { env } from "cloudflare:workers";
import { endSession, getAccount, getPlayerIdentity, startSession } from "../../player";
import { checkPassword, DUMMY_HASH, hashPassword, sha256 } from "../../social/password";
import { passwordProblem, usernameProblem } from "../../social/rules";
import { handle, limitAttempts, noteAttempt, Problem, requireAccount } from "../../social/server";

// Everything a guest has earned moves to their new account.
const PLAYER_TABLES = ["game_results", "bonus_claims", "promo_claims", "promo_code_claims", "slot_results", "slot_bonus_rounds", "blackjack_sessions", "game_stats", "garden_players", "garden_plants"];

export async function POST(request: Request) {
  return handle(async () => {
    const body = await request.json().catch(() => ({})) as { action?: string; username?: unknown; password?: unknown; newPassword?: unknown };
    const signedIn = (cookie: string) => Response.json({ ok: true }, { headers: { "Set-Cookie": cookie } });
    if (body.action === "logout") return signedIn(await endSession(request));

    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const visitor = await sha256(request.headers.get("cf-connecting-ip") ?? "local");

    if (body.action === "login") {
      if (!username || !password || password.length > 128) throw new Problem("Enter your username and password.");
      const keys = [`login:${visitor}:${username.toLowerCase().slice(0, 20)}`, `login:${visitor}`];
      await limitAttempts(keys[0], 8, 15);
      await limitAttempts(keys[1], 40, 15);
      const account = await env.DB.prepare("SELECT id, password_hash, id IN (SELECT account_id FROM bans) AS banned FROM accounts WHERE username_key = ?").bind(username.toLowerCase()).first<{ id: string; password_hash: string; banned: number }>();
      const correct = await checkPassword(password, account?.password_hash ?? DUMMY_HASH);
      if (!account || !correct) {
        await Promise.all(keys.map(noteAttempt));
        throw new Problem("That username and password don’t match.", 401);
      }
      if (account.banned) throw new Problem("This account is banned.", 403);
      return signedIn(await startSession(account.id, request));
    }

    if (body.action === "signup") {
      const problem = usernameProblem(username) ?? passwordProblem(password);
      if (problem) throw new Problem(problem);
      if (await getAccount(request)) throw new Problem("You’re already signed in.", 409);
      await limitAttempts(`signup:${visitor}`, 10, 60);
      const guest = await getPlayerIdentity(request);
      const id = crypto.randomUUID();
      const playerKey = `user-${id}@bfnry.local`;
      const now = new Date().toISOString();
      const passwordHash = await hashPassword(password);
      try {
        // One transaction: a taken username leaves the guest's Suds untouched.
        await env.DB.batch([
          env.DB.prepare("INSERT INTO accounts (id, username, username_key, password_hash, player_key, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, username, username.toLowerCase(), passwordHash, playerKey, Date.now()),
          env.DB.prepare("INSERT OR IGNORE INTO players (email, display_name, balance, created_at, updated_at) VALUES (?, ?, 100, ?, ?)").bind(guest.email, username, now, now),
          env.DB.prepare("UPDATE players SET email = ?, display_name = ?, updated_at = ? WHERE email = ?").bind(playerKey, username, now, guest.email),
          ...PLAYER_TABLES.map((table) => env.DB.prepare(`UPDATE ${table} SET player_email = ? WHERE player_email = ?`).bind(playerKey, guest.email)),
        ]);
      } catch (error) {
        if (String(error).includes("accounts.username_key")) throw new Problem("Someone already has that username.", 409);
        throw error;
      }
      await noteAttempt(`signup:${visitor}`);
      return signedIn(await startSession(id, request));
    }

    if (body.action === "change-password") {
      const { id } = await requireAccount(request);
      const next = typeof body.newPassword === "string" ? body.newPassword : "";
      if (!password || password.length > 128) throw new Problem("Enter your current password.");
      const problem = passwordProblem(next);
      if (problem) throw new Problem(problem);
      await limitAttempts(`password:${id}`, 8, 15);
      const stored = (await env.DB.prepare("SELECT password_hash FROM accounts WHERE id = ?").bind(id).first<{ password_hash: string }>())?.password_hash ?? DUMMY_HASH;
      if (!await checkPassword(password, stored)) {
        await noteAttempt(`password:${id}`);
        throw new Problem("That’s not your current password.", 403);
      }
      if (next === password) throw new Problem("That’s already your password. Pick a new one.");
      // Matching the old hash means this can't undo an admin's reset that lands at the same moment.
      const [saved] = await env.DB.batch([
        env.DB.prepare("UPDATE accounts SET password_hash = ? WHERE id = ? AND password_hash = ?").bind(await hashPassword(next), id, stored),
        env.DB.prepare("DELETE FROM sessions WHERE account_id = ?").bind(id),
      ]);
      if (!saved.meta.changes) throw new Problem("Your password was just changed somewhere else. Log in again.", 409);
      return signedIn(await startSession(id, request)); // Every old session is gone, so this browser gets a fresh one.
    }

    throw new Problem("Unknown action.");
  });
}
