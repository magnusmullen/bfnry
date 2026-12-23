// Limits and checks shared by the browser and the server.
export const REACTIONS = ["cheeky", "sneaky", "freaky", "creepy"] as const;
export type Reaction = (typeof REACTIONS)[number];
export const KINDS = ["text", "drawing", "photo"] as const;
export type Kind = (typeof KINDS)[number];

export const POST_LIMIT = 500;
export const COMMENT_LIMIT = 300;
export const BIO_LIMIT = 160;
export const PASSWORD_MIN = 8;
export const ACCOUNTS_PER_PAGE = 20;
export const IMAGE_BYTES = 900_000; // D1 rows top out at 2 MB.

const RESERVED = new Set(["admin", "administrator", "bfnry", "moderator", "mod", "system"]);

export function usernameProblem(username: string): string | null {
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) return "Usernames are 3–20 letters, numbers or underscores.";
  if (RESERVED.has(username.toLowerCase())) return "That username is reserved.";
  return null;
}

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Passwords need at least ${PASSWORD_MIN} characters.`;
  if (password.length > 128) return "That password is too long.";
  return null;
}

/** Trust the bytes, not the type the browser claims. */
export function imageMime(bytes: Uint8Array): string | null {
  const starts = (signature: number[], offset = 0) => signature.every((byte, index) => bytes[offset + index] === byte);
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (starts([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

export function contentProblem(kind: string, body: string, hasImage: boolean, limit: number): string | null {
  if (!KINDS.includes(kind as Kind)) return "Pick text, a drawing or a photo.";
  if (body.length > limit) return `Keep it under ${limit} characters.`;
  if (kind === "text" && hasImage) return "Text posts can’t include a picture.";
  if (kind === "text" && !body) return "Write something first.";
  if (kind !== "text" && !hasImage) return kind === "drawing" ? "Draw something first." : "Choose a photo first.";
  return null;
}
