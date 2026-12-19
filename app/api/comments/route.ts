import { env } from "cloudflare:workers";
import { getAccount, type Account } from "../../player";
import { COMMENT_LIMIT } from "../../social/rules";
import { handle, limitRate, Problem, readContent, readForm, readId, readText, requireAccount, saveImage } from "../../social/server";

type Row = { id: number; kind: string; body: string; image: string | null; createdAt: number; username: string; avatar: string | null; own: number };

async function loadComments(viewer: Account | null, filter: string, value: number) {
  const rows = await env.DB.prepare(`SELECT c.id, c.kind, c.body, c.image_id AS image, c.created_at AS createdAt, a.username, a.avatar_id AS avatar, c.account_id = ?1 AS own
    FROM comments c JOIN accounts a ON a.id = c.account_id WHERE c.account_id NOT IN (SELECT account_id FROM bans) AND ${filter} ORDER BY c.id DESC LIMIT 200`).bind(viewer?.id ?? "", value).all<Row>();
  return rows.results.reverse().map(({ username, avatar, own, ...comment }) => ({ ...comment, canDelete: Boolean(own) || Boolean(viewer?.admin), author: { username, avatar } }));
}

export async function GET(request: Request) {
  return handle(async () => {
    const account = await getAccount(request);
    return Response.json({ comments: await loadComments(account, "c.post_id = ?2", readId(new URL(request.url).searchParams.get("post"))) });
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    await limitRate("comments", account.id, 30);
    const form = await readForm(request);
    const postId = readId(readText(form, "postId"));
    const { kind, body, image } = await readContent(form, COMMENT_LIMIT);
    if (!await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(postId).first()) throw new Problem("That post is gone.", 404);
    const results = await env.DB.batch([
      ...(image ? [saveImage(image, account.id)] : []),
      env.DB.prepare("INSERT INTO comments (post_id, account_id, kind, body, image_id, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(postId, account.id, kind, body, image?.id ?? null, Date.now()),
    ]);
    const [comment] = await loadComments(account, "c.id = ?2", Number(results[results.length - 1].meta.last_row_id));
    return Response.json({ comment });
  });
}

export async function DELETE(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    const id = readId(new URL(request.url).searchParams.get("id"));
    const comment = await env.DB.prepare("SELECT image_id FROM comments WHERE id = ? AND (account_id = ? OR ?)").bind(id, account.id, account.admin ? 1 : 0).first<{ image_id: string | null }>();
    if (!comment) throw new Problem("Couldn’t find that comment of yours.", 404);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM images WHERE id = ?").bind(comment.image_id),
      env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(id),
    ]);
    return Response.json({ ok: true });
  });
}
