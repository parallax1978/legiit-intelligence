"use client";

import { useState, type FormEvent } from "react";
import { authField, authLink } from "@/components/auth/styles";

interface Token {
  id: string;
  name: string;
  token_prefix: string;
  scopes: string[];
  revoked_at: string | null;
}

export function TokenManager({ initialTokens }: { initialTokens: Token[] }) {
  const [tokens, setTokens] = useState(initialTokens);
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function createToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (name.length < 2) {
      setError("Use at least two characters for the token name.");
      return;
    }

    setPending(true);
    setError(null);
    setCreatedToken(null);
    try {
      const response = await fetch("/api/account/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (!response.ok) throw new Error();
      const data = await response.json() as { token: Omit<Token, "revoked_at">; plaintextToken: string };
      setTokens((previous) => [{ ...data.token, revoked_at: null }, ...previous]);
      setCreatedToken(data.plaintextToken);
      form.reset();
    } catch {
      setError("Couldn’t create the token. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function revokeToken(id: string) {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/account/tokens?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) throw new Error();
      setTokens((previous) => previous.map((token) => token.id === id ? { ...token, revoked_at: new Date().toISOString() } : token));
      setCreatedToken(null);
    } catch {
      setError("Couldn’t revoke the token. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="surface-card space-y-5 rounded-2xl p-6">
      <form onSubmit={createToken} className="space-y-2">
        <label className="block space-y-1.5 text-sm font-medium">
          <span>New token name</span>
          <input name="name" type="text" minLength={2} maxLength={80} required className={authField} />
        </label>
        <button type="submit" disabled={pending} className={`${authLink} text-sm`}>Create token</button>
      </form>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {createdToken && (
        <div role="status" className="space-y-1 rounded-lg bg-[#F9F5FF] p-3 text-sm dark:bg-[#231331]">
          <p>Copy this token now. This is the only time it’s shown.</p>
          <code className="block break-all">{createdToken}</code>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="divide-y divide-[#EAECF0] dark:divide-[#344054]">
          {tokens.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <div>
                <p className="font-medium">{token.name}</p>
                <p className="text-xs text-[#475467] dark:text-[#D0D5DD]">{token.token_prefix}… · {token.scopes.join(", ")}</p>
              </div>
              {token.revoked_at ? <span>Revoked</span> : (
                <button type="button" disabled={pending} onClick={() => revokeToken(token.id)} className="text-red-700 hover:underline dark:text-red-300">
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
