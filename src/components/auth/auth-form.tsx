"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { authCallbackUrl, authPath } from "@/lib/auth/redirects";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

import { authButton, authField, authLink } from "./styles";

type Mode = "login" | "signup" | "reset";

const submitLabels: Record<Mode, string> = {
  login: "Sign in",
  signup: "Create free account",
  reset: "Send reset link",
};

export function AuthForm({
  mode,
  destination,
  expiredLink = false,
  referralCode = "",
}: {
  mode: Mode;
  destination: string;
  expiredLink?: boolean;
  referralCode?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [canResend, setCanResend] = useState(false);

  const showResearch = () => {
    router.replace(destination);
    router.refresh();
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setCanResend(false);
    const supabase = createBrowserSupabaseClient();
    if (!supabase) {
      setError("Account access is unavailable right now. Please try again later.");
      return;
    }

    setPending(true);
    try {
      if (mode === "reset") {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: authCallbackUrl(window.location.origin, "recovery", destination),
        });
        if (resetError && resetError.code !== "user_not_found") {
          setError("We couldn’t request a reset link. Wait a moment and try again.");
          return;
        }
        setNotice("If this email has an account, you’ll receive a link to choose a new password. Check your spam folder if it doesn’t arrive.");
        return;
      }

      if (mode === "signup") {
        const { data, error: signupError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: authCallbackUrl(window.location.origin, "confirmation", destination),
            data: referralCode ? { referral_code: referralCode } : {},
          },
        });
        if (signupError) {
          setError(
            signupError.code === "weak_password"
              ? "Choose a stronger password and try again."
              : "We couldn’t create your account. If you’ve signed up before, try signing in.",
          );
          return;
        }
        if (data.session) {
          showResearch();
          return;
        }
        setNotice("Check your email for a confirmation link. Once you confirm, you can return to your research.");
        setCanResend(true);
        return;
      }

      const { error: loginError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (loginError) {
        const unconfirmed = loginError.code === "email_not_confirmed";
        setCanResend(unconfirmed);
        setError(
          unconfirmed
            ? "Confirm your email address before signing in."
            : loginError.code === "invalid_credentials"
              ? "That email and password didn’t match."
              : "We couldn’t sign you in right now. Please try again.",
        );
        return;
      }
      showResearch();
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function resendConfirmation() {
    const supabase = createBrowserSupabaseClient();
    if (!supabase) return;

    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: authCallbackUrl(window.location.origin, "confirmation", destination),
        },
      });
      if (resendError && resendError.code !== "user_not_found") {
        setError("We couldn’t resend the link. Wait a moment and try again.");
      } else {
        setNotice("If your account still needs confirmation, check your inbox or spam folder for a new link.");
      }
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface-card space-y-4 rounded-2xl p-6">
      {expiredLink && (
        <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">
          {mode === "reset"
            ? "That link expired or couldn’t be verified. Request a fresh reset link below."
            : "That confirmation link expired or couldn’t be verified. Try signing in to check your account status."}
        </p>
      )}

      <label className="block space-y-1.5 text-sm font-medium">
        <span>Email address</span>
        <input
          id={`${mode}-email`}
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setCanResend(false);
          }}
          className={authField}
        />
      </label>

      {mode !== "reset" && (
        <label className="block space-y-1.5 text-sm font-medium">
          <span>Password</span>
          <input
            id={`${mode}-password`}
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 8 : undefined}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={authField}
          />
          {mode === "signup" && <span className="text-xs text-[#475467] dark:text-[#D0D5DD]">Use at least 8 characters.</span>}
        </label>
      )}

      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="text-sm text-[#344054] dark:text-[#D0D5DD]">{notice}</p>}

      {canResend && (
        <button type="button" disabled={pending} onClick={resendConfirmation} className={`${authLink} text-sm`}>
          Resend confirmation email
        </button>
      )}

      <button type="submit" id={`${mode}-submit`} disabled={pending} className={authButton}>
        {pending ? "Please wait…" : submitLabels[mode]}
      </button>

      {mode === "login" && (
        <div className="flex flex-wrap justify-between gap-3 text-sm">
          <Link href={authPath("/auth/reset-password", destination)} className={authLink}>Forgot password?</Link>
          <Link href={authPath("/auth/signup", destination)} className={authLink}>Create an account</Link>
        </div>
      )}
      {mode === "signup" && (
        <>
          <p className="text-xs leading-relaxed text-[#475467] dark:text-[#D0D5DD]">
            By signing up, you agree to the <Link href="/terms" className={authLink}>Terms</Link>{" "}
            and <Link href="/privacy" className={authLink}>Privacy Policy</Link>.
          </p>
          <Link href={authPath("/auth/login", destination)} className={`${authLink} text-sm`}>Already have an account? Sign in</Link>
        </>
      )}
      {mode === "reset" && (
        <Link href={authPath("/auth/login", destination)} className={`${authLink} text-sm`}>Back to sign in</Link>
      )}
    </form>
  );
}
