import { env } from "cloudflare:workers";
import { ensureDatabase } from "../../db/setup";
import { getAccount, type Account } from "../player";
import { contentProblem, IMAGE_BYTES, imageMime } from "./rules";

export class Problem extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** Runs a route with the database ready, turning Problems into JSON errors. */
export async function handle(work: () => Promise<Response>): Promise<Response> {
  try {
    await ensureDatabase();
    return await work();
  } catch (error) {
    if (error instanceof Problem) return Response.json({ error: error.message }, { status: error.status });
    console.error(error);
    return Response.json({ error: "Something popped. Try again." }, { status: 500 });
  }
}

export async function requireAccount(request: Request): Promise<Account> {
  const account = await getAccount(request);
  if (!account) throw new Problem("Sign in to do that.", 401);
  return account;
}

export async function requireAdmin(request: Request): Promise<Account> {
  const account = await requireAccount(request);
  if (!account.admin) throw new Problem("Admins only.", 403);
  return account;
}

/** Limits logins, sign-ups and password resets. Attempts are kept for an hour, so that's the longest window. */
export async function limitAttempts(key: string, max: number, minutes: number) {
  const now = Date.now();
  await env.DB.prepare("DELETE FROM auth_attempts WHERE created_at < ?").bind(now - 3_600_000).run();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS total FROM auth_attempts WHERE attempt_key = ? AND created_at > ?").bind(key, now - minutes * 60_000).first<{ total: number }>();
  if ((recent?.total ?? 0) >= max) throw new Problem("Too many tries. Take a breather and come back soon.", 429);
}
export const noteAttempt = (key: string) => env.DB.prepare("INSERT INTO auth_attempts (attempt_key, created_at) VALUES (?, ?)").bind(key, Date.now()).run();

export async function readForm(request: Request): Promise<FormData> {
  if (Number(request.headers.get("content-length") ?? 0) > IMAGE_BYTES + 100_000) throw new Problem("That picture is too big.", 413);
  try { return await request.formData(); } catch { throw new Problem("That didn’t come through properly."); }
}

export const readText = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim() : "";
};

export async function readImage(form: FormData) {
  const file = form.get("image");
  if (!file || typeof file === "string" || !file.size) return null;
  if (file.size > IMAGE_BYTES) throw new Problem("That picture is too big.", 413);
  const data = await file.arrayBuffer();
  const mime = imageMime(new Uint8Array(data));
  if (!mime) throw new Problem("Pictures need to be PNG, JPEG or WebP.");
  return { id: crypto.randomUUID(), data, mime };
}

export const saveImage = (image: { id: string; data: ArrayBuffer; mime: string }, accountId: string) =>
  env.DB.prepare("INSERT INTO images (id, account_id, mime, data, created_at) VALUES (?, ?, ?, ?, ?)").bind(image.id, accountId, image.mime, image.data, Date.now());

/** Reads and checks the text/drawing/photo fields shared by posts and comments. */
export async function readContent(form: FormData, limit: number) {
  const kind = readText(form, "kind");
  const body = readText(form, "body");
  const image = await readImage(form);
  const problem = contentProblem(kind, body, Boolean(image), limit);
  if (problem) throw new Problem(problem);
  return { kind, body, image };
}

export async function limitRate(table: "posts" | "comments", accountId: string, max: number) {
  const recent = await env.DB.prepare(`SELECT COUNT(*) AS total FROM ${table} WHERE account_id = ? AND created_at > ?`).bind(accountId, Date.now() - 300_000).first<{ total: number }>();
  if ((recent?.total ?? 0) >= max) throw new Problem("Easy there! Give it a few minutes.", 429);
}

export function readId(value: unknown): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw new Problem("Couldn’t find that.", 404);
  return id;
}
