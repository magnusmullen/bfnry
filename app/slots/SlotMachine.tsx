"use client";

import { useEffect, useRef, useState } from "react";
import { getLuckyCallout } from "./lucky-callouts";
import { LINE_SYMBOLS, PAYLINES, PAYTABLE, SCATTER_AWARDS, SYMBOL_NAMES, symbolFromRandom, type BonusRound, type ScatterAward, type SlotGrid, type SlotSymbol, type SlotWin, type SpinMode } from "./engine";

type Profile = { displayName: string; balance: number; demo: boolean };
type SlotsResult = Profile & { grid: SlotGrid; wins: SlotWin[]; scatter: ScatterAward | null; payout: number; delta: number; bet: number; free: boolean; extraSpins: number; newSticky: string[]; bonus: BonusRound | null };
type Callout = { id: number; message: string; x: number; y: number; rotation: number; level: number };
type WinTier = "none" | "small" | "win" | "big" | "mega" | "buffoon";
// One full-machine overlay: a big win, the start of a Bubble Bath, or its final total.
type Overlay = { token: number; kind: "big-win" | "bonus-intro" | "bonus-outro"; tier: string; title: string; amount: number; label: string; subtitle: string; duration: number; bubbles: number };

const START_GRID: SlotGrid = [["DISC", "K", "Q", "NOTE", "10"], ["Q", "J", "10", "A", "K"], ["10", "A", "NOTE", "Q", "J"]];
const LINE_COLORS = ["#ffe06f", "#ff8fa7", "#80f0dd", "#9db7ff", "#f7a9ff"];
const NEW_ART: SlotSymbol[] = ["DISC", "NOTE", "SCATTER"];
// Bump a symbol's ?v= number when its picture is replaced, so browsers fetch the new one.
const symbolSrc = (symbol: SlotSymbol) => NEW_ART.includes(symbol) ? `/slots/${symbol}.webp${symbol === "NOTE" ? "?v=2" : ""}` :`/slots/${symbol}.png${symbol === "LUCKY" ? "?v=4" : ""}`;
const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

// How a result is celebrated. "small" pays back less than the bet, so it stays quiet.
const BIG_WIN_TIERS = [
  { tier: "buffoon", atLeast: 75, title: "ABSOLUTE BUFFOONERY!", duration: 4600, bubbles: 36 },
  { tier: "mega", atLeast: 25, title: "MEGA SUDS!", duration: 3600, bubbles: 24 },
  { tier: "big", atLeast: 10, title: "BIG SPLASH!", duration: 2800, bubbles: 14 },
] as const;

function winTier(payout: number, bet: number): WinTier {
  if (!payout) return "none";
  const big = BIG_WIN_TIERS.find(({ atLeast }) => payout >= bet * atLeast);
  if (big) return big.tier;
  return payout < bet ? "small" : "win";
}

function CountUp({ value, duration }: { value: number; duration: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      setShown(Math.round(value * (1 - Math.pow(1 - progress, 3))));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [value, duration]);
  return <>{shown}</>;
}

