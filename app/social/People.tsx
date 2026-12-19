"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { errorText, GAME_NAMES, getProfile, imageUrl, postJson, type Person, type PublicProfile } from "./client";
import { Modal } from "./Modal";

export function Avatar({ person, size = 42 }: { person: Person; size?: number }) {
  const hue = [...person.username].reduce((total, letter) => total + letter.charCodeAt(0) * 7, 0) % 360;
  return <span className="avatar" style={{ width: size, height: size, "--hue": hue, fontSize: size * .42 } as React.CSSProperties} aria-hidden="true">
    {person.avatar ? <img src={imageUrl(person.avatar)} alt="" /> : <b>{person.username[0].toUpperCase()}</b>}
  </span>;
}

function useProfile(username: string) {
  const [state, setState] = useState<{ profile?: PublicProfile; error?: string }>({});
  useEffect(() => {
    let current = true;
    getProfile(username).then((profile) => { if (current) setState({ profile }); }, (error) => { if (current) setState({ error: errorText(error) }); });
    return () => { current = false; };
  }, [username]);
  return state;
}

/** The parts of a profile worth showing at a glance. */
function Highlights({ profile }: { profile: PublicProfile }) {
  const top = (key: "streak" | "biggestWin") => Math.max(0, ...profile.stats.map((stat) => stat[key]));
  return <div className="profile-highlights">
    <span><small>SUDS</small>{profile.balance.toLocaleString()}</span>
    <span><small>WIN STREAK</small>{top("streak")}</span>
    <span><small>BIGGEST WIN</small>{top("biggestWin") ? `+${top("biggestWin").toLocaleString()}` : "—"}</span>
  </div>;
}

function HoverCard({ person, anchor }: { person: Person; anchor: DOMRect }) {
  const { profile, error } = useProfile(person.username);
  const left = Math.max(10, Math.min(anchor.left, window.innerWidth - 290));
  const above = anchor.bottom + 230 > window.innerHeight && anchor.top > 230;
  return createPortal(<div className="hover-card" role="tooltip" style={{ left, ...(above ? { bottom: window.innerHeight - anchor.top + 10 } : { top: anchor.bottom + 10 }) }}>
    <div className="hover-card-head"><Avatar person={person} size={54} /><div><strong>{person.username}</strong><small>{profile ? `${profile.posts} post${profile.posts === 1 ? "" : "s"}` : error ?? "Peeking…"}</small></div></div>
    {profile?.bio && <p>{profile.bio}</p>}
    {profile && <Highlights profile={profile} />}
  </div>, document.body);
}

function BanButton({ username }: { username: string }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ban = async () => { setBusy(true); setError(""); try { await postJson("/api/admin", { action: "ban", username }); window.location.reload(); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  if (!sure) return <button className="text-button danger" type="button" onClick={() => setSure(true)}>Ban account</button>;
  return <div className="ban-confirm"><p>Ban {username}? They’ll be signed out, and their posts and comments will be hidden. You can undo this.</p><button className="aero-button danger" type="button" disabled={busy} onClick={() => void ban()}>{busy ? "Banning…" : "Ban account"}</button><button className="aero-button soft" type="button" disabled={busy} onClick={() => setSure(false)}>Cancel</button><p className="form-error" role="alert">{error}</p></div>;
}

export function ProfileDialog({ person, onClose, children }: { person: Person; onClose: () => void; children?: React.ReactNode }) {
  const { profile, error } = useProfile(person.username);
  return <Modal title="Profile" onClose={onClose}>
    <div className="profile-view">
      <Avatar person={person} size={96} />
      <h3>{person.username}</h3>
      {profile && <><p className="profile-bio">{profile.bio || "No bio yet. Mysterious."}</p>
        <small>Buffoon since {new Date(profile.joined).toLocaleDateString(undefined, { month: "long", year: "numeric" })} · {profile.posts} post{profile.posts === 1 ? "" : "s"}</small>
        <Highlights profile={profile} />
        {profile.stats.length ? <table><thead><tr><th scope="col">Game</th><th scope="col">Wins</th><th scope="col">Streak</th><th scope="col">Best streak</th><th scope="col">Biggest win</th></tr></thead>
          <tbody>{profile.stats.map((stat) => <tr key={stat.game}><th scope="row">{GAME_NAMES[stat.game] ?? stat.game}</th><td>{stat.wins} / {stat.plays}</td><td>{stat.streak}</td><td>{stat.bestStreak}</td><td>{stat.biggestWin ? `+${stat.biggestWin.toLocaleString()}` : "—"}</td></tr>)}</tbody></table> : <p className="quiet">No games played yet.</p>}</>}
      {!profile && <p className="quiet">{error ?? "Peeking…"}</p>}
      {children}
      {profile?.canBan && <BanButton username={profile.username} />}
    </div>
  </Modal>;
}

/** Someone's picture: hover or focus for a peek, click for the whole profile. */
export function PersonIcon({ person, size }: { person: Person; size?: number }) {
  const timer = useRef(0);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [open, setOpen] = useState(false);
  const peek = (element: HTMLElement) => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setAnchor(element.getBoundingClientRect()), 180); };
  const hide = () => { window.clearTimeout(timer.current); setAnchor(null); };
  useEffect(() => {
    if (!anchor) return;
    const dismiss = () => setAnchor(null);
    window.addEventListener("scroll", dismiss, { passive: true });
    return () => window.removeEventListener("scroll", dismiss);
  }, [anchor]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <>
    <button type="button" className="person-icon" aria-label={`View ${person.username}’s profile`} onPointerEnter={(event) => { if (event.pointerType === "mouse") peek(event.currentTarget); }} onPointerLeave={hide} onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) peek(event.currentTarget); }} onBlur={hide} onClick={() => { hide(); setOpen(true); }}><Avatar person={person} size={size} /></button>
    {anchor && !open && <HoverCard person={person} anchor={anchor} />}
    {open && <ProfileDialog person={person} onClose={() => setOpen(false)} />}
  </>;
}
