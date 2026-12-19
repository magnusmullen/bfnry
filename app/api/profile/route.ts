import { env } from "cloudflare:workers";
import { getAccount } from "../../player";
import { BIO_LIMIT } from "../../social/rules";
import { handle, Problem, readForm, readImage, readText, requireAccount, saveImage } from "../../social/server";

export async function GET(request: Request) {
  return handle(async () => {
    const username = new URL(request.url).searchParams.get("u")?.toLowerCase() ?? "";
    const account = await env.DB.prepare(`SELECT a.id, a.username, a.bio, a.avatar_id AS avatar, a.created_at AS joined, a.player_key, COALESCE(p.balance, 0) AS balance,
      (SELECT COUNT(*) FROM posts WHERE account_id = a.id) AS posts, EXISTS (SELECT 1 FROM admins WHERE account_id = a.id) AS admin
      FROM accounts a LEFT JOIN players p ON p.email = a.player_key WHERE a.username_key = ? AND a.id NOT IN (SELECT account_id FROM bans)`).bind(username)
      .first<{ id: string; username: string; bio: string; avatar: string | null; joined: number; player_key: string; balance: number; posts: number; admin: number }>();
    if (!account) throw new Problem("Couldn’t find that buffoon.", 404);
    const stats = await env.DB.prepare("SELECT game, plays, wins, streak, best_streak AS bestStreak, biggest_win AS biggestWin FROM game_stats WHERE player_email = ?").bind(account.player_key).all();
    const viewer = await getAccount(request);
    const { username: name, bio, avatar, joined, balance, posts } = account;
    return Response.json({ username: name, bio, avatar, joined, balance, posts, stats: stats.results, canBan: Boolean(viewer?.admin) && !account.admin });
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    const form = await readForm(request);
    const bio = readText(form, "bio");
    if (bio.length > BIO_LIMIT) throw new Problem(`Keep your bio under ${BIO_LIMIT} characters.`);
    const image = await readImage(form);
    await env.DB.batch([
      ...(image ? [saveImage(image, account.id)] : []),
      env.DB.prepare("UPDATE accounts SET bio = ?, avatar_id = COALESCE(?, avatar_id) WHERE id = ?").bind(bio, image?.id ?? null, account.id),
      ...(image && account.avatar ? [env.DB.prepare("DELETE FROM images WHERE id = ?").bind(account.avatar)] : []),
    ]);
    return Response.json({ username: account.username, bio, avatar: image?.id ?? account.avatar });
  });
}
