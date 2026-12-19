import { env } from "cloudflare:workers";
import { handle, Problem } from "../../../social/server";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await context.params;
    const image = await env.DB.prepare("SELECT mime, data FROM images WHERE id = ? AND account_id NOT IN (SELECT account_id FROM bans)").bind(id).first<{ mime: string; data: ArrayBuffer | number[] }>();
    if (!image) throw new Problem("That picture is gone.", 404);
    return new Response(new Uint8Array(image.data), {
      headers: {
        "Content-Type": image.mime,
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  });
}