function PaylineCanvas({ wins }: { wins: SlotWin[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    let frame = 0;
    let startedAt = performance.now();
    const lineDuration = 380;
    const lineGap = 90;

    const prepareCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const scale = window.devicePixelRatio || 1;
      canvas.width = rect.width * scale; canvas.height = rect.height * scale;
      const ctx = canvas.getContext("2d"); if (!ctx) return;
      ctx.scale(scale, scale); ctx.lineCap = "round"; ctx.lineJoin = "round";
      return { ctx, rect };
    };

    let prepared = prepareCanvas();
    const drawLine = (ctx: CanvasRenderingContext2D, rect: DOMRect, win: SlotWin, index: number, progress: number) => {
      if (progress <= 0) return;
      const points = win.rows.map((row, reel) => ({ x: (reel + .5) * rect.width / 5, y: (row + .5) * rect.height / 3 }));
      const travel = Math.min(4, progress * 4);
      ctx.beginPath(); ctx.moveTo(points[0].x, points[0].y);
      for (let segment = 0; segment < 4; segment++) {
        if (travel >= segment + 1) ctx.lineTo(points[segment + 1].x, points[segment + 1].y);
        else if (travel > segment) {
          const amount = travel - segment;
          ctx.lineTo(points[segment].x + (points[segment + 1].x - points[segment].x) * amount, points[segment].y + (points[segment + 1].y - points[segment].y) * amount);
          break;
        } else break;
      }
      ctx.strokeStyle = LINE_COLORS[index % LINE_COLORS.length]; ctx.lineWidth = 4;
      ctx.shadowColor = "rgba(26,69,111,.55)"; ctx.shadowBlur = 6; ctx.stroke();
    };

    const draw = (now: number) => {
      if (!prepared) return;
      const { ctx, rect } = prepared;
      ctx.clearRect(0, 0, rect.width, rect.height);
      const elapsed = now - startedAt;
      wins.forEach((win, index) => {
        const progress = Math.min(1, Math.max(0, (elapsed - index * (lineDuration + lineGap)) / lineDuration));
        drawLine(ctx, rect, win, index, progress);
      });
      const totalDuration = Math.max(0, (wins.length - 1) * (lineDuration + lineGap) + lineDuration);
      if (elapsed < totalDuration) frame = window.requestAnimationFrame(draw);
    };

    const resize = () => { window.cancelAnimationFrame(frame); prepared = prepareCanvas(); startedAt = performance.now(); frame = window.requestAnimationFrame(draw); };
    frame = window.requestAnimationFrame(draw); window.addEventListener("resize", resize);
    return () => { window.cancelAnimationFrame(frame); window.removeEventListener("resize", resize); };
  }, [wins]);
  return <canvas className="payline-canvas" ref={ref} aria-hidden="true" />;
}

