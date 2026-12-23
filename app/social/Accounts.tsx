"use client";

import { useEffect, useState } from "react";
import { api, errorText, postJson, type AdminAccount } from "./client";
import { Modal } from "./Modal";
import { Avatar } from "./People";

type AccountPage = { accounts: AdminAccount[]; total: number; page: number; pages: number };
type NewPassword = { username: string; password: string };

function AccountRow({ account, onReset }: { account: AdminAccount; onReset: (result: NewPassword) => void }) {
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const reset = async () => {
    setBusy(true); setError("");
    try { onReset(await postJson<NewPassword>("/api/admin/accounts", { action: "reset-password", username: account.username })); }
    catch (reason) { setError(errorText(reason)); setBusy(false); }
  };
  return <li>
    <Avatar person={account} />
    <div className="account-who"><div><strong>{account.username}</strong>{account.admin && <span className="account-badge">Admin</span>}{account.banned && <span className="account-badge banned">Banned</span>}</div><small>Joined {new Date(account.joined).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</small></div>
    <span className="account-suds">{account.balance.toLocaleString()} Suds</span>
    <div className="account-action">{!account.admin && !sure && <button className="text-button" type="button" aria-label={`Reset ${account.username}’s password`} onClick={() => setSure(true)}>Reset password</button>}</div>
    {sure && <div className="ban-confirm"><p>Reset {account.username}’s password? Their old one stops working and they’ll be signed out everywhere. You’ll get a new password to pass on.</p><button className="aero-button danger" type="button" disabled={busy} onClick={() => void reset()}>{busy ? "Resetting…" : "Reset password"}</button><button className="aero-button soft" type="button" disabled={busy} onClick={() => { setSure(false); setError(""); }}>Cancel</button><p className="form-error" role="alert">{error}</p></div>}
  </li>;
}

function PasswordResult({ result, onDone }: { result: NewPassword; onDone: () => void }) {
  const [copied, setCopied] = useState("");
  const copy = async () => { try { await navigator.clipboard.writeText(result.password); setCopied("Copied!"); } catch { setCopied("Couldn’t copy. Select it instead."); } };
  return <div className="new-password">
    <p role="status">{result.username} has a new password and is signed out everywhere.</p>
    <code>{result.password}</code>
    <p className="quiet">This is the only time you’ll see it, so copy it before you leave. Send it to {result.username} privately. They can change it from their profile.</p>
    <div className="profile-actions"><button className="aero-button" type="button" onClick={() => void copy()}>Copy password</button><button className="aero-button soft" type="button" onClick={onDone}>Done</button></div>
    <p className="quiet" aria-live="polite">{copied}</p>
  </div>;
}

/** Every account, for admins. The server checks for admin again on each request. */
export function AccountsDialog({ onClose }: { onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const [loaded, setLoaded] = useState<{ query: typeof query; data?: AccountPage; error?: string } | null>(null);
  const [result, setResult] = useState<NewPassword | null>(null);
  useEffect(() => {
    let current = true;
    api<AccountPage>(`/api/admin/accounts?q=${encodeURIComponent(query.search)}&page=${query.page}`).then(
      (data) => { if (current) setLoaded({ query, data }); },
      (reason) => { if (current) setLoaded((before) => ({ query, data: before?.data, error: errorText(reason) })); });
    return () => { current = false; };
  }, [query]);
  const busy = loaded?.query !== query;
  const data = loaded?.data;
  const go = (page: number) => setQuery({ search: query.search, page });
  if (result) return <Modal title="New password" onClose={onClose}><PasswordResult result={result} onDone={() => setResult(null)} /></Modal>;
  return <Modal title="Accounts" wide onClose={onClose}>
    <p className="quiet">{data ? `${data.total.toLocaleString()} ${query.search ? "found" : data.total === 1 ? "account" : "accounts"}, newest first.` : "Rounding up the buffoons…"} Admins’ passwords can’t be reset here.</p>
    <form className="account-search" role="search" onSubmit={(event) => { event.preventDefault(); setQuery({ search: typed.trim(), page: 1 }); }}>
      <input type="search" value={typed} onChange={(event) => { setTyped(event.target.value); if (!event.target.value) setQuery({ search: "", page: 1 }); }} maxLength={20} placeholder="Search usernames" aria-label="Search usernames" autoCapitalize="none" autoComplete="off" spellCheck={false} />
      <button className="aero-button" type="submit">Search</button>
    </form>
    <p className="form-error" role="alert">{!busy && loaded?.error}</p>
    <ul className="account-list" aria-busy={busy}>{data?.accounts.map((account) => <AccountRow key={account.username} account={account} onReset={setResult} />)}</ul>
    {data?.accounts.length === 0 && <p className="quiet">No buffoons by that name.</p>}
    {data && data.pages > 1 && <div className="account-pages"><button className="aero-button soft" type="button" disabled={busy || data.page <= 1} onClick={() => go(data.page - 1)}>Back</button><span className="quiet">Page {data.page} of {data.pages}</span><button className="aero-button soft" type="button" disabled={busy || data.page >= data.pages} onClick={() => go(data.page + 1)}>Next</button></div>}
  </Modal>;
}
