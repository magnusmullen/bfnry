"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountControl, AuthDialog } from "./AccountControl";
import { api, errorText, imageUrl, postJson, timeAgo, type Entry, type Me, type Post } from "./client";
import { Composer } from "./Composer";
import { PersonIcon } from "./People";
import { COMMENT_LIMIT, POST_LIMIT, REACTIONS, type Reaction } from "./rules";

const FACES: Record<Reaction, string> = { cheeky: "😜", sneaky: "🦝", freaky: "👽", creepy: "🕷️" };

function DeleteButton({ what, onDelete }: { what: string; onDelete: () => Promise<void> }) {
  const [state, setState] = useState<"idle" | "sure" | "busy" | "failed">("idle");
  if (state === "idle" || state === "failed") return <button className="text-button" type="button" aria-label={`Delete ${what}`} onClick={() => setState("sure")}>{state === "failed" ? "Couldn’t delete. Retry?" : "Delete"}</button>;
  return <span className="delete-confirm"><button className="text-button danger" type="button" disabled={state === "busy"} onClick={() => { setState("busy"); onDelete().catch(() => setState("failed")); }}>Delete forever</button><button className="text-button" type="button" disabled={state === "busy"} onClick={() => setState("idle")}>Keep</button></span>;
}

function EntryBody({ entry }: { entry: Entry }) {
  return <>{entry.image && <img className="entry-image" src={imageUrl(entry.image)} alt={`${entry.kind === "drawing" ? "Drawing" : "Photo"} by ${entry.author.username}`} loading="lazy" />}{entry.body && <p className="entry-text">{entry.body}</p>}</>;
}

function Comments({ postId, me, onCount, onSignIn }: { postId: number; me: Me | null; onCount: (change: number) => void; onSignIn: () => void }) {
  const [comments, setComments] = useState<Entry[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { api<{ comments: Entry[] }>(`/api/comments?post=${postId}`).then((next) => setComments(next.comments), (reason) => setError(errorText(reason))); }, [postId]);
  const send = async (form: FormData) => {
    form.set("postId", String(postId));
    const { comment } = await api<{ comment: Entry }>("/api/comments", { method: "POST", body: form });
    setComments((current) => [...current ?? [], comment]); onCount(1);
  };
  const remove = async (id: number) => {
    await api(`/api/comments?id=${id}`, { method: "DELETE" });
    setComments((current) => current?.filter((comment) => comment.id !== id) ?? null); onCount(-1);
  };
  return <div className="comments">
    {error ? <p className="quiet">{error}</p> : !comments ? <p className="quiet">Loading comments…</p> : !comments.length && <p className="quiet">No comments yet.</p>}
    {comments?.map((comment) => <article className="comment" key={comment.id}><PersonIcon person={comment.author} size={32} /><div><header><strong>{comment.author.username}</strong><time>{timeAgo(comment.createdAt)}</time>{comment.canDelete && <DeleteButton what="comment" onDelete={() => remove(comment.id)} />}</header><EntryBody entry={comment} /></div></article>)}
    {me ? <Composer limit={COMMENT_LIMIT} placeholder="Say something back" action="Comment" onSend={send} /> : <button className="aero-button soft" type="button" onClick={onSignIn}>Sign in to comment</button>}
  </div>;
}

