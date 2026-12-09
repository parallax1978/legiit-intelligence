"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

function SignupForm() {
  const searchParams = useSearchParams();
  const initialRef = searchParams.get("ref") ?? "";

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [referralCode, setReferralCode] = useState(initialRef);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Registration is unavailable until Supabase credentials are configured.");
      setLoading(false);
      return;
    }

    const { error: signUpErr } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/callback`,
        data: {
          display_name: displayName.trim(),
          referral_code: referralCode.trim().toUpperCase(),
        },
      },
    });
    setLoading(false);

    if (signUpErr) {
      setError(signUpErr.message);
      return;
    }
    setSuccess(
      "Account created! Check your email to confirm your address, then sign in."
    );
  };

  return (
    <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-6 space-y-4">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">Name</span>
        <input
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          placeholder="Your name"
          className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">Email</span>
        <input
          id="signup-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">
          Password (min 8 characters)
        </span>
        <input
          id="signup-password"
          type="password"
          minLength={8}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">
          Referral Code (optional — adds +25 daily search allowance)
        </span>
        <input
          type="text"
          value={referralCode}
          onChange={(e) => setReferralCode(e.target.value)}
          placeholder="LIXXXXXXXX"
          className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm uppercase"
        />
      </label>

      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {success && <p className="text-xs text-emerald-700 dark:text-emerald-400">{success}</p>}

      <button
        type="submit"
        id="signup-submit"
        disabled={loading}
        className="w-full inline-flex items-center justify-center gap-2 rounded-xl brand-gradient py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" />}
        Create Free Account
      </button>

      <p className="text-[11px] text-[#667085] dark:text-[#98A2B3] leading-relaxed">
        No credit card required. By signing up you agree to our{" "}
        <Link href="/terms" className="underline">Terms</Link> and{" "}
        <Link href="/privacy" className="underline">Privacy Policy</Link>.
      </p>
    </form>
  );
}

export default function SignupPage() {
  return (
    <div className="mx-auto max-w-md px-4 py-14 space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
          Create your free account
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Unlock saved searches, opt-in alerts, bookmarks, watchlists, and API/MCP tokens.
        </p>
      </div>
      <Suspense fallback={<div className="surface-card rounded-2xl p-6 text-sm">Loading...</div>}>
        <SignupForm />
      </Suspense>
    </div>
  );
}
