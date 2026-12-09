import Link from "next/link";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { getRuntimeCapabilities } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { AccountDashboard } from "@/components/account/account-dashboard";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await getCurrentUserProfile();
  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
          Sign in to manage your account
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Track your own public X handle via xAI Grok <code>x_search</code>, manage scoped REST/MCP
          tokens, and inspect your free research quotas.
        </p>
        <Link
          href="/auth/login"
          className="inline-block rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white"
        >
          Sign In
        </Link>
      </div>
    );
  }

  const caps = getRuntimeCapabilities();
  const db = createServiceRoleClient();

  const [{ data: accounts }, { data: metrics }, { data: tokens }] = db
    ? await Promise.all([
        db
          .from("connected_accounts")
          .select("id, username, display_name, granted_scopes, status, last_synced_at")
          .eq("user_id", user.id),
        db
          .from("private_account_metrics")
          .select(
            "id, external_post_id, post_text_excerpt, impressions, likes, replies, reposts, bookmarks, url_link_clicks, user_profile_clicks, metric_scope, authorized_fields"
          )
          .eq("user_id", user.id)
          .order("published_at", { ascending: false })
          .limit(25),
        db
          .from("api_tokens")
          .select("id, name, token_prefix, scopes, last_used_at, revoked_at, created_at")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
      <AccountDashboard
        user={user}
        xaiConfigured={caps.xaiConfigured}
        connectedAccounts={(accounts ?? []) as never[]}
        privateMetrics={(metrics ?? []) as never[]}
        initialTokens={(tokens ?? []) as never[]}
      />
    </div>
  );
}
