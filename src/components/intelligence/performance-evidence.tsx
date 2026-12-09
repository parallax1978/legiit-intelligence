import { ArrowUpRight } from "lucide-react";
import type { PerformanceQualification } from "@/lib/intelligence/types";

export type PerformanceSource = {
  href: string;
  author: string;
  performance: PerformanceQualification;
};

export function xPostLink(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && url.hostname === "x.com" && !url.username && !url.password && !url.port &&
        /^\/(?:[A-Za-z0-9_]+\/status|i\/web\/status)\/\d+\/?$/.test(url.pathname)) {
      return `https://x.com${url.pathname.replace(/\/$/, "")}`;
    }
  } catch {
    return null;
  }
  return null;
}

const counts = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const observedDates = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function PerformanceEvidenceList({ sources }: { sources: PerformanceSource[] }) {
  if (!sources.length) return null;
  return (
    <ul className="space-y-2 text-sm" aria-label="Supporting posts and performance">
      {sources.map(({ href, author, performance }) => {
        const { comparator, followers, metric, value, observedAt } = performance;
        const date = new Date(observedAt);
        return (
          <li key={href}>
            <a className="research-text-link inline-flex items-center gap-1" href={href} target="_blank" rel="noreferrer">
              @{author} <ArrowUpRight size={13} aria-hidden="true" />
            </a>
            <p>
              <strong>{counts.format(value)} {metric}</strong>
              {followers !== null && followers !== undefined && <> · {counts.format(followers)} followers</>}
              {Number.isFinite(date.getTime()) && <> · Grok snapshot {observedDates.format(date)}</>}
            </p>
            {!comparator && followers !== null && followers > 0 && (
              <p className="research-muted">
                {metric === "views"
                  ? `${counts.format(value / followers)}× the follower count in views`
                  : `${counts.format(value / followers * 100)}% of the follower count in ${metric}`}
              </p>
            )}
            {comparator && (
              <details className="research-muted">
                <summary>
                  {counts.format(comparator.multiple)}× the creator’s median of {counts.format(comparator.median)} {metric} across {comparator.sampleSize} comparable posts
                </summary>
                <p>
                  Comparison snapshots were taken {counts.format(comparator.minAgeHours)}–{counts.format(comparator.maxAgeHours)} hours after publication.
                </p>
                <ul className="research-source-links" aria-label="Creator baseline posts">
                  {comparator.sourceUrls.flatMap((value, index) => {
                    const comparison = xPostLink(value);
                    return comparison ? [
                      <li key={comparison}>
                        <a href={comparison} target="_blank" rel="noreferrer">Comparison {index + 1} <ArrowUpRight size={13} aria-hidden="true" /></a>
                      </li>,
                    ] : [];
                  })}
                </ul>
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
