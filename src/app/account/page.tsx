import Link from "next/link";
import { AccountDashboard } from "@/components/account/account-dashboard";
import { authPath } from "@/lib/auth/redirects";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import type { UserBusinessContext } from "@/lib/intelligence/types";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getCurrentUserProfile();
  if (!user) {
    return (
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-16">
        <h1 className="text-3xl font-semibold text-[#101828] dark:text-white">Account settings</h1>
        <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">Sign in to manage your account and the context used in your research.</p>
        <Link href={authPath("/auth/login", "/account")} className="inline-block rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white">
          Sign in
        </Link>
      </section>
    );
  }

  const db = createServiceRoleClient();
  const result = db
    ? await db.from("user_business_profiles")
        .select("business_description, target_audience, niche_interests, content_objectives")
        .eq("user_id", user.id)
        .maybeSingle()
    : null;
  const profile = result?.data;
  const context: UserBusinessContext | null = profile
    ? {
        businessDescription: profile.business_description,
        targetAudience: profile.target_audience,
        nicheInterests: profile.niche_interests,
        contentObjectives: profile.content_objectives,
      }
    : null;

  return (
    <AccountDashboard
      email={user.email}
      context={context}
      canEditContext={Boolean(result && !result.error)}
    />
  );
}
