"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Password reset is unavailable until Supabase credentials are configured.");
      setLoading(false);
      return;
    }

    const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/auth/callback?next=/account`,
    });
    setLoading(false);

    if (resetErr) {
      setError(resetErr.message);
      return;
    }
    setMessage("If an account exists for that email, a reset link has been sent.");
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14 space-y-6">
      <div className="text-center space-y-1.5">
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">Reset password</h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Enter your email to receive a secure password reset link.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="surface-card rounded-2xl p-6 space-y-4">
        <label className="block space-y-1">
          <span className="text-xs font-medium">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-2.5 text-sm"
          />
        </label>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {message && <p className="text-xs text-emerald-700 dark:text-emerald-400">{message}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl brand-gradient py-2.5 text-sm font-semibold text-white cursor-pointer"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          Send Reset Link
        </button>

        <div className="text-center text-xs pt-1">
          <Link href="/auth/login" className="text-[#8A12DC] dark:text-[#F472C4] hover:underline">
            Back to Sign In
          </Link>
        </div>
      </form>
    </div>
  );
}
