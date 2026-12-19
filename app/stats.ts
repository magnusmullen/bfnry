import { env } from "cloudflare:workers";

export type Game = "slots" | "blackjack" | "odd";

/** Records a finished round. Breaking even leaves the win streak alone; a loss ends it. */
export function recordRound(playerKey: string, game: Game, net: number) {
  const won = net > 0 ? 1 : 0;
  return env.DB.prepare(`INSERT INTO game_stats (player_email, game, plays, wins, streak, best_streak, biggest_win) VALUES (?1, ?2, 1, ?3, ?3, ?3, MAX(?4, 0))
    ON CONFLICT (player_email, game) DO UPDATE SET
      plays = plays + 1,
      wins = wins + ?3,
      best_streak = MAX(best_streak, streak + ?3),
      streak = CASE WHEN ?4 < 0 THEN 0 ELSE streak + ?3 END,
      biggest_win = MAX(biggest_win, ?4)`).bind(playerKey, game, won, net);
}
