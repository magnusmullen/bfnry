// 100,000 is the most PBKDF2 rounds the Workers runtime allows.
const ROUNDS = 100_000;
const toHex = (bytes: Uint8Array) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, rounds: number) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds }, key, 256));
}

export const randomHex = (size: number) => toHex(crypto.getRandomValues(new Uint8Array(size)));
export const sha256 = async (text: string) => toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));

// 32 letters and digits, so each random byte picks one evenly. No l, o, 0 or 1, which are easy to misread.
const READABLE = "abcdefghijkmnpqrstuvwxyz23456789";
/** 16 random characters (80 bits), such as "k7fm-2xqa-9hdp-wt4e". */
export const temporaryPassword = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => READABLE[byte % 32]).join("").replace(/.{4}(?=.)/g, "$&-");

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${ROUNDS}:${toHex(salt)}:${toHex(await derive(password, salt, ROUNDS))}`;
}

export async function checkPassword(password: string, stored: string) {
  const [rounds, salt, expected] = stored.split(":");
  const actual = await derive(password, fromHex(salt), Number(rounds));
  const wanted = fromHex(expected);
  let difference = actual.length ^ wanted.length;
  for (let index = 0; index < actual.length; index++) difference |= actual[index] ^ wanted[index];
  return difference === 0;
}

// Checked when a username doesn't exist, so both kinds of failed login take equally long.
export const DUMMY_HASH = `${ROUNDS}:${"00".repeat(16)}:${"00".repeat(32)}`;
