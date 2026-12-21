"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { SPECIES, SPROUT_WATER_REWARD, STORE_CAP, WATERS_TO_GROW, speciesById } from "./engine";

type Profile = { displayName: string; balance: number; demo: boolean };
type GardenPlant = { id: string; species: string; plot: number | null; waters: number; grownAt: number | null; stored: number; thirsty: boolean };
type GardenEvent = { kind: "seed" | "plot" | "planted" | "watered" | "grew" | "collected"; plantId?: string; species?: string; amount?: number };
type GardenState = Profile & { plots: number; nextPlotPrice: number | null; seedPrice: number; maxPlots: number; maxPouch: number; plants: GardenPlant[]; event?: GardenEvent };
type Pop = { id: number; plot: number; text: string };

async function gardenCall(init?: RequestInit): Promise<GardenState> {
  const response = await fetch("/api/garden", { cache: "no-store", ...init });
  const body = await response.json().catch(() => ({})) as GardenState & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "The garden hose got tangled. Try again.");
  return body;
}

function chime(notes: number[]) {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return;
  const context = new AudioContextClass();
  notes.forEach((frequency, index) => {
    const startsAt = context.currentTime + index * .08;
    const oscillator = context.createOscillator(); const gain = context.createGain();
    oscillator.type = "sine"; oscillator.frequency.setValueAtTime(frequency, startsAt);
    gain.gain.setValueAtTime(.045, startsAt); gain.gain.exponentialRampToValueAtTime(.0001, startsAt + .2);
    oscillator.connect(gain); gain.connect(context.destination); oscillator.start(startsAt); oscillator.stop(startsAt + .2);
  });
  window.setTimeout(() => void context.close(), 1200);
}

/** A glossy little sprout that gets a bit bigger with each watering. */
function Sprout({ waters }: { waters: number }) {
  return <svg className="sprout-art" viewBox="0 0 100 110" style={{ "--sprout-scale": .62 + (waters / WATERS_TO_GROW) * .38 } as React.CSSProperties} aria-hidden="true">
    <defs>
      <linearGradient id="sprout-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#c9ff8f" /><stop offset=".55" stopColor="#5fd64a" /><stop offset="1" stopColor="#23a447" /></linearGradient>
      <linearGradient id="sprout-stem" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#3fbf4a" /><stop offset=".45" stopColor="#a8f77c" /><stop offset="1" stopColor="#2a9e42" /></linearGradient>
      <radialGradient id="sprout-bud" cx=".38" cy=".32" r=".7"><stop offset="0" stopColor="#fffbe0" /><stop offset=".4" stopColor="#ffe066" /><stop offset="1" stopColor="#f5a623" /></radialGradient>
    </defs>
    <path d="M50 108 C48 88 53 72 50 52" stroke="url(#sprout-stem)" strokeWidth="8" strokeLinecap="round" fill="none" />
    <path d="M49 70 C34 72 16 64 10 46 C28 40 44 50 49 70Z" fill="url(#sprout-leaf)" stroke="#2c9f4c" strokeWidth="1.2" />
    <path d="M51 64 C64 66 84 58 90 40 C72 34 56 44 51 64Z" fill="url(#sprout-leaf)" stroke="#2c9f4c" strokeWidth="1.2" />
    <ellipse cx="24" cy="52" rx="8" ry="3.2" fill="white" opacity=".55" transform="rotate(18 24 52)" />
    <ellipse cx="74" cy="46" rx="8" ry="3.2" fill="white" opacity=".55" transform="rotate(-18 74 46)" />
    <circle cx="50" cy="38" r="17" fill="url(#sprout-bud)" stroke="#f0a020" strokeWidth="1.2" />
    <ellipse cx="44" cy="30" rx="6" ry="3.5" fill="white" opacity=".75" />
    <circle cx="44" cy="39" r="2.6" fill="#5a3410" /><circle cx="56" cy="39" r="2.6" fill="#5a3410" />
    <circle cx="44.8" cy="38.2" r=".9" fill="white" /><circle cx="56.8" cy="38.2" r=".9" fill="white" />
    <path d="M46.5 44 Q50 48 53.5 44" stroke="#5a3410" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    <ellipse cx="40" cy="44" rx="2.6" ry="1.5" fill="#ff8fa7" opacity=".6" /><ellipse cx="60" cy="44" rx="2.6" ry="1.5" fill="#ff8fa7" opacity=".6" />
  </svg>;
}

