import type { Metadata } from "next";
import Link from "next/link";
import { Gift } from "lucide-react";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getAppUrl } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Referral Research Allowances",
  description:
    "Invite fellow creators and marketers to unlock higher free research allowances on Legiit Intelligence.",
};

export default async function ReferralsPage() {
  const user = await getCurrentUserProfile();
  const appUrl = getAppUrl();

  let referralCount = 0;
  if (user) {
    const db = createServiceRoleClient();
    if (db) {
      const { count } = await db
        .from("referrals")
        .select("id", { count: "exact", head: true })
        .eq("referrer_user_id", user.id);
      referralCount = count ?? 0;
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 space-y-6">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8A12DC] dark:text-[#F472C4]">
          <Gift className="h-4 w-4" /> Free Research Allowances
        </div>
        <h1 className="text-3xl font-bold text-[#101828] dark:text-white">
          Referral Attribution
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Legiit Intelligence is free to use with no paid tiers. Each teammate who joins with
          your referral link adds +25 daily search allowance bonus for both of you.
        </p>
      </div>

      {user ? (
        <div className="surface-card rounded-2xl p-6 space-y-5">
          <div>
            <div className="text-xs uppercase tracking-wider text-[#667085]">
              Your Referral Link
            </div>
            <div className="mt-1.5 rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] border border-[#E4E7EC] dark:border-[#2B3648] px-4 py-3 font-mono text-xs break-all">
              {`${appUrl}/auth/signup?ref=${encodeURIComponent(user.referral_code)}`}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 tabular-nums">
            <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
              <div className="text-xs text-[#667085]">Referral Code</div>
              <div className="mt-1 text-lg font-bold">{user.referral_code}</div>
            </div>
            <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
              <div className="text-xs text-[#667085]">Attributed Signups</div>
              <div className="mt-1 text-lg font-bold">{referralCount}</div>
            </div>
            <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4">
              <div className="text-xs text-[#667085]">Bonus Daily Allowance</div>
              <div className="mt-1 text-lg font-bold">+{user.research_allowance_bonus}</div>
            </div>
          </div>
        </div>
      ) : (
        <div className="surface-card rounded-2xl p-6 space-y-4">
          <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">
            Sign in or create a free account to get your personal referral link and track
            attributed research allowances.
          </p>
          <div className="flex gap-3">
            <Link
              href="/auth/signup"
              className="rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white"
            >
              Create Free Account
            </Link>
            <Link
              href="/auth/login"
              className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] px-5 py-2.5 text-sm font-medium"
            >
              Sign In
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
