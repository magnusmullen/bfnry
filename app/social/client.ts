import { IMAGE_BYTES, type Kind, type Reaction } from "./rules";

export type Person = { username: string; avatar: string | null };
export type Me = Person & { bio: string; admin: boolean };
export type Entry = { id: number; kind: Kind; body: string; image: string | null; createdAt: number; canDelete: boolean; author: Person };
export type Post = Entry & { comments: number; reactions: Record<Reaction, number>; mine: Reaction | null };
export type GameStats = { game: string; plays: number; wins: number; streak: number; bestStreak: number; biggestWin: number };
export type PublicProfile = Person & { bio: string; canBan: boolean; joined: number; balance: number; posts: number; stats: GameStats[] };
export type AdminAccount = Person & { joined: number; balance: number; banned: boolean; admin: boolean };

export const GAME_NAMES: Record<string, string> = { slots: "Suds & Symbols", blackjack: "Blackjack", odd: "Odd or Even", garden: "Bubble Garden" };
export const imageUrl = (id: string) => `/api/images/${id}`;
export const errorText = (error: unknown) => error instanceof Error ? error.message : "Something popped. Try again.";

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Something popped. Try again.");
  return body;
}

export const postJson = <T,>(url: string, data: unknown) =>
  api<T>(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });

const profiles = new Map<string, { at: number; profile: Promise<PublicProfile> }>();
/** Profiles are reused for 30 seconds so sweeping the mouse over a feed doesn't refetch them. */
export function getProfile(username: string): Promise<PublicProfile> {
  const saved = profiles.get(username);
  if (saved && Date.now() - saved.at < 30_000) return saved.profile;
  const profile = api<PublicProfile>(`/api/profile?u=${encodeURIComponent(username)}`);
  profiles.set(username, { at: Date.now(), profile });
  profile.catch(() => profiles.delete(username));
  return profile;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

export async function canvasToFile(canvas: HTMLCanvasElement, preferPng: boolean): Promise<File> {
  const attempts: [string, number?][] = [...(preferPng ? [["image/png"] as [string]] : []), ["image/jpeg", .86], ["image/jpeg", .7], ["image/jpeg", .5]];
  for (const [type, quality] of attempts) {
    const blob = await toBlob(canvas, type, quality);
    if (blob && blob.size <= IMAGE_BYTES) return new File([blob], "picture", { type });
  }
  throw new Error("That picture is too big.");
}

/** Shrinks a photo. Redrawing it also strips hidden details such as GPS location. */
export async function shrinkPhoto(file: File, max: number, square = false): Promise<File> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("That file isn’t a picture I can open."); });
  const side = Math.min(bitmap.width, bitmap.height);
  const [sourceWidth, sourceHeight] = square ? [side, side] : [bitmap.width, bitmap.height];
  const scale = Math.min(1, max / Math.max(sourceWidth, sourceHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(sourceWidth * scale));
  canvas.height = Math.max(1, Math.round(sourceHeight * scale));
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, (bitmap.width - sourceWidth) / 2, (bitmap.height - sourceHeight) / 2, sourceWidth, sourceHeight, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvasToFile(canvas, false);
}

export function timeAgo(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 10_080) return `${Math.floor(minutes / 1440)}d ago`;
  return new Date(time).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
