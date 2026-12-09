"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Authentication is unavailable until Supabase credentials are configured.");
      setLoading(false);
      return;
    }

    const { error: authErr } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setLoading(false);

    if (authErr) {
      setError(authErr.message);
      return;
    }
    router.push("/account");
    router.refresh();
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
          Sign in to Legiit Intelligence
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Access saved searches, watchlists, scoped API tokens, and connected X analytics.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-6 space-y-4">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">Email</span>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-[#344054] dark:text-[#D0D5DD]">Password</span>
          <input
            id="login-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
          />
        </label>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <button
          type="submit"
          id="login-submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl brand-gradient py-2.5 text-sm font-semibold text-white cursor-pointer disabled:opacity-60"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Sign In
        </button>

        <div className="flex items-center justify-between text-xs text-[#475467] dark:text-[#98A2B3] pt-2">
          <Link href="/auth/reset-password" className="hover:underline">
            Forgot password?
          </Link>
          <Link href="/auth/signup" className="font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline">
            Create free account
          </Link>
        </div>
      </form>
    </div>
  );
}