export function Garden({ onProfile }: { onProfile: (profile: Profile) => void }) {
  const [garden, setGarden] = useState<GardenState | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reveal, setReveal] = useState<{ species: string; key: number } | null>(null);
  const [pops, setPops] = useState<Pop[]>([]);
  const [splashing, setSplashing] = useState<Record<string, number>>({});
  const popId = useRef(0);

  const apply = useCallback((next: GardenState) => {
    setGarden(next); onProfile(next);
    const pouch = next.plants.filter((plant) => plant.plot === null);
    setSelected((current) => current && pouch.some((plant) => plant.id === current) ? current : pouch[0]?.id ?? null);
  }, [onProfile]);

  const refresh = useCallback(async () => {
    try { apply(await gardenCall()); setError(""); }
    catch (problem) { setError(problem instanceof Error ? problem.message : "Couldn’t reach the garden."); }
  }, [apply]);

  // Thirst arrives at random, so check in quietly while the garden is open.
  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 10_000);
    return () => { window.clearTimeout(first); window.clearInterval(timer); };
  }, [refresh]);

  function pop(plot: number, text: string) {
    const id = ++popId.current;
    setPops((current) => [...current, { id, plot, text }]);
    window.setTimeout(() => setPops((current) => current.filter((item) => item.id !== id)), 1400);
  }

  async function act(data: Record<string, unknown>) {
    if (busy) return null;
    setBusy(true); setError("");
    try {
      const next = await gardenCall({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      apply(next);
      return next;
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Something popped. Try again."); return null; }
    finally { setBusy(false); }
  }

  async function buySeed() {
    const next = await act({ action: "buy-seed" });
    if (next?.event?.species) { setSelected(next.event.plantId ?? null); setReveal({ species: next.event.species, key: Date.now() }); chime([523, 659, 784, 1047]); }
  }

  async function plantSeed(plot: number) {
    if (!selected) return;
    const next = await act({ action: "plant", plantId: selected, plot });
    if (next) { chime([392, 523]); pop(plot, "Planted!"); }
  }

  async function waterPlant(plant: GardenPlant) {
    const next = await act({ action: "water", plantId: plant.id });
    if (!next?.event || plant.plot === null) return;
    setSplashing((current) => ({ ...current, [plant.id]: Date.now() }));
    if (next.event.kind === "grew") { chime([523, 659, 784, 1047, 1319]); pop(plant.plot, `All grown up! +${next.event.amount}`); }
    else { chime([659, 880]); pop(plant.plot, `+${next.event.amount} Suds`); }
  }

  async function collectSuds(plant: GardenPlant) {
    const next = await act({ action: "collect", plantId: plant.id });
    if (next?.event && plant.plot !== null) { chime([784, 988, 1175]); pop(plant.plot, `+${next.event.amount} Suds`); }
  }

  if (!garden) return <div className="game-stage garden-stage"><div className="stage-head"><span>Bubble Garden</span><span>Loading…</span></div><p className="message">Watering the welcome mat…</p>{error && <p className="message error" role="alert">{error} <button onClick={() => void refresh()}>Try again</button></p>}</div>;

  const pouch = garden.plants.filter((plant) => plant.plot === null);
  const byPlot = new Map(garden.plants.filter((plant) => plant.plot !== null).map((plant) => [plant.plot!, plant]));
  const thirsty = garden.plants.filter((plant) => plant.thirsty).length;
  const pouchFull = pouch.length >= garden.maxPouch;
  const revealed = reveal && speciesById(reveal.species);

  return <div className="game-stage garden-stage">
    <div className="stage-head"><span>{thirsty ? `${thirsty} thirsty plant${thirsty === 1 ? "" : "s"}!` : "Everything’s happy"}</span><span>{garden.plots} / {garden.maxPlots} plots</span></div>

    <div className="garden-bed">
      {Array.from({ length: garden.maxPlots }, (_, plot) => {
        const owned = plot < garden.plots;
        const plant = byPlot.get(plot);
        if (!owned) {
          if (plot !== garden.plots || garden.nextPlotPrice === null) return <div className="garden-plot locked" key={plot} aria-hidden="true"><span>🔒</span></div>;
          return <button className="garden-plot for-sale" key={plot} type="button" disabled={busy || garden.balance < garden.nextPlotPrice} onClick={() => void act({ action: "buy-plot" }).then((next) => { if (next) { chime([440, 554, 659]); pop(plot, "New plot!"); } })}>
            <b>+</b><span>New plot</span><small>{garden.nextPlotPrice} Suds</small>
          </button>;
        }
        if (!plant) {
          return <button className={`garden-plot empty ${selected ? "ready" : ""}`} key={plot} type="button" disabled={busy || !selected} onClick={() => void plantSeed(plot)} aria-label={selected ? `Plant your seed in plot ${plot + 1}` : `Empty plot ${plot + 1}`}>
            <i className="soil" /><span>{selected ? "Plant here" : "Empty"}</span>
          </button>;
        }
        const species = speciesById(plant.species);
        const grown = plant.grownAt !== null;
        return <div className={`garden-plot planted ${grown ? "grown" : "sprouting"} ${plant.thirsty ? "thirsty" : ""}`} key={plot} style={{ "--bounce-delay": `${-(plot * .37) % 1.6}s` } as React.CSSProperties}>
          <i className="soil" />
          <div className="plant-bounce">{grown ? <img src={species.image} alt={species.name} draggable={false} /> : <Sprout waters={plant.waters} />}</div>
          {splashing[plant.id] && <i className="splash" key={splashing[plant.id]} aria-hidden="true"><b /><b /><b /><b /><b /></i>}
          <div className="plant-label"><strong>{grown ? species.name : "Sprout"}</strong>{grown ? <small>{plant.stored}/{STORE_CAP} Suds</small> : <span className="water-pips" aria-label={`Watered ${plant.waters} of ${WATERS_TO_GROW} times`}>{Array.from({ length: WATERS_TO_GROW }, (_, index) => <i className={index < plant.waters ? "full" : ""} key={index} />)}</span>}</div>
          {plant.thirsty && <button className="thirst-bubble" type="button" disabled={busy} onClick={() => void waterPlant(plant)} aria-label={`Water the ${grown ? species.name : "sprout"}`}><span>💧</span><small>Water me!</small></button>}
          {grown && plant.stored > 0 && <button className="suds-bubble" type="button" disabled={busy} onClick={() => void collectSuds(plant)} aria-label={`Collect ${plant.stored} Suds`}><b>+{plant.stored}</b></button>}
          {pops.filter((item) => item.plot === plot).map((item) => <em className="garden-pop" key={item.id}>{item.text}</em>)}
        </div>;
      })}
    </div>

    <div className="seed-shop">
      <div className="seed-pouch" aria-label="Seed pouch">
        <small>SEED POUCH · {pouch.length}/{garden.maxPouch}</small>
        <div>{pouch.length ? pouch.map((seed) => { const species = speciesById(seed.species); return <button className={`seed-packet ${selected === seed.id ? "selected" : ""}`} key={seed.id} type="button" onClick={() => setSelected(seed.id)} aria-pressed={selected === seed.id}><img src={species.image} alt="" /><span>{species.name}</span><small className={`rarity ${species.rarity.toLowerCase()}`}>{species.rarity}</small></button>; }) : <p>Empty. Buy a packet to see what you get!</p>}</div>
      </div>
      <button className="roll seed-buy" type="button" disabled={busy || garden.balance < garden.seedPrice || pouchFull} onClick={() => void buySeed()}><span>{pouchFull ? "Pouch is full" : `Seed packet · ${garden.seedPrice} Suds`}</span><b>✿</b></button>
    </div>
    {pouch.length > 0 && <p className="pay-hint">{byPlot.size < garden.plots ? "Pick a packet, then tap an empty plot to plant it." : "No empty plots. Buy a new one to plant more."}</p>}
    {error && <p className="message error" role="alert">{error}</p>}

    {revealed && createPortal(<div className="seed-reveal" key={reveal.key} role="dialog" aria-label="You got a new plant">
      <small>YOU GOT A</small><img src={revealed.image} alt="" /><strong>{revealed.name}</strong><span className={`rarity ${revealed.rarity.toLowerCase()}`}>{revealed.rarity}</span>
      <button type="button" onClick={() => setReveal(null)}>Yay!</button>
    </div>, document.body)}
  </div>;

}

const range = (values: number[]) => { const low = Math.min(...values), high = Math.max(...values); return low === high ? `${low}` : `${low}–${high}`; };
/** Summaries for the intro panel, covering every species. */
export const GARDEN_RULES = {
  SPROUT_WATER_REWARD, WATERS_TO_GROW,
  GROWN_WATER_REWARD: range(SPECIES.map((species) => species.waterReward)),
  PRODUCE_MINUTES: range(SPECIES.map((species) => species.produceEveryMs / 60_000)),
};
