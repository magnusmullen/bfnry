import { env } from "cloudflare:workers";
import { REACTIONS, type Reaction } from "../../social/rules";
import { handle, Problem, readId, requireAccount } from "../../social/server";

/** One reaction per person per post: picking another swaps it, and null takes it back. */
export async function POST(request: Request) {
  return handle(async () => {
    const account = await requireAccount(request);
    const body = await request.json().catch(() => ({})) as { postId?: unknown; kind?: unknown };
    const postId = readId(body.postId);
    if (body.kind !== null && !REACTIONS.includes(body.kind as Reaction)) throw new Problem("That’s not a reaction.");
    if (!await env.DB.prepare("SELECT id FROM posts WHERE id = ?").bind(postId).first()) throw new Problem("That post is gone.", 404);
    if (body.kind === null) await env.DB.prepare("DELETE FROM reactions WHERE post_id = ? AND account_id = ?").bind(postId, account.id).run();
    else await env.DB.prepare("INSERT OR REPLACE INTO reactions (post_id, account_id, kind) VALUES (?, ?, ?)").bind(postId, account.id, body.kind as string).run();
    const rows = await env.DB.prepare("SELECT kind, COUNT(*) AS total FROM reactions WHERE post_id = ? AND account_id NOT IN (SELECT account_id FROM bans) GROUP BY kind").bind(postId).all<{ kind: Reaction; total: number }>();
    const reactions = { cheeky: 0, sneaky: 0, freaky: 0, creepy: 0 };
    for (const row of rows.results) reactions[row.kind] = row.total;
    return Response.json({ reactions, mine: body.kind });
  });
}
