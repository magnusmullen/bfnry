"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Jukebox } from "./Jukebox";
import { BlackjackTable } from "./blackjack/BlackjackTable";
import { Garden, GARDEN_RULES } from "./garden/Garden";
import { AccountControl } from "./social/AccountControl";
import type { Me } from "./social/client";
import { SlotMachine } from "./slots/SlotMachine";
import { PAYLINES } from "./slots/engine";

type Profile = { displayName: string; balance: number; demo: boolean; bonusClaimed?: boolean; promoClaimed?: boolean };
type GameResult = Profile & { roll: number; won: boolean; delta: number };
async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Request failed");
  return body;
}

export function Arcade() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [account, setAccount] = useState<Me | null>(null);
  const [sessionStartBalance, setSessionStartBalance] = useState<number | null>(null);
  const [sessionStartedAt, setSessionStartedAt] = useState<number | null>(null);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [testFundsOpen, setTestFundsOpen] = useState(false);
  const [testFundsAmount, setTestFundsAmount] = useState("100");
  const [testFundsMessage, setTestFundsMessage] = useState("");
  const [game, setGame] = useState<"slots" | "odd" | "blackjack" | "garden">("slots");
  const [choice, setChoice] = useState<"odd" | "even">("odd");
  const [result, setResult] = useState<GameResult | null>(null);
  const [accountError, setAccountError] = useState("");
  const [gameError, setGameError] = useState("");
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [bonusState, setBonusState] = useState<"idle" | "claiming" | "claimed">("idle");
  const [bonusMessage, setBonusMessage] = useState("");
  const [code, setCode] = useState("");
  const [redeemState, setRedeemState] = useState<"idle" | "redeeming" | "redeemed">("idle");
  const [redeemMessage, setRedeemMessage] = useState("");

  const loadAccount = useCallback(async () => {
    setLoading(true); setAccountError("");
    try {
      const next = await readJson<Profile & { account: Me | null }>(await fetch("/api/account", { cache: "no-store" })); setProfile(next); setAccount(next.account); setSessionStartBalance((current) => current ?? next.balance); setSessionStartedAt((current) => current ?? Date.now());
      if (next.bonusClaimed) { setBonusState("claimed"); setBonusMessage("Collected"); }
    } catch (error) { setAccountError(error instanceof Error ? error.message : "Could not load player"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { void loadAccount(); }, [loadAccount]);
  useEffect(() => { if (!sessionStartedAt) return; const timer = window.setInterval(() => setSessionSeconds(Math.floor((Date.now() - sessionStartedAt) / 1000)), 1000); return () => window.clearInterval(timer); }, [sessionStartedAt]);

  async function playOddEven() {
    setPlaying(true); setGameError("");
    try { const next = await readJson<GameResult>(await fetch("/api/game", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ choice }) })); setResult(next); setProfile(next); }
    catch (error) { setGameError(error instanceof Error ? error.message : "Could not play game"); }
    finally { setPlaying(false); }
  }
  async function claimBonus() {
    if (bonusState !== "idle") return; setBonusState("claiming"); setBonusMessage("");
    try { const next = await readJson<Profile & { awarded: boolean }>(await fetch("/api/bonus", { method: "POST" })); setProfile(next); setBonusState("claimed"); setBonusMessage(next.awarded ? "+30 Suds" : "Already collected"); }
    catch { setBonusState("idle"); setBonusMessage("Bubble slipped away"); }
  }
  async function redeemCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!code.trim() || redeemState !== "idle") return; setRedeemState("redeeming"); setRedeemMessage("");
    try { const next = await readJson<Profile & { awarded: boolean; reward: number; admin?: boolean }>(await fetch("/api/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) })); if (next.admin) { setCode(""); setRedeemMessage("You’re an admin now"); await loadAccount(); return; } setProfile(next); setCode(""); setRedeemMessage(next.awarded ? `+${next.reward} Suds added` : "Code already redeemed"); }
    catch (error) { setRedeemMessage(error instanceof Error ? error.message : "That code didn’t work"); }
    finally { setRedeemState("idle"); }
  }
  async function addTestFunds(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setTestFundsMessage("");
    try { const next = await readJson<Profile & { added: number }>(await fetch("/api/test-funds", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: Number(testFundsAmount) }) })); setProfile(next); setTestFundsMessage(`+${next.added} Suds added`); }
    catch (error) { setTestFundsMessage(error instanceof Error ? error.message : "Could not add test funds"); }
  }
  const canPlay = !!profile && profile.balance >= 10;

  return <main className="site-shell">
    <div className="ambient" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    <Jukebox />
    <button className={`bonus-bubble ${bonusState}`} type="button" onClick={() => void claimBonus()} disabled={bonusState !== "idle"} aria-label="Collect 30 bonus Suds"><span>{bonusState === "claiming" ? "…" : bonusState === "claimed" ? "✓" : "+30"}</span><small>{bonusMessage || "Suds"}</small></button>
    <header className="nav-shell"><a className="brand" href="#top" aria-label="BFNRY home"><span className="brand-mark"><b /></span><span><strong>BFNRY</strong><small>Whimsy online</small></span></a><nav aria-label="Primary navigation"><a className="active" href="#play">Play</a><Link href="/pulse">Pulse</Link><Link href="/skins">Skins</Link><Link href="/textures">Textures</Link><a href="#about">About</a></nav></header><aside className="status-dock"><div className="player-pill" aria-live="polite"><i /><span>{loading ? "Connecting…" : profile?.displayName ?? "Offline"}</span><strong>{profile ? `${profile.balance} Suds` : "—"}</strong><div className="session-stats"><small>{profile && sessionStartBalance !== null ? `${profile.balance - sessionStartBalance >= 0 ? "+" : ""}${profile.balance - sessionStartBalance} session` : "Session —"}</small><small>{`${Math.floor(sessionSeconds / 60)}:${String(sessionSeconds % 60).padStart(2, "0")}`}</small></div>{process.env.NODE_ENV === "development" && <button className="test-funds-toggle" type="button" onClick={() => setTestFundsOpen((open) => !open)}>Test funds</button>}{profile && <AccountControl me={account} />}</div>{testFundsOpen && <form className="test-funds-panel" onSubmit={(event) => void addTestFunds(event)}><label htmlFor="test-funds">Add testing Suds</label><div><input id="test-funds" type="number" min="1" max="1000000" step="1" value={testFundsAmount} onChange={(event) => setTestFundsAmount(event.target.value)} /><button type="submit">Add</button></div><p aria-live="polite">{testFundsMessage}</p></form>}</aside>
    <section className="hero" id="top"><div className="hero-orbit" aria-hidden="true"><span /><span /><span /></div><p className="overline">Buffoonery Inc. Presents</p><h1>buffoonery,<br /><em>on the web</em></h1><p className="hero-copy">Magnus&apos; little haven for all buffoons to enjoy.</p><a className="hero-action" href="#play"><span>Enter the arcade</span><b>↓</b></a></section>

    <div className="game-tabs game-tabs-four" role="tablist" aria-label="Choose a game"><button role="tab" aria-selected={game === "slots"} onClick={() => { setGame("slots"); setGameError(""); }}>Suds &amp; Symbols</button><button role="tab" aria-selected={game === "garden"} onClick={() => { setGame("garden"); setGameError(""); }}>Bubble Garden <small>NEW</small></button><button role="tab" aria-selected={game === "blackjack"} onClick={() => { setGame("blackjack"); setGameError(""); }}>Blackjack</button><button role="tab" aria-selected={game === "odd"} onClick={() => { setGame("odd"); setGameError(""); }}>Odd or Even</button></div>
    <section className={`play-space ${game === "slots" ? "slots-space" : game === "blackjack" ? "blackjack-space" : game === "garden" ? "garden-space" : ""}`} id="play" aria-labelledby="game-heading">
      <div className="game-intro"><span className="game-orb" aria-hidden="true"><b>{game === "slots" ? "5" : game === "blackjack" ? "21" : game === "garden" ? "✿" : "?"}</b></span><p className="overline">NOW PLAYING</p><h2 id="game-heading">{game === "slots" ? "Suds & Symbols" : game === "blackjack" ? "Blackjack" : game === "garden" ? "Bubble Garden" : "Odd or Even"}</h2><p>{game === "slots" ? `Match 3–5 symbols from the left across any of ${PAYLINES.length} natural paylines. Every unique winning line pays.` : game === "blackjack" ? "Build hands closer to 21 than the dealer. Blackjack pays 3:2, and the dealer hits soft 17." : game === "garden" ? `Buy a seed packet to see what sprouts, plant it, and water it whenever it asks. After ${GARDEN_RULES.WATERS_TO_GROW} waterings it grows up and starts making Suds for you.` : "Choose a side. We’ll roll the number and see what you get! Best of luck hehe! :)"}</p><div className="rules">{game === "slots" ? <><span><small>MIN BET</small>5 Suds</span><span><small>LINES</small>{PAYLINES.length} active</span><span><small>FREE SPINS</small>3+ scatters</span></> : game === "garden" ? <><span><small>WATER</small>+{GARDEN_RULES.SPROUT_WATER_REWARD} Suds</span><span><small>GROWN</small>+{GARDEN_RULES.GROWN_WATER_REWARD} per water</span><span><small>MAKES</small>1 Sud / {GARDEN_RULES.PRODUCE_MINUTES} min</span></> : game === "blackjack" ? <><span><small>SHOE</small>6 decks</span><span><small>BLACKJACK</small>3 : 2</span><span><small>SPLITS</small>4 max</span></> : <><span><small>PLAY</small>10 Suds</span><span><small>WIN</small>+10 Suds</span><span><small>CHANCE</small>50 / 50</span></>}</div><div className="soft-note"><span>i</span><p>{game === "slots" ? "LUCKY is wild. Land 3+ SCATTERS anywhere for a Bubble Bath: up to 20 free spins where every Lucky sticks. Tap i on the machine for the paytable." : game === "blackjack" ? "Split equal-value cards up to four times. Split aces receive one card each." : game === "garden" ? "Your first plot is free. Each new plot costs double the last. Thirsty plants stop making Suds until you water them." : "This is the first game made on this website!"}</p></div></div>

      {game === "slots" ? <SlotMachine profile={profile} onProfile={setProfile} /> : game === "blackjack" ? <BlackjackTable profile={profile} onProfile={setProfile} /> : game === "garden" ? <Garden onProfile={setProfile} /> : <div className="game-stage"><div className="stage-head"><span>Choose odd or even, yo!</span><span>Round 001</span></div><fieldset disabled={!profile || playing}><legend className="sr-only">Your choice</legend><label className={choice === "odd" ? "choice selected" : "choice"}><input type="radio" name="choice" value="odd" checked={choice === "odd"} onChange={() => setChoice("odd")} /><span className="number-set">1 · 3 · 5</span><strong>Odd</strong><small>this feels odd...</small><i>✓</i></label><label className={choice === "even" ? "choice selected" : "choice"}><input type="radio" name="choice" value="even" checked={choice === "even"} onChange={() => setChoice("even")} /><span className="number-set">2 · 4 · 6</span><strong>Even</strong><small>even it out!</small><i>✓</i></label></fieldset><button className="roll" type="button" onClick={() => void playOddEven()} disabled={playing || !canPlay}><span>{playing ? "Hmm..." : "Go for Gold"}</span><b>›</b></button>{result && <div className={result.won ? "result won" : "result lost"} aria-live="polite"><span>{result.roll}</span><div><small>THE SIGNAL SAYS</small><h3>{result.won ? "SHABANG!!!" : "Almost."}</h3><p>{result.delta > 0 ? "+" : ""}{result.delta} Suds · {result.balance} remaining</p></div></div>}{gameError && <p className="message error" role="alert">{gameError}</p>}</div>}
    </section>
    {loading && <p className="message">Finding your place…</p>}{accountError && <div className="message error" role="alert">Couldn’t find your player. <button onClick={() => void loadAccount()}>Try again</button></div>}
    <section className="pulse"><span><i /> Everything feels clear</span><span>1 Thessalonians 5:16</span><span>&quot;Rejoice always.&quot;</span></section><section className="about" id="about"><article><span className="mini-orb">○</span><div><small>THIS SITE</small><h3>For fun, nothing serious</h3><p>This site is just for me to build cool things, mostly vibe coded.</p></div></article><article><span className="mini-orb blue">◇</span><div><small>AND SO?</small><h3>More ways to play</h3><p>Try the new 20-line slots, then switch back to the original game anytime.</p></div></article></section>
    <form className="code-entry" onSubmit={(event) => void redeemCode(event)}><label htmlFor="secret-code">Have a code?</label><div><input id="secret-code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="Enter it here" autoComplete="off" disabled={redeemState !== "idle"} /><button type="submit" disabled={!code.trim() || redeemState !== "idle"}>{redeemState === "redeeming" ? "Checking…" : "Redeem"}</button></div><p aria-live="polite">{redeemMessage}</p></form><footer><a className="brand" href="#top"><span className="brand-mark"><b /></span><span><strong>BFNRY</strong><small>Whimsy online</small></span></a><p>IT&apos;S JOHN MARSTON, MICAH!</p><div><a href="#play">Play</a><Link href="/pulse">Pulse</Link><Link href="/skins">Skins</Link><Link href="/textures">Textures</Link><a href="#about">About</a></div></footer>
  </main>;
}
