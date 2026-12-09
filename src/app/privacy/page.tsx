import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "How Legiit Intelligence handles your account, research, and public sources.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <h1 className="text-3xl font-semibold text-[#101828] dark:text-white">Privacy Policy</h1>
      <p className="text-xs text-[#475467] dark:text-[#D0D5DD]">Last updated December 2026</p>

      <div className="surface-card space-y-6 rounded-2xl p-6 text-sm leading-relaxed text-[#344054] dark:text-[#D0D5DD]">
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Your account</h2>
          <p>Supabase handles your email address, sign-in, and password recovery. We store your research preferences and account settings. Accounts may also contain saved searches, bookmarks, tracked public handles, and developer token records. We store token hashes for validation.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Your research and how we use it</h2>
          <p>We store your questions, optional business context, and reports to support follow-up research. Signed-in research is linked to your account. Guest research uses a cookie in the browser where you ran it.</p>
          <p>To answer your questions, we send research prompts, relevant conversation context, and any business details you provide for the request to xAI Grok. Keep confidential material and personal information out of research requests.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Public sources</h2>
          <p>We retrieve public English-language content from X using Grok and may store eligible findings for later research. Our reports link to sources and include AI analysis. If a source is removed or protected, previously stored material may take time to update.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="text-base font-semibold text-[#101828] dark:text-white">Your choices</h2>
          <p>
            You can edit your research preferences and request permanent deletion of your account and associated research from{" "}
            <Link href="/account" className="font-medium text-[#7410B8] underline dark:text-[#F472C4]">Account settings</Link>.
          </p>
        </section>
      </div>
    </article>
  );
}
