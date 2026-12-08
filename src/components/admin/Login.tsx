"use client";

import { useState } from "react";

export function Login() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel adm-login"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const password = String(new FormData(e.currentTarget).get("password") ?? "");
        const res = await fetch("/api/admin/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
        if (res.ok) window.location.reload();
        else {
          setError((await res.json().catch(() => ({}))).error ?? "Sign-in failed.");
          setBusy(false);
        }
      }}
    >
      <h1>Staff sign-in</h1>
      {error && <p className="alert alert--error" role="alert">{error}</p>}
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" name="password" type="password" autoComplete="current-password" required autoFocus /></div>
      <button className="btn btn--dark btn--block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
