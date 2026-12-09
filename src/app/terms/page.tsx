import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms for using Legiit Intelligence and its social research reports.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold text-[#101828] dark:text-white">Terms of Service</h1>
      <p className="text-xs text-[#475467] dark:text-[#D0D5DD]">Last updated December 2026</p>

      <div className="surface-card space-y-6 rounded-2xl p-6 text-sm leading-relaxed text-[#344054] dark:text-[#D0D5DD]">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Using Legiit Intelligence</h2>
          <p>Legiit Intelligence provides free English-language research on public X content using xAI Grok. Usage limits help keep the service available.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Interpreting reports</h2>
          <p>Reports draw on a sample of public posts and the information available when we run a search. Sources may change, and AI analysis can contain errors. Check the original sources before relying on findings for business or publishing decisions. Past engagement offers no guarantee of future performance.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Acceptable use</h2>
          <p>Use public posts in line with applicable rights and platform terms. You agree to respect usage limits, other users’ privacy, and third-party rights. Bulk redistribution that violates platform terms and use of indexed posts to train foundation models are prohibited.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Source removal</h2>
          <p>Rights holders and X account owners may request removal of indexed posts or profiles through Legiit support.</p>
        </section>
      </div>
    </article>
  );
}
