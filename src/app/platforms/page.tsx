import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Construction } from "lucide-react";
import { PLATFORM_CATALOG } from "@/lib/providers/registry";

export const metadata: Metadata = {
  title: "Platform Coverage & Roadmap",
  description:
    "X is live via xAI Grok API (x_search). Facebook, Instagram, TikTok, and YouTube are explicitly In Development.",
  alternates: { canonical: "/platforms" },
};

export default function PlatformsPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-bold text-[#101828] dark:text-white">
          Platform Coverage &amp; Roadmap
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3] max-w-2xl">
          Legiit Intelligence launches on X powered by the xAI Grok API (<code>api.x.ai</code> +
          native <code>x_search</code>) behind a modular multi-platform adapter architecture. Future
          social platforms are visibly marked <strong>In Development</strong> and never return
          simulated or fabricated results.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {PLATFORM_CATALOG.map((platform) => {
          const isLive = platform.status === "active";
          return (
            <div
              key={platform.slug}
              data-testid={`platform-card-${platform.slug}`}
              className="surface-card rounded-2xl p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-[#101828] dark:text-white">
                    {platform.name}
                  </h2>
                  {isLive ? (
                    <span className="inline-flex items-center gap-1 rounded-full brand-gradient px-3 py-1 text-xs font-semibold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Active at Launch
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-3 py-1 text-xs font-semibold text-[#475467] dark:text-[#D0D5DD]">
                      <Construction className="h-3.5 w-3.5" />
                      In Development
                    </span>
                  )}
                </div>
                <p className="text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
                  {platform.summary}
                </p>
              </div>

              {isLive ? (
                <Link
                  href="/search?platform=x"
                  className="text-sm font-semibold text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                >
                  Search X Posts &rarr;
                </Link>
              ) : (
                <span className="text-xs text-[#667085] dark:text-[#98A2B3]">
                  Disabled by feature flag &middot; Zero fabricated results
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
