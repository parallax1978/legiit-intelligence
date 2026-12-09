import Link from "next/link";
import { LegiitLogo } from "@/components/brand/legiit-logo";

export function SiteFooter() {
  return (
    <footer className="border-t border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] mt-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="space-y-3">
            <LegiitLogo size="sm" />
            <p className="text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
              English-first X social research and outlier discovery powered exclusively by
              the xAI Grok API (x_search). Free public launch with transparent deterministic scoring.
            </p>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#667085] dark:text-[#98A2B3] mb-3">
              Research
            </h3>
            <ul className="space-y-2 text-sm text-[#475467] dark:text-[#D0D5DD]">
              <li><Link href="/search" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Search Posts</Link></li>
              <li><Link href="/trending" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Trending Feed</Link></li>
              <li><Link href="/topics" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">100 Topics</Link></li>
              <li><Link href="/leaderboards" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Niche Leaderboards</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#667085] dark:text-[#98A2B3] mb-3">
              Tools & Growth
            </h3>
            <ul className="space-y-2 text-sm text-[#475467] dark:text-[#D0D5DD]">
              <li><Link href="/grader" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Free X Username Grader</Link></li>
              <li><Link href="/request-creator" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Request a Creator</Link></li>
              <li><Link href="/referrals" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Referral Allowances</Link></li>
              <li><Link href="/developers" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">REST API & Read-Only MCP</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#667085] dark:text-[#98A2B3] mb-3">
              Platforms & Legal
            </h3>
            <ul className="space-y-2 text-sm text-[#475467] dark:text-[#D0D5DD]">
              <li><Link href="/platforms" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Platform Roadmap (FB, IG, TikTok, YT In Dev)</Link></li>
              <li><Link href="/privacy" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Privacy Policy</Link></li>
              <li><Link href="/terms" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">Terms of Service</Link></li>
              <li><Link href="/api/health" className="hover:text-[#8A12DC] dark:hover:text-[#F472C4]">System Health</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-[#E4E7EC] dark:border-[#2B3648] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs text-[#667085] dark:text-[#98A2B3]">
          <p>
            Sampled English X index only — metrics do not represent all of X. Missing fields are
            explicitly labeled Unavailable rather than zero-filled.
          </p>
          <p>&copy; {new Date().getFullYear()} Legiit Intelligence. English only.</p>
        </div>
      </div>
    </footer>
  );
}
