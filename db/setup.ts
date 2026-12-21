import { env } from "cloudflare:workers";

let ready: Promise<void> | null = null;

export function ensureDatabase() {
  ready ??= initialize();
  return ready;
}

async function initialize() {
  await env.DB.batch([
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS players (
      email TEXT PRIMARY KEY NOT NULL,
      display_name TEXT NOT NULL,
      balance INTEGER DEFAULT 100 NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS game_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      player_email TEXT NOT NULL,
      choice TEXT NOT NULL,
      roll INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS bonus_claims (
      player_email TEXT PRIMARY KEY NOT NULL,
      created_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS promo_claims (
      player_email TEXT PRIMARY KEY NOT NULL,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS promo_code_claims (
      player_email TEXT NOT NULL,
      code TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (player_email, code)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS slot_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      player_email TEXT NOT NULL,
      bet INTEGER NOT NULL,
      payout INTEGER NOT NULL,
      grid TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS slot_bonus_rounds (
      player_email TEXT PRIMARY KEY NOT NULL,
      state TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS blackjack_sessions (
      player_email TEXT PRIMARY KEY NOT NULL,
      state TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS game_stats (
      player_email TEXT NOT NULL,
      game TEXT NOT NULL,
      plays INTEGER DEFAULT 0 NOT NULL,
      wins INTEGER DEFAULT 0 NOT NULL,
      streak INTEGER DEFAULT 0 NOT NULL,
      best_streak INTEGER DEFAULT 0 NOT NULL,
      biggest_win INTEGER DEFAULT 0 NOT NULL,
      PRIMARY KEY (player_email, game)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY NOT NULL,
      username TEXT NOT NULL,
      username_key TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      player_key TEXT UNIQUE NOT NULL,
      bio TEXT DEFAULT '' NOT NULL,
      avatar_id TEXT,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    )`),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS admins (account_id TEXT PRIMARY KEY NOT NULL, created_at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS bans (account_id TEXT PRIMARY KEY NOT NULL, created_at INTEGER NOT NULL)"),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS auth_attempts (
      attempt_key TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS images (
      id TEXT PRIMARY KEY NOT NULL,
      account_id TEXT NOT NULL,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      account_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      image_id TEXT,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
      post_id INTEGER NOT NULL,
      account_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      body TEXT NOT NULL,
      image_id TEXT,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS reactions (
      post_id INTEGER NOT NULL,
      account_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      PRIMARY KEY (post_id, account_id)
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS garden_players (
      player_email TEXT PRIMARY KEY NOT NULL,
      plots INTEGER DEFAULT 1 NOT NULL,
      rev TEXT DEFAULT '' NOT NULL
    )`),
    env.DB.prepare(`CREATE TABLE IF NOT EXISTS garden_plants (
      id TEXT PRIMARY KEY NOT NULL,
      player_email TEXT NOT NULL,
      species TEXT NOT NULL,
      plot INTEGER,
      waters INTEGER DEFAULT 0 NOT NULL,
      thirsty_at INTEGER DEFAULT 0 NOT NULL,
      grown_at INTEGER,
      stored INTEGER DEFAULT 0 NOT NULL,
      produced_at INTEGER DEFAULT 0 NOT NULL,
      rev TEXT NOT NULL,
      created_at INTEGER NOT NULL
    )`),
    env.DB.prepare("CREATE UNIQUE INDEX IF NOT EXISTS garden_plants_plot ON garden_plants (player_email, plot)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS auth_attempts_key ON auth_attempts (attempt_key, created_at)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS posts_account ON posts (account_id, created_at)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS comments_post ON comments (post_id)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS comments_account ON comments (account_id, created_at)"),
  ]);
}
