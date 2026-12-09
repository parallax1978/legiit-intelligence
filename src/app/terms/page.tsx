import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms governing free public access, research quotas, API/MCP usage, and X data compliance on Legiit Intelligence.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 space-y-6">
      <h1 className="text-3xl font-bold text-[#101828] dark:text-white">Terms of Service</h1>
      <p className="text-xs text-[#667085]">Last updated: December 2026</p>

      <div className="surface-card rounded-2xl p-6 space-y-5 text-sm text-[#344054] dark:text-[#D0D5DD] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            1. Service Scope & Free Public Launch
          </h2>
          <p>
            Legiit Intelligence provides English-language social research tools powered by the xAI
            Grok API (<code>api.x.ai</code>) with its native <code>x_search</code> tool. Access is
            free with configurable daily research quotas and API rate limits to protect service
            stability.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            2. Sampled Coverage & Transparent Analytics
          </h2>
          <p>
            Indexed posts and creator metrics represent a sampled English subset of public X
            activity—not all of X. Deterministic outlier, velocity, and trend metrics are
            reproducible from observed snapshots and do not guarantee future performance.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            3. Acceptable Use & Platform Compliance
          </h2>
          <p>
            You agree not to scrape, bypass rate limits, redistribute bulk X content in violation
            of the X Developer Policy, attempt to access private data of other tenants, or use
            indexed X data to train foundation or frontier machine-learning models.
          </p>
        </section>

        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">
            4. Content Takedown & Deletion Requests
          </h2>
          <p>
            Rights holders and X account owners may request removal of indexed posts or profiles;
            verified deletion or protection requests are executed promptly within 24 hours.
          </p>
        </section>
      </div>
    </div>
  );
}