function Paytable({ bet, onClose }: { bet: number; onClose: () => void }) {
  const suds = (multiplier: number) => Math.max(1, Math.round(bet * multiplier));
  useEffect(() => {
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);
  return <div className="paytable" role="dialog" aria-modal="true" aria-labelledby="paytable-title">
    <div className="paytable-head"><div><small>AT YOUR BET OF {bet} SUDS</small><h3 id="paytable-title">Paytable</h3></div><button type="button" onClick={onClose} aria-label="Close paytable">×</button></div>
    <p className="paytable-note">Match 3, 4 or 5 from the left reel along any of the {PAYLINES.length} lines. Every winning line pays.</p>
    <table>
      <thead><tr><th scope="col">Symbol</th><th scope="col">×3</th><th scope="col">×4</th><th scope="col">×5</th></tr></thead>
      <tbody>{LINE_SYMBOLS.map((symbol) => <tr key={symbol} className={symbol === "DISC" || symbol === "NOTE" ? "premium" : ""}><th scope="row"><img src={symbolSrc(symbol)} alt="" /><span>{SYMBOL_NAMES[symbol]}</span></th>{([3, 4, 5] as const).map((count) => <td key={count}>{suds(PAYTABLE[symbol][count])}</td>)}</tr>)}</tbody>
    </table>
    <div className="paytable-specials">
      <div><img src={symbolSrc("LUCKY")} alt="" /><p><b>Lucky is wild.</b> It lands on the middle three reels and stands in for any symbol above. In a Bubble Bath, every Lucky sticks where it lands until the round ends.</p></div>
      <div><img src={symbolSrc("SCATTER")} alt="" /><p><b>Scatter pays anywhere.</b> {([3, 4, 5] as const).map((count) => `${count === 5 ? "5+" : count}: ${SCATTER_AWARDS[count].spins} free spins + ${suds(SCATTER_AWARDS[count].multiplier)} Suds`).join(" · ")}. Land 3+ again during the round for more spins.</p></div>
    </div>
  </div>;
}

export function SlotMachine({ profile, onProfile }: { profile: Profile | null; onProfile: (profile: Profile) => void }) {
  const audioContextRef = useRef<AudioContext | null>(null);
  const machineRef = useRef<HTMLDivElement>(null);
  const calloutIdRef = useRef(0);
  const scatterCountRef = useRef(0);
  const overlayDoneRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const [grid, setGrid] = useState<SlotGrid>(START_GRID);
  const [bet, setBet] = useState(5);
  const [playing, setPlaying] = useState(false);
  const [stoppedReels, setStoppedReels] = useState(5);
  const [landings, setLandings] = useState<Record<string, number>>({});
  const [impact, setImpact] = useState({ token: 0, level: 0 });
  const [callouts, setCallouts] = useState<Callout[]>([]);
  const [suspenseLevel, setSuspenseLevel] = useState(0);
  const [result, setResult] = useState<SlotsResult | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [bonusRound, setBonusRound] = useState<BonusRound | null>(null);
  const [inBonus, setInBonus] = useState(false);
  const [paytableOpen, setPaytableOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    mountedRef.current = true;
    // Pick up a Bubble Bath that was still going when the page was last closed.
    void fetch("/api/slots", { cache: "no-store" }).then((response) => response.json() as Promise<{ bonus: BonusRound | null }>).then((body) => { if (mountedRef.current && body.bonus) setBonusRound(body.bonus); }).catch(() => undefined);
    return () => { mountedRef.current = false; overlayDoneRef.current?.(); };
  }, []);

  function playTone(frequency: number, duration = .08, delay = 0, wave: OscillatorType = "sine", volume = .045) {
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const context = audioContextRef.current ?? new AudioContextClass();
    audioContextRef.current = context;
    if (context.state === "suspended") void context.resume();
    const startsAt = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = wave; oscillator.frequency.setValueAtTime(frequency, startsAt);
    gain.gain.setValueAtTime(volume, startsAt); gain.gain.exponentialRampToValueAtTime(.0001, startsAt + duration);
    oscillator.connect(gain); gain.connect(context.destination);
    oscillator.start(startsAt); oscillator.stop(startsAt + duration);
  }

  function playFanfare(tier: string) {
    // A rising run, then a held chord that gets longer and fuller with each tier.
    const run = tier === "buffoon" ? [392, 494, 587, 659, 784, 880, 988, 1175] : tier === "mega" ? [392, 523, 659, 784, 1047, 1175] : [392, 523, 659, 784];
    run.forEach((frequency, index) => playTone(frequency, .2, index * .085, "triangle", .06));
    const chordAt = run.length * .085 + .05;
    const chord = tier === "buffoon" ? [523, 659, 784, 1047, 1319] : tier === "mega" ? [523, 659, 784, 1047] : [523, 659, 784];
    const hold = tier === "buffoon" ? 1.8 : tier === "mega" ? 1.2 : .7;
    chord.forEach((frequency) => playTone(frequency, hold, chordAt, "sine", .045));
    if (tier !== "big") chord.forEach((frequency) => playTone(frequency * 2, hold * .6, chordAt + .3, "triangle", .02));
  }

  function playResultSound(tier: WinTier) {
    if (tier === "big" || tier === "mega" || tier === "buffoon") playFanfare(tier);
    else if (tier === "win") [523, 659, 784].forEach((frequency, index) => playTone(frequency, .15, index * .08, "sine", .05));
    else if (tier === "small") playTone(659, .1, 0, "sine", .03);
    else playTone(180, .18, 0, "triangle", .035);
  }

  function playLandingHit(count: number, soft = false) {
    const audio = new Audio("/sfx/lucky.mp3?v=2");
    audio.volume = soft ? .45 : .82;
    audio.playbackRate = Math.min(1.35, 1 + (count - 1) * .07);
    void audio.play().catch(() => undefined);
  }

  function playSuspenseSound(count: number, duration: number) {
    const beats = Math.max(4, Math.floor(duration / 190));
    for (let beat = 0; beat < beats; beat++) {
      const delay = beat * duration / beats / 1000;
      const climb = 1 + beat / beats * .42 + (count - 2) * .08;
      playTone(92 * climb, .12, delay, "sine", .052);
      playTone(184 * climb, .09, delay + .035, "triangle", .024);
    }
    playTone(440 * (1 + count * .08), .18, Math.max(0, duration / 1000 - .16), "sawtooth", .028);
  }

  function shout(message: string, level: number) {
    const machine = machineRef.current?.getBoundingClientRect();
    const x = machine ? machine.left + machine.width * (.2 + Math.random() * .6) : window.innerWidth / 2;
    const y = machine ? machine.top + machine.height * (.22 + Math.random() * .56) : window.innerHeight / 2;
    setCallouts((current) => [...current, { id: ++calloutIdRef.current, message, x, y, rotation: -12 + Math.random() * 24, level }]);
  }

  /** Shows a full-machine overlay and waits until it times out or is clicked away. */
  function showOverlay(next: Omit<Overlay, "token">) {
    return new Promise<void>((resolve) => {
      setCallouts([]);
      setOverlay({ ...next, token: Date.now() });
      const timer = window.setTimeout(() => overlayDoneRef.current?.(), next.duration);
      overlayDoneRef.current = () => { window.clearTimeout(timer); overlayDoneRef.current = null; setOverlay(null); resolve(); };
    });
  }

  /** Spins the reels once (a paid spin, or a free spin of the current Bubble Bath) and animates the result. */
  async function runSpin(free: boolean, sticky: readonly string[]): Promise<SlotsResult | null> {
    playTone(260, .08, 0, "square", .025); playTone(390, .1, .07, "square", .025);
    scatterCountRef.current = 0;
    setPlaying(true); setStoppedReels(0); setLandings({}); setImpact({ token: 0, level: 0 }); setCallouts([]); setSuspenseLevel(0); setError(""); setResult(null);
    const mode: SpinMode = free ? "free" : "base";
    const startedAt = Date.now();
    let target: SlotGrid | null = null;
    let lockedReels = 0;
    const ticker = window.setInterval(() => {
      setGrid((current) => current.map((row, rowIndex) => row.map((symbol, reel) =>
        sticky.includes(`${rowIndex}-${reel}`) ? "LUCKY"
          : target && reel < lockedReels ? target[rowIndex][reel]
            : symbolFromRandom(Math.floor(Math.random() * 0x100000000), reel, mode) ?? symbol
      )) as SlotGrid);
    }, 92);
    try {
      const response = await fetch("/api/slots", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(free ? { free: true } : { bet }) });
      const body = await response.json() as SlotsResult & { error?: string; bonus?: BonusRound | null };
      if (!response.ok) {
        if (body.bonus) setBonusRound(body.bonus);
        throw new Error(body.error ?? "The reels got stuck");
      }
      const next = body;
      target = next.grid;
      const remainingLeadIn = Math.max(0, (free ? 520 : 760) - (Date.now() - startedAt));
      if (remainingLeadIn) await sleep(remainingLeadIn);
      for (let reel = 0; reel < 5; reel++) {
        await sleep(reel === 0 ? 170 : free ? 200 : 260);
        lockedReels = reel + 1;
        playTone(170 + reel * 32, .07, 0, "square", .035);
        const newLanding: Record<string, number> = {};
        // Scatters build toward the Bubble Bath: shouts and the board flash start at the second one.
        const landedScatters = next.grid.flatMap((row, rowIndex) => row[reel] === "SCATTER" ? [`${rowIndex}-${reel}`] : []);
        landedScatters.forEach((cellKey, index) => {
          const count = scatterCountRef.current + index + 1;
          newLanding[cellKey] = count;
          playLandingHit(count, count === 1);
          if (count >= 2) shout(getLuckyCallout(count), count);
        });
        scatterCountRef.current += landedScatters.length;
        if (landedScatters.length && scatterCountRef.current >= 2) setImpact((current) => ({ token: current.token + 1, level: scatterCountRef.current }));
        // In a Bubble Bath, each new Lucky gets a pop as it sticks.
        const stuck = next.newSticky.filter((cellKey) => cellKey.endsWith(`-${reel}`));
        stuck.forEach((cellKey) => { newLanding[cellKey] = 1; playLandingHit(1, true); });
        if (stuck.length) shout("STICKY!", 2);
        if (Object.keys(newLanding).length) setLandings((current) => ({ ...current, ...newLanding }));
        setStoppedReels(lockedReels);
        setGrid((current) => current.map((row, rowIndex) => row.map((symbol, reelIndex) =>
          reelIndex <= reel ? next.grid[rowIndex][reelIndex] : symbol
        )) as SlotGrid);
        // Two or more Scatters hold each later reel back for suspense; a lone Scatter only gets a short hit-stop.
        if (reel < 4 && (scatterCountRef.current >= 2 || landedScatters.length)) {
          const suspenseDelay = scatterCountRef.current >= 2 ? 1100 : 180;
          setSuspenseLevel(scatterCountRef.current);
          if (scatterCountRef.current >= 2) playSuspenseSound(scatterCountRef.current, suspenseDelay);
          await sleep(suspenseDelay);
          setSuspenseLevel(0);
        }
      }
      setGrid(next.grid); setResult(next); onProfile(next);
      if (next.bonus) setBonusRound(next.bonus);
      return next;
    } catch (error) {
      setError(error instanceof Error ? error.message : "The reels got stuck");
      return null;
    } finally {
      window.clearInterval(ticker); setStoppedReels(5); setLandings({}); setPlaying(false);
    }
  }

  /** Plays out a Bubble Bath until no free spins are left, then shows the total. */
  async function runBubbleBath(start: BonusRound) {
    setInBonus(true);
    let round = start;
    while (round.spinsLeft > 0 && mountedRef.current) {
      await sleep(650);
      const spin = await runSpin(true, round.sticky);
      if (!spin?.bonus) break;
      playResultSound(winTier(spin.payout, spin.bet) === "small" ? "small" : spin.payout ? "win" : "none");
      if (spin.extraSpins) { shout(`+${spin.extraSpins} FREE SPINS!`, 4); playFanfare("big"); await sleep(1200); }
      round = spin.bonus;
    }
    if (round.spinsLeft <= 0 && mountedRef.current) {
      await sleep(500);
      const tier = winTier(round.totalWon, round.bet);
      const big = BIG_WIN_TIERS.find((entry) => entry.tier === tier);
      playFanfare(big?.tier ?? "big");
      await showOverlay({
        kind: "bonus-outro", tier: big?.tier ?? "big", title: big ? big.title : "BUBBLE BATH OVER", amount: round.totalWon, label: "SUDS WON",
        subtitle: `${round.spinsPlayed} FREE SPINS · ${Math.round(round.totalWon / round.bet)}× YOUR BET`, duration: Math.max(3600, big?.duration ?? 0), bubbles: big?.bubbles ?? 18,
      });
      setBonusRound(null);
    }
    setInBonus(false);
  }

  async function spin() {
    if (bonusRound) { await runBubbleBath(bonusRound); return; }
    const next = await runSpin(false, []);
    if (!next) return;
    const tier = winTier(next.payout, next.bet);
    if (next.scatter && next.bonus) {
      setInBonus(true); // Keeps the spin button locked during the intro, so the round can't start twice.
      playFanfare("mega");
      await showOverlay({
        kind: "bonus-intro", tier: "bonus", title: `${next.scatter.tier}!`, amount: next.scatter.spins, label: "FREE SPINS",
        subtitle: `${next.scatter.count} SCATTERS · +${next.scatter.payout} SUDS · EVERY LUCKY STICKS`, duration: 3200, bubbles: 30,
      });
      await runBubbleBath(next.bonus);
      return;
    }
    playResultSound(tier);
    const big = BIG_WIN_TIERS.find((entry) => entry.tier === tier);
    if (big) await showOverlay({ kind: "big-win", tier: big.tier, title: big.title, amount: next.payout, label: "SUDS", subtitle: `${Math.round(next.payout / next.bet)}× YOUR BET`, duration: big.duration, bubbles: big.bubbles });
  }

  const busy = playing || inBonus;
  const canSpin = !!profile && (bonusRound ? !busy : !busy && profile.balance >= bet);
  const tier = result ? winTier(result.payout, result.bet) : "none";
  // Tiles that made the last win. Others dim only when the spin paid back at least the bet.
  const winningCells = new Set<string>();
  if (result && !playing) {
    result.wins.forEach((win) => win.rows.slice(0, win.count).forEach((row, reel) => winningCells.add(`${row}-${reel}`)));
    if (result.scatter) result.grid.forEach((row, rowIndex) => row.forEach((symbol, reel) => { if (symbol === "SCATTER") winningCells.add(`${rowIndex}-${reel}`); }));
  }
  const dimLosers = result?.free ? result.payout > 0 : tier !== "small" && tier !== "none";
  const sticky = bonusRound?.sticky ?? [];
  const spinLabel = bonusRound ? inBonus ? `Free spin · ${bonusRound.spinsLeft} left` : `Continue Bubble Bath · ${bonusRound.spinsLeft} free spins` : playing ? "Spinning…" : `Spin for ${bet} Suds`;

  return <div className={`game-stage slot-stage ${bonusRound ? "in-bonus" : ""}`}>
    {callouts.map((callout) => <div className={`lucky-float-callout lucky-float-level-${Math.min(callout.level, 5)}`} key={callout.id} style={{ left: `${callout.x}px`, top: `${callout.y}px`, "--callout-rotation": `${callout.rotation}deg` } as React.CSSProperties} aria-hidden="true">{callout.message}</div>)}
    <div className="stage-head"><span>{PAYLINES.length} ways to make a splash</span><span className="stage-head-right"><span>{suspenseLevel >= 2 ? "Hold your breath…" : result ? `${result.wins.length} line${result.wins.length === 1 ? "" : "s"} hit` : "Ready"}</span><button type="button" className="paytable-button" onClick={() => setPaytableOpen(true)} aria-label="Open paytable">i</button></span></div>
    {bonusRound && <div className="bonus-banner" aria-live="polite"><b>{bonusRound.tier}</b><span>{bonusRound.spinsLeft} free spin{bonusRound.spinsLeft === 1 ? "" : "s"} left</span><span>{bonusRound.sticky.length} sticky Luck{bonusRound.sticky.length === 1 ? "y" : "ies"}</span><strong>{bonusRound.totalWon} Suds won</strong></div>}
    <div ref={machineRef} className={`slot-machine ${playing ? "spinning" : ""} ${suspenseLevel >= 2 ? "lucky-suspense" : ""}`} aria-label="Three row by five reel slot result">
      <div className="slot-grid">{grid.map((row, rowIndex) => row.map((symbol, reelIndex) => {
        const cellKey = `${rowIndex}-${reelIndex}`;
        const landing = landings[cellKey];
        const spinning = playing && reelIndex >= stoppedReels && !sticky.includes(cellKey);
        const highlight = winningCells.size ? winningCells.has(cellKey) ? "win-cell" : dimLosers ? "dim-cell" : "" : "";
        return <div className={`slot-cell ${symbol === "LUCKY" ? "lucky" : ""} ${symbol === "SCATTER" ? "scatter" : ""} ${sticky.includes(cellKey) ? "sticky" : ""} ${landing ? `lucky-landed lucky-level-${Math.min(landing, 5)}` : ""} ${spinning ? "reel-spinning" : "reel-stopped"} ${highlight}`} key={cellKey}><span className="slot-art"><img src={symbolSrc(symbol)} alt={spinning ? "Spinning reel" : SYMBOL_NAMES[symbol]} /></span>{landing && <i className="lucky-starfield" aria-hidden="true" />}</div>;
      }))}</div>
      {impact.level > 0 && <div className={`lucky-screen-hit lucky-screen-level-${Math.min(impact.level, 5)}`} key={impact.token} aria-hidden="true" />}
      {suspenseLevel >= 2 && <div className="suspense-vignette" aria-hidden="true"><span>{suspenseLevel} SCATTERS…</span></div>}
      {result?.wins.length ? <PaylineCanvas wins={result.wins} /> : null}
      {overlay && <button type="button" className={`big-win big-win-${overlay.tier} ${overlay.kind}`} key={overlay.token} onClick={() => overlayDoneRef.current?.()} aria-label={`${overlay.title} ${overlay.amount} ${overlay.label}. Continue`}>
        <span className="big-win-bubbles" aria-hidden="true">{Array.from({ length: overlay.bubbles }, (_, i) => { const size = 10 + (i * 7) % 26; return <i key={i} style={{ left: `${(i * 37) % 100}%`, width: size, height: size, animationDelay: `${((i * .17) % 1.5).toFixed(2)}s` }} />; })}</span>
        <b>{overlay.title}</b>
        <strong><CountUp value={overlay.amount} duration={overlay.kind === "bonus-intro" ? 700 : overlay.duration * .55} /> <small>{overlay.label}</small></strong>
        <span>{overlay.subtitle}</span>
      </button>}
    </div>
    <div className="bet-bar"><span>BET</span><button type="button" onClick={() => { setBet((current) => Math.max(5, current - 5)); playTone(360, .06, 0, "sine", .035); }} disabled={bet <= 5 || !!bonusRound} aria-label="Decrease bet">−</button><strong>{bonusRound ? bonusRound.bet : bet} <small>Suds</small></strong><button type="button" onClick={() => { setBet((current) => Math.min(100, current + 5)); playTone(520, .06, 0, "sine", .035); }} disabled={bet >= 100 || !!bonusRound} aria-label="Increase bet">+</button></div>
    <button className={`roll slot-spin ${bonusRound ? "bonus-spin" : ""}`} type="button" onClick={() => void spin()} disabled={!canSpin}><span>{spinLabel}</span><b>›</b></button>
    {result && <div className={`slot-summary ${result.payout ? "won" : "lost"} ${result.scatter ? "lucky-win" : ""} tier-${tier}`} aria-live="polite">{result.scatter && <div className="lucky-bonus"><small>{result.scatter.count} SCATTERS</small><strong>{result.free ? `+${result.extraSpins} FREE SPINS!` : `${result.scatter.tier}!`}</strong><span>{result.scatter.multiplier}× BET · +{result.scatter.payout} SUDS</span></div>}<div className="slot-total"><small>{result.free ? "FREE SPIN" : tier === "none" ? "NO LINE WIN" : tier === "small" ? "SMALL SPLASH" : tier === "win" ? "TOTAL WIN" : BIG_WIN_TIERS.find((entry) => entry.tier === tier)?.title}</small><strong>{result.payout ? <><span aria-hidden="true"><CountUp value={result.payout} duration={tier === "small" || tier === "win" ? 450 : 1600} /> Suds</span><span className="sr-only">{result.payout} Suds</span></> : result.free ? "No win" : "Try again"}</strong><span>{result.delta >= 0 ? "+" : ""}{result.delta} net · {result.balance} remaining</span></div>{result.wins.length > 0 && <div className="win-list">{result.wins.map((win, i) => <div className="win-chip" style={{ "--line-color": LINE_COLORS[i % LINE_COLORS.length] } as React.CSSProperties} key={win.line}><b>LINE {win.line}</b><span>{SYMBOL_NAMES[win.symbol]} × {win.count}</span><strong>{win.multiplier}×</strong><em>+{win.payout}</em></div>)}</div>}</div>}
    {!result && !bonusRound && <p className="pay-hint">Tap <b>i</b> to see what everything pays.</p>}
    {profile && !bonusRound && profile.balance < bet && <p className="message error">Lower your bet or collect more Suds.</p>}
    {error && <p className="message error" role="alert">{error}</p>}
    {paytableOpen && <Paytable bet={bonusRound?.bet ?? bet} onClose={() => setPaytableOpen(false)} />}
  </div>;
}
