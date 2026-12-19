"use client";

import { useEffect, useRef, useState } from "react";
import { errorText, shrinkPhoto } from "./client";
import { DrawingPad, type DrawingHandle } from "./DrawingPad";
import { contentProblem, KINDS, type Kind } from "./rules";

const LABELS: Record<Kind, string> = { text: "Text", drawing: "Draw", photo: "Photo" };

/** Writes a post or a comment: text, or a drawing or photo with optional text. */
export function Composer({ limit, placeholder, action, onSend }: { limit: number; placeholder: string; action: string; onSend: (form: FormData) => Promise<void> }) {
  const pad = useRef<DrawingHandle>(null);
  const [kind, setKind] = useState<Kind>("text");
  const [body, setBody] = useState("");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const choose = async (file?: File) => {
    if (!file) return; setError("");
    try { const small = await shrinkPhoto(file, 1280); setPhoto({ file: small, url: URL.createObjectURL(small) }); } catch (reason) { setError(errorText(reason)); }
  };
  const send = async (event: React.FormEvent) => {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    try {
      const image = kind === "drawing" ? await pad.current?.toFile() : kind === "photo" ? photo?.file : null;
      const problem = contentProblem(kind, body.trim(), Boolean(image), limit);
      if (problem) throw new Error(problem);
      const form = new FormData(); form.set("kind", kind); form.set("body", body.trim());
      if (image) form.set("image", image);
      await onSend(form);
      setBody(""); setPhoto(null); setKind("text");
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  return <form className="composer" onSubmit={(event) => void send(event)}>
    <div className="aero-tabs" role="group" aria-label="What to share">{KINDS.map((value) => <button type="button" key={value} aria-pressed={kind === value} onClick={() => { setKind(value); setError(""); }}>{LABELS[value]}</button>)}</div>
    {kind === "drawing" && <DrawingPad ref={pad} />}
    {kind === "photo" && <label className="photo-drop">{photo ? <img src={photo.url} alt="The photo you chose" /> : <span>Choose a photo</span>}<input className="sr-only" type="file" accept="image/*" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} /></label>}
    <textarea value={body} onChange={(event) => setBody(event.target.value)} maxLength={limit} rows={kind === "text" ? 3 : 2} placeholder={kind === "text" ? placeholder : "Add some words (optional)"} aria-label={kind === "text" ? placeholder : "Caption"} />
    <div className="composer-foot"><p className="form-error" role="alert">{error}</p><small>{body.length} / {limit}</small><button className="aero-button" type="submit" disabled={busy}>{busy ? "Sending…" : action}</button></div>
  </form>;
}
