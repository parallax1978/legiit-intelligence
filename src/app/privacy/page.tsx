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
            2. Public X Data Processing & Deletion Compliance
          </h2>
          <p>
            Legiit Intelligence indexes only public English posts retrieved via the official X
            API v2 when collection is enabled. We do not store raw media binaries or private
            direct messages. If a post or account is deleted, protected, suspended, or requested
            for removal, we propagate tombstones and redact stored content within 24 hours.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            3. Connected X Account Isolation
          </h2>
          <p>
            If you connect your X account via Official X OAuth 2.0 PKCE, we request least-privilege
            read-only scopes (<code>tweet.read</code>, <code>users.read</code>,{" "}
            <code>offline.access</code>). Access and refresh tokens are encrypted at rest with
            AES-256-GCM. Own-account analytics are stored in isolated tables protected by
            Postgres Row-Level Security and are never mixed into the public search index or
            shared across users.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            4. AI Processing
          </h2>
          <p>
            OpenAI inference APIs are used strictly for topic classification and grounded
            citation summaries. X content is never used to train or fine-tune foundation models.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            5. Disconnect, Revoke & Account Deletion
          </h2>
          <p>
            You may disconnect your X account (revoking OAuth tokens and purging private metrics)
            or permanently delete your entire Legiit Intelligence account at any time from{" "}
            <code>/account</code>.
          </p>
        </section>
      </div>
    </div>
  );
}
