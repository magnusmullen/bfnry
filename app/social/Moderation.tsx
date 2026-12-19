"use client";

import { useEffect, useState } from "react";
import { api, errorText, postJson, timeAgo, type Person } from "./client";
import { Modal } from "./Modal";
import { Avatar } from "./People";

export function ModerationDialog({ onClose }: { onClose: () => void }) {
  const [banned, setBanned] = useState<(Person & { bannedAt: number })[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ banned: (Person & { bannedAt: number })[] }>("/api/admin").then((next) => setBanned(next.banned), (reason) => setError(errorText(reason))); }, []);
  const unban = async (username: string) => {
    setError("");
    try { await postJson("/api/admin", { action: "unban", username }); setBanned((current) => current?.filter((person) => person.username !== username) ?? null); }
    catch (reason) { setError(errorText(reason)); }
  };
  return <Modal title="Banned accounts" onClose={onClose}>
    <p className="quiet">To ban someone, open their profile. Unbanning brings their posts and comments back.</p>
    <ul className="banned-list">{banned?.map((person) => <li key={person.username}><Avatar person={person} size={38} /><div><strong>{person.username}</strong><small>Banned {timeAgo(person.bannedAt)}</small></div><button className="aero-button soft" type="button" onClick={() => void unban(person.username)}>Unban</button></li>)}</ul>
    {banned?.length === 0 && <p className="quiet">Nobody’s banned.</p>}
    <p className="form-error" role="alert">{error}</p>
  </Modal>;
}