function PostCard({ post, me, onChange, onDelete, onSignIn }: { post: Post; me: Me | null; onChange: (change: (post: Post) => Post) => void; onDelete: () => Promise<void>; onSignIn: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const react = async (kind: Reaction) => {
    if (!me) { onSignIn(); return; }
    setBusy(true); setError("");
    try { const next = await postJson<Pick<Post, "reactions" | "mine">>("/api/reactions", { postId: post.id, kind: post.mine === kind ? null : kind }); onChange((current) => ({ ...current, ...next })); }
    catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  return <article className="post-card">
    <header><PersonIcon person={post.author} size={46} /><div><strong>{post.author.username}</strong><time>{timeAgo(post.createdAt)}</time></div>{post.canDelete && <DeleteButton what="post" onDelete={onDelete} />}</header>
    <EntryBody entry={post} />
    <div className="post-actions">{REACTIONS.map((kind) => <button type="button" className={`reaction ${kind}`} key={kind} aria-pressed={post.mine === kind} disabled={busy} onClick={() => void react(kind)}><span aria-hidden="true">{FACES[kind]}</span>{kind[0].toUpperCase() + kind.slice(1)}<b>{post.reactions[kind]}</b></button>)}
      <button type="button" className="reaction comment-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>Comments<b>{post.comments}</b></button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {open && <Comments postId={post.id} me={me} onSignIn={onSignIn} onCount={(change) => onChange((current) => ({ ...current, comments: current.comments + change }))} />}
  </article>;
}

export function Pulse() {
  const [account, setAccount] = useState<{ balance: number; account: Me | null } | null>(null);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const me = account?.account ?? null;
  const load = async (before?: number) => {
    try {
      const next = await api<{ posts: Post[]; more: boolean }>(`/api/posts${before ? `?before=${before}` : ""}`);
      setPosts((current) => before ? [...current ?? [], ...next.posts] : next.posts); setMore(next.more); setError("");
    } catch (reason) { setError(errorText(reason)); }
  };
  useEffect(() => {
    api<{ balance: number; account: Me | null }>("/api/account").then(setAccount, () => setError("Couldn’t load your account."));
    api<{ posts: Post[]; more: boolean }>("/api/posts").then((next) => { setPosts(next.posts); setMore(next.more); }, (reason) => setError(errorText(reason)));
  }, []);
  const share = async (form: FormData) => {
    const { post } = await api<{ post: Post }>("/api/posts", { method: "POST", body: form });
    setPosts((current) => [post, ...current ?? []]);
  };
  const remove = async (id: number) => {
    await api(`/api/posts?id=${id}`, { method: "DELETE" });
    setPosts((current) => current?.filter((post) => post.id !== id) ?? null);
  };
  const signIn = () => setAuthOpen(true);

  return <main className="site-shell pulse-shell">
    <div className="ambient" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    <header className="nav-shell"><Link className="brand" href="/" aria-label="BFNRY home"><span className="brand-mark"><b /></span><span><strong>BFNRY</strong><small>Whimsy online</small></span></Link><nav aria-label="Primary navigation"><Link href="/#play">Play</Link><Link className="active" href="/pulse" aria-current="page">Pulse</Link><Link href="/skins">Skins</Link><Link href="/textures">Textures</Link><Link href="/#about">About</Link></nav></header>
    <aside className="status-dock"><div className="player-pill"><strong>{account ? `${account.balance.toLocaleString()} Suds` : "—"}</strong>{account && <AccountControl me={me} />}</div></aside>
    <section className="pulse-hero"><h1>the <em>pulse</em></h1><p>What the buffoons are up to.</p></section>
    <div className="feed">
      {account && (me ? <section className="composer-card" aria-label="New post"><Composer limit={POST_LIMIT} placeholder="What’s the buffoonery?" action="Post" onSend={share} /></section>
        : <section className="composer-card join-card"><div><h2>Got something to share?</h2><p>Pick a username and password, and you’re in.</p></div><button className="aero-button" type="button" onClick={signIn}>Join in</button></section>)}
      {error && <p className="feed-note" role="alert">{error} <button className="text-button" type="button" onClick={() => void load()}>Try again</button></p>}
      {!posts && !error && <p className="feed-note">Finding the pulse…</p>}
      {posts?.length === 0 && <p className="feed-note">It’s quiet in here. Be the first to post.</p>}
      {posts?.map((post) => <PostCard key={post.id} post={post} me={me} onSignIn={signIn} onDelete={() => remove(post.id)} onChange={(change) => setPosts((current) => current?.map((item) => item.id === post.id ? change(item) : item) ?? null)} />)}
      {more && posts && <button className="aero-button soft load-more" type="button" disabled={loadingMore} onClick={() => { setLoadingMore(true); void load(posts[posts.length - 1].id).finally(() => setLoadingMore(false)); }}>{loadingMore ? "Loading…" : "Older posts"}</button>}
    </div>
    {authOpen && <AuthDialog onClose={() => setAuthOpen(false)} />}
  </main>;
}
