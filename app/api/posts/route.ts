import { env } from "cloudflare:workers";
import { getAccount, type Account } from "../../player";
import { POST_LIMIT } from "../../social/rules";
import { handle, limitRate, Problem, readContent, readForm, readId, requireAccount, saveImage } from "../../social/server";

const PAGE = 15;
type Row = { id: number; kind: string; body: string; image: string | null; createdAt: number; username: string; avatar: string | null; own: number; comments: number; cheeky: number; sneaky: number; freaky: number; creepy: number; mine: string | null };

async function loadPosts(viewer: Account | null, filter: string, value: number, limit: number) {
  const rows = await env.DB.prepare(`SELECT p.id, p.kind, p.body, p.image_id AS image, p.created_at AS createdAt, a.username, a.avatar_id AS avatar, p.account_id = ?1 AS own,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id AND account_id NOT IN (SELECT account_id FROM bans)) AS comments,
      (SELECT COUNT(*) FROM reactions WHERE post_id = p.id AND kind = 'cheeky' AND account_id NOT IN (SELECT account_id FROM bans)) AS cheeky,
      (SELECT COUNT(*) FROM reactions WHERE post_id = p.id AND kind = 'sneaky' AND account_id NOT IN (SELECT account_id FROM bans)) AS sneaky,
      (SELECT COUNT(*) FROM reactions WHERE post_id = p.id AND kind = 'freaky' AND account_id NOT IN (SELECT account_id FROM bans)) AS freaky,
      (SELECT COUNT(*) FROM reactions WHERE post_id = p.id AND kind = 'creepy' AND account_id NOT IN (SELECT account_id FROM bans)) AS creepy,
      (SELECT kind FROM reactions WHERE post_id = p.id AND account_id = ?1) AS mine
    FROM posts p JOIN accounts a ON a.id = p.account_id WHERE p.account_id NOT IN (SELECT account_id FROM bans) AND ${filter} ORDER BY p.id DESC LIMIT ?3`).bind(viewer?.id ?? "", value, limit).all<Row>();
  return rows.results.map(({ username, avatar, cheeky, sneaky, freaky, creepy, own, ...post }) => ({ ...post, canDelete: Boolean(own) || Boolean(viewer?.admin), author: { username, avatar }, reactions: { cheeky, sneaky, freaky, creepy } }));
}

export async function GET(request: Request) {
  return handle(async () => {
    const account = await getAccount(request);
    const before = Number(new URL(request.url).searchParams.get("before")) || Number.MAX_SAFE_INTEGER;
    const posts = await loadPosts(account, "p.id < ?2", before, PAGE + 1);
    return Response.json({ posts: posts.slice(0, PAGE), more: posts.length > PAGE });
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    await limitRate("posts", account.id, 10);
    const { kind, body, image } = await readContent(await readForm(request), POST_LIMIT);
    const results = await env.DB.batch([
      ...(image ? [saveImage(image, account.id)] : []),
      env.DB.prepare("INSERT INTO posts (account_id, kind, body, image_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(account.id, kind, body, image?.id ?? null, Date.now()),
    ]);
    const [post] = await loadPosts(account, "p.id = ?2", Number(results[results.length - 1].meta.last_row_id), 1);
    return Response.json({ post });
  });
}

export async function DELETE(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    const id = readId(new URL(request.url).searchParams.get("id"));
    const post = await env.DB.prepare("SELECT image_id FROM posts WHERE id = ? AND (account_id = ? OR ?)").bind(id, account.id, account.admin ? 1 : 0).first();
    if (!post) throw new Problem("Couldn’t find that post of yours.", 404);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM images WHERE id IN (SELECT image_id FROM comments WHERE post_id = ?1 UNION SELECT image_id FROM posts WHERE id = ?1)").bind(id),
      env.DB.prepare("DELETE FROM reactions WHERE post_id = ?").bind(id),
      env.DB.prepare("DELETE FROM comments WHERE post_id = ?").bind(id),
      env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id),
    ]);
    return Response.json({ ok: true });
  });
}
