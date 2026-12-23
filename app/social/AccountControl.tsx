"use client";

import { useEffect, useRef, useState } from "react";
import { AccountsDialog } from "./Accounts";
import { api, errorText, postJson, shrinkPhoto, type Me } from "./client";
import { DrawingPad, type DrawingHandle } from "./DrawingPad";
import { Modal } from "./Modal";
import { ModerationDialog } from "./Moderation";
import { Avatar, ProfileDialog } from "./People";
import { BIO_LIMIT, PASSWORD_MIN } from "./rules";

export function AuthDialog({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<"signup" | "login">("signup");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try { await postJson("/api/auth", { action: mode, username: form.get("username"), password: form.get("password") }); window.location.reload(); }
    catch (reason) { setError(errorText(reason)); setBusy(false); }
  };
  return <Modal title={mode === "signup" ? "Join the buffoonery" : "Welcome back"} onClose={onClose}>
    <div className="aero-tabs" role="group" aria-label="Account"><button type="button" aria-pressed={mode === "signup"} onClick={() => { setMode("signup"); setError(""); }}>New account</button><button type="button" aria-pressed={mode === "login"} onClick={() => { setMode("login"); setError(""); }}>Log in</button></div>
    <form className="aero-form" onSubmit={(event) => void submit(event)}>
      <label>Username<input name="username" required minLength={mode === "signup" ? 3 : 1} maxLength={20} autoComplete="username" autoCapitalize="none" spellCheck={false} /></label>
      <label>Password<input name="password" type="password" required minLength={mode === "signup" ? PASSWORD_MIN : 1} maxLength={128} autoComplete={mode === "signup" ? "new-password" : "current-password"} /></label>
      {mode === "signup" && <p className="quiet">No email needed, and your current Suds come with you. Save your password somewhere safe: if you forget it, only an admin can reset it.</p>}
      <p className="form-error" role="alert">{error}</p>
      <button className="aero-button" type="submit" disabled={busy}>{busy ? "One sec…" : mode === "signup" ? "Create account" : "Log in"}</button>
    </form>
  </Modal>;
}

function EditProfile({ me, onClose }: { me: Me; onClose: () => void }) {
  const pad = useRef<DrawingHandle>(null);
  const [bio, setBio] = useState(me.bio);
  const [source, setSource] = useState<"keep" | "photo" | "draw">("keep");
  const [photo, setPhoto] = useState<{ file: File; url: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo.url); }, [photo]);
  const choose = async (file?: File) => {
    if (!file) return; setError("");
    try { const small = await shrinkPhoto(file, 320, true); setPhoto({ file: small, url: URL.createObjectURL(small) }); setSource("photo"); } catch (reason) { setError(errorText(reason)); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const form = new FormData(); form.set("bio", bio);
      const drawing = source === "draw" ? await pad.current?.toFile() : null;
      const image = source === "photo" ? photo?.file : drawing;
      if (image) form.set("image", image);
      await api("/api/profile", { method: "POST", body: form }); window.location.reload();
    } catch (reason) { setError(errorText(reason)); setBusy(false); }
  };
  return <Modal title="Edit profile" onClose={onClose}>
    <form className="aero-form" onSubmit={(event) => void save(event)}>
      <div className="avatar-editor">{source === "photo" && photo ? <span className="avatar" style={{ width: 84, height: 84 }}><img src={photo.url} alt="Your new picture" /></span> : <Avatar person={me} size={84} />}
        <div><label className="aero-button soft">Upload a photo<input className="sr-only" type="file" accept="image/*" onChange={(event) => { void choose(event.target.files?.[0]); event.target.value = ""; }} /></label><button className="aero-button soft" type="button" onClick={() => setSource(source === "draw" ? "keep" : "draw")}>{source === "draw" ? "Never mind" : "Draw one"}</button></div></div>
      {source === "draw" && <div className="avatar-drawing"><DrawingPad ref={pad} width={400} height={400} /></div>}
      <label>Bio<textarea value={bio} onChange={(event) => setBio(event.target.value)} maxLength={BIO_LIMIT} rows={3} placeholder="Tell the buffoons about yourself" /></label>
      <p className="form-error" role="alert">{error}</p>
      <button className="aero-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
    </form>
  </Modal>;
}

function ChangePassword({ me, onClose }: { me: Me; onClose: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    if (form.get("new") !== form.get("again")) { setError("Those new passwords don’t match."); return; }
    setBusy(true);
    try { await postJson("/api/auth", { action: "change-password", password: form.get("current"), newPassword: form.get("new") }); setDone(true); }
    catch (reason) { setError(errorText(reason)); setBusy(false); }
  };
  return <Modal title="Change password" onClose={onClose}>
    {done ? <div className="new-password"><p role="status">All fresh! Your new password is set, and you’re signed out everywhere but here.</p><button className="aero-button" type="button" onClick={onClose}>Done</button></div>
      : <form className="aero-form" onSubmit={(event) => void save(event)}>
        <span className="sr-only" aria-hidden="true"><input name="username" value={me.username} autoComplete="username" readOnly tabIndex={-1} /></span>
        <label>Current password<input name="current" type="password" required maxLength={128} autoComplete="current-password" /></label>
        <label>New password<input name="new" type="password" required minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" /></label>
        <label>New password again<input name="again" type="password" required minLength={PASSWORD_MIN} maxLength={128} autoComplete="new-password" /></label>
        <p className="quiet">You’ll stay signed in here and be signed out everywhere else.</p>
        <p className="form-error" role="alert">{error}</p>
        <button className="aero-button" type="submit" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
      </form>}
  </Modal>;
}

/** The sign-in button, or the signed-in person's picture and profile. */
export function AccountControl({ me }: { me: Me | null }) {
  const [open, setOpen] = useState<"auth" | "profile" | "edit" | "password" | "accounts" | "moderation" | null>(null);
  const [error, setError] = useState("");
  const close = () => setOpen(null);
  const logOut = async () => { setError(""); try { await postJson("/api/auth", { action: "logout" }); window.location.reload(); } catch (reason) { setError(errorText(reason)); } };
  return <>
    {me ? <button className="person-icon" type="button" onClick={() => setOpen("profile")} aria-label="Your profile"><Avatar person={me} size={36} /></button>
      : <button className="sign-in-button" type="button" onClick={() => setOpen("auth")}>Sign in</button>}
    {open === "auth" && <AuthDialog onClose={close} />}
    {open === "profile" && me && <ProfileDialog person={me} onClose={close}><p className="form-error" role="alert">{error}</p><div className="profile-actions"><button className="aero-button" type="button" onClick={() => setOpen("edit")}>Edit profile</button><button className="aero-button soft" type="button" onClick={() => setOpen("password")}>Change password</button>{me.admin && <><button className="aero-button soft" type="button" onClick={() => setOpen("accounts")}>Accounts</button><button className="aero-button soft" type="button" onClick={() => setOpen("moderation")}>Banned accounts</button></>}<button className="aero-button soft" type="button" onClick={() => void logOut()}>Log out</button></div></ProfileDialog>}
    {open === "accounts" && me?.admin && <AccountsDialog onClose={close} />}
    {open === "moderation" && <ModerationDialog onClose={close} />}
    {open === "password" && me && <ChangePassword me={me} onClose={close} />}
    {open === "edit" && me && <EditProfile me={me} onClose={close} />}
  </>;
}
