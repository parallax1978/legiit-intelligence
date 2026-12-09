"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authField, authLink } from "@/components/auth/styles";
import { authPath } from "@/lib/auth/redirects";
import type { UserBusinessContext } from "@/lib/intelligence/types";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

const contextFields = [
  { key: "businessDescription", label: "Your business or work", max: 600 },
  { key: "targetAudience", label: "Who you want to reach", max: 400 },
  { key: "nicheInterests", label: "Topics you care about", max: 400 },
  { key: "contentObjectives", label: "What you want your content to do", max: 400 },
] as const;

export function AccountDashboard({
  email,
  context,
  canEditContext,
}: {
  email: string;
  context: UserBusinessContext | null;
  canEditContext: boolean;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function saveContext(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const body = Object.fromEntries(contextFields.map(({ key }) => [key, fields.get(key)]));
    setSaving(true);
    setProfileNotice(null);
    try {
      const response = await fetch("/api/intelligence/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setProfileNotice(
        response.ok
          ? { text: "Research preferences saved.", error: false }
          : { text: "Couldn’t save your research preferences. Try again.", error: true },
      );
    } catch {
      setProfileNotice({ text: "Couldn’t save your research preferences. Try again.", error: true });
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    setAccountNotice(null);
    try {
      const client = createBrowserSupabaseClient();
      if (!client) throw new Error();
      const { error } = await client.auth.signOut();
      if (error) throw error;
      router.replace("/");
      router.refresh();
    } catch {
      setAccountNotice("Couldn’t sign you out. Try again.");
    } finally {
      setSigningOut(false);
    }
  }

  async function deleteAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setDeleting(true);
    setAccountNotice(null);

    try {
      const response = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmEmail: String(fields.get("confirm-email") ?? "").trim() }),
      });
      if (!response.ok) {
        const body = await response.json();
        setAccountNotice(body.error ?? "Couldn’t delete your account. Try again.");
        return;
      }

      await createBrowserSupabaseClient()?.auth.signOut({ scope: "local" }).catch(() => undefined);
      router.replace("/");
      router.refresh();
    } catch {
      setAccountNotice("Couldn’t delete your account. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[#101828] dark:text-white">Account settings</h1>
          <p className="mt-1 text-sm text-[#475467] dark:text-[#D0D5DD]">{email}</p>
        </div>
        <button type="button" onClick={signOut} disabled={signingOut} className={`${authLink} text-sm`}>
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </header>

      <section className="surface-card space-y-4 rounded-2xl p-6">
        <div className="space-y-1.5">
          <h2 className="text-lg font-semibold">Research preferences</h2>
          <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">
            Add optional context for future questions. You can adjust it for individual research requests.
          </p>
        </div>
        {canEditContext ? (
          <form onSubmit={saveContext} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {contextFields.map(({ key, label, max }) => (
                <label key={key} className="block space-y-1.5 text-sm font-medium">
                  <span>{label}</span>
                  <textarea name={key} rows={2} maxLength={max} defaultValue={context?.[key] ?? ""} className={authField} />
                </label>
              ))}
            </div>
            {profileNotice && (
              <p role={profileNotice.error ? "alert" : "status"} className={profileNotice.error ? "text-sm text-red-700 dark:text-red-300" : "text-sm"}>
                {profileNotice.text}
              </p>
            )}
            <button type="submit" disabled={saving} className="rounded-xl brand-gradient px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
              {saving ? "Saving…" : "Save preferences"}
            </button>
          </form>
        ) : (
          <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">Preferences aren’t available right now. You can still add context to a research question.</p>
        )}
      </section>

      <nav aria-label="Account links" className="flex flex-wrap gap-x-5 gap-y-3 text-sm">
        <Link href="/saved" className={authLink}>Your research</Link>
        <Link href={authPath("/auth/reset-password", "/account")} className={authLink}>Reset password</Link>
        <Link href="/account/tokens" className={authLink}>Developer tokens</Link>
      </nav>

      {accountNotice && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{accountNotice}</p>}

      <details className="rounded-2xl border border-[#EAECF0] p-6 dark:border-[#344054]">
        <summary className="cursor-pointer text-sm font-semibold text-red-700 dark:text-red-300">Delete account</summary>
        <p className="mt-3 text-sm text-[#475467] dark:text-[#D0D5DD]">
          Permanently remove your account and its research, preferences, and saved items.
        </p>
        <form onSubmit={deleteAccount} className="mt-4 space-y-3">
          <label className="block space-y-1.5 text-sm font-medium">
            <span>Confirm your account email</span>
            <input type="email" name="confirm-email" autoComplete="email" required className={authField} />
          </label>
          <button type="submit" disabled={deleting} className="rounded-xl bg-red-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60">
            {deleting ? "Deleting…" : "Permanently delete account"}
          </button>
        </form>
      </details>
    </div>
  );
}
