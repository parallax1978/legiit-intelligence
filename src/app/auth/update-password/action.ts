"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authPath, RECOVERY_COOKIE, RECOVERY_PATH, researchDestination } from "@/lib/auth/redirects";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function updatePassword(_previous: string | null, form: FormData): Promise<string | null> {
  const next = form.get("next");
  const destination = researchDestination(typeof next === "string" ? next : null);
  const jar = await cookies();
  const supabase = await createServerSupabaseClient();
  const result = await supabase?.auth.getUser();
  const userId = result?.data.user?.id;
  if (!supabase || !userId || jar.get(RECOVERY_COOKIE)?.value !== userId) {
    redirect(authPath("/auth/reset-password", destination, { error: "expired-link" }));
  }

  const password = form.get("password");
  if (typeof password !== "string" || password.length < 8) return "Use at least 8 characters.";
  if (password !== form.get("confirmation")) return "Enter the same password in both fields.";

  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    if (error.code === "same_password") return "Choose a password you haven’t just used.";
    if (error.code === "weak_password") return "Choose a stronger password and try again.";
    return "We couldn’t update your password. Try again or request a new link.";
  }

  jar.set(RECOVERY_COOKIE, "", { path: RECOVERY_PATH, maxAge: 0, httpOnly: true, sameSite: "lax" });
  redirect(destination);
}
