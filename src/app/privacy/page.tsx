import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Legiit Intelligence processes account data, public X posts, and isolated connected-account analytics.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 space-y-6">
      <h1 className="text-3xl font-bold text-[#101828] dark:text-white">Privacy Policy</h1>
      <p className="text-xs text-[#667085]">Last updated: December 2026</p>

      <div className="surface-card rounded-2xl p-6 space-y-5 text-sm text-[#344054] dark:text-[#D0D5DD] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            1. Account & Workspace Data
          </h2>
          <p>
            When you create a free Legiit Intelligence account, we store your email address,
            optional display name, saved searches, bookmarks, watchlists, referral attribution,
            and hashed API tokens (SHA-256; raw tokens are never stored in plaintext). We do not
            collect payment cards or billing details.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            2. Public X Data Processing &amp; Deletion Compliance
          </h2>
          <p>
            Legiit Intelligence indexes only public English posts retrieved via the xAI Grok API
            (<code>api.x.ai</code>) with its native <code>x_search</code> tool when collection is
            enabled. We do not store raw media binaries or private direct messages. If a post or
            account is deleted, protected, suspended, or requested for removal, we propagate
            tombstones and redact stored content within 24 hours.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            3. Tracked Own-Handle Workspace Isolation
          </h2>
          <p>
            If you link your public X handle in your account workspace, public post metrics
            retrieved via xAI Grok <code>x_search</code> are stored in isolated per-user tables
            protected by Postgres Row-Level Security and are never shared across users.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            4. AI Processing
          </h2>
          <p>
            xAI Grok APIs are used for topic classification, natural-language filter translation,
            grounded citation summaries, and qualitative content assessments. Verified numeric
            metrics are always displayed separately from AI assessments.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            5. Disconnect &amp; Account Deletion
          </h2>
          <p>
            You may remove any tracked handle (purging stored snapshots) or permanently delete your
            entire Legiit Intelligence account at any time from <code>/account</code>.
          </p>
        </section>
      </div>
    </div>
  );
}
