"use client";

import { useState } from "react";
import Link from "next/link";
import { Award, ExternalLink, Loader2, Search, Sparkles, UserPlus } from "lucide-react";
import { formatNullableMetric, formatNullablePercent } from "@/lib/utils";
import { PerformanceEvidenceList, type PerformanceSource } from "@/components/intelligence/performance-evidence";

interface GraderResponse {
  found: boolean;
  liveIndexedNow?: boolean;
  qualifiedExampleCount?: number;
  username?: string;
  message?: string;
  profile?: {
    username: string;
    displayName: string | null;
    bio: string | null;
    followersCount: number | null;
    verifiedType?: string | null;
    canonicalUrl: string;
  };
  grade?: {
    status: "graded" | "insufficient_data";
    overallGrade: string | null;
    numericScore: number | null;
    samplePostCount: number;
    medianEngagement: number | null;
    medianViews: number | null;
    outlierHitRate: number | null;
    avgEngagementRate: number | null;
    followerEfficiency: number | null;
    notes: string[];
  };
  aiAssessment?: {
    label: string;
    disclaimer: string;
    model: string;
    positioningSummary: string;
    dominantHookStyle: string;
    contentStrengths: string[];
    evidence: PerformanceSource[];
    recommendationEvidence: Array<{ recommendation: string; sources: PerformanceSource[] }>;
  } | null;
  shareableCardUrl?: string;
  creatorReportUrl?: string;
}

export default function GraderPage() {
  const [handle, setHandle] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<GraderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requestStatus, setRequestStatus] = useState<string | null>(null);

  const runGrader = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handle.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setRequestStatus(null);
    try {
      const res = await fetch(
        `/api/grader?username=${encodeURIComponent(handle.trim())}`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Unable to grade username.");
        return;
      }
      setResult(data as GraderResponse);
    } finally {
      setLoading(false);
    }
  };

  const queueCreator = async (username: string) => {
    const res = await fetch("/api/creator-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, platform: "x" }),
    });
    const data = await res.json();
    setRequestStatus(data.message ?? data.error ?? "Request submitted.");
  };

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#8A12DC]/10 px-3 py-1 text-xs font-medium text-[#8A12DC] dark:text-[#F472C4]">
          <Award className="h-3.5 w-3.5" /> Free Public Tool &middot; Powered by xAI Grok x_search
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-[#101828] dark:text-white">
          Free X Username Grader
        </h1>
        <p className="text-sm sm:text-base text-[#475467] dark:text-[#98A2B3] max-w-2xl mx-auto">
          Inspect deterministic engagement efficiency, qualified standout examples, and format diversity from
          live public X data retrieved via xAI Grok <code>x_search</code>, paired with a clearly
          labeled Grok AI content assessment. Unobserved metrics stay strictly Unavailable.
        </p>
      </div>

      <form onSubmit={runGrader} className="surface-card rounded-2xl p-5 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
          <input
            id="grader-username-input"
            type="text"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            placeholder="Enter any public X handle (e.g. @levelsio)"
            className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] pl-10 pr-4 py-3 text-sm"
          />
        </div>
        <button
          type="submit"
          id="grader-submit-btn"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-xl brand-gradient px-6 py-3 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" />}
          {loading ? "Analyzing via Grok..." : "Grade Username"}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {result && !result.found && (
        <div className="surface-card rounded-2xl p-6 space-y-4 text-center">
          <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
            @{result.username} could not be graded right now
          </h2>
          <p className="text-sm text-[#475467] dark:text-[#98A2B3] max-w-xl mx-auto">
            {result.message}
          </p>
          <div className="flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => void queueCreator(result.username ?? handle)}
              className="inline-flex items-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white cursor-pointer"
            >
              <UserPlus className="h-4 w-4" />
              Request @{result.username} Indexing
            </button>
            {requestStatus && (
              <p className="text-xs text-[#8A12DC] dark:text-[#F472C4]">{requestStatus}</p>
            )}
          </div>
        </div>
      )}

      {result && result.found && result.profile && result.grade && (
        <div className="space-y-6">
          <div className="surface-card rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-2xl font-bold text-[#101828] dark:text-white">
                    {result.profile.displayName || `@${result.profile.username}`}
                  </h2>
                  <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    {result.liveIndexedNow ? "Verified Live via Grok x_search" : "Verified Indexed Metrics"}
                  </span>
                </div>
                <p className="text-sm text-[#667085] dark:text-[#98A2B3]">
                  @{result.profile.username} &middot;{" "}
                  {formatNullableMetric(result.profile.followersCount)} followers
                </p>
                {result.profile.bio && (
                  <p className="mt-2 text-xs text-[#475467] dark:text-[#98A2B3] max-w-2xl">
                    {result.profile.bio}
                  </p>
                )}
              </div>
              <div className="rounded-2xl brand-gradient px-6 py-4 text-white text-center shrink-0">
                <div className="text-xs uppercase opacity-90">Deterministic Grade</div>
                <div className="text-4xl font-bold tabular-nums">
                  {result.grade.overallGrade ?? "Pending"}
                </div>
                {result.grade.numericScore !== null && (
                  <div className="text-xs opacity-90">{result.grade.numericScore}/100</div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 tabular-nums">
              <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
                <div className="text-xs text-[#667085]">Verified Posts</div>
                <div className="mt-1 text-lg font-bold">{result.grade.samplePostCount}</div>
              </div>
              <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
                <div className="text-xs text-[#667085]">Median Engagement</div>
                <div className="mt-1 text-lg font-bold">
                  {formatNullableMetric(result.grade.medianEngagement)}
                </div>
              </div>
              <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
                <div className="text-xs text-[#667085]">Avg Engagement Rate</div>
                <div className="mt-1 text-lg font-bold">
                  {formatNullablePercent(result.grade.avgEngagementRate)}
                </div>
              </div>
              <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
                <div className="text-xs text-[#667085]">Qualified Examples</div>
                <div className="mt-1 text-lg font-bold">
                  {formatNullableMetric(result.qualifiedExampleCount)}
                </div>
              </div>
            </div>

            <ul className="space-y-1 text-xs text-[#475467] dark:text-[#98A2B3] list-disc pl-5">
              {result.grade.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-3 pt-2">
              {result.creatorReportUrl && (
                <Link
                  href={result.creatorReportUrl}
                  className="rounded-lg brand-gradient px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Full Creator Report
                </Link>
              )}
              {result.shareableCardUrl && (
                <a
                  href={result.shareableCardUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-4 py-2 text-xs font-medium"
                >
                  Open Shareable Card <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </div>

          {result.aiAssessment && (
            <div className="surface-card rounded-2xl p-6 space-y-4 border-l-4 border-[#8A12DC]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                  <Sparkles className="h-4 w-4" />
                  {result.aiAssessment.label}
                </div>
                <span className="text-[11px] font-mono text-[#667085]">
                  Model: {result.aiAssessment.model}
                </span>
              </div>
              <p className="text-xs text-[#667085] dark:text-[#98A2B3]">
                {result.aiAssessment.disclaimer}
              </p>
              <p className="text-sm text-[#101828] dark:text-white leading-relaxed">
                {result.aiAssessment.positioningSummary}
              </p>
              <div className="text-xs text-[#475467] dark:text-[#D0D5DD]">
                <strong>Dominant Hook Style:</strong> {result.aiAssessment.dominantHookStyle}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#101828] dark:text-white mb-1.5">
                    Observed Strengths
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-[#475467] dark:text-[#98A2B3]">
                    {result.aiAssessment.contentStrengths.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                  <PerformanceEvidenceList sources={result.aiAssessment.evidence} />
                </div>
                {result.aiAssessment.recommendationEvidence.length > 0 && (
                  <div>
                    <div className="font-semibold text-[#101828] dark:text-white mb-1.5">
                      What to try
                    </div>
                    <ul className="list-disc pl-4 space-y-3 text-[#475467] dark:text-[#98A2B3]">
                      {result.aiAssessment.recommendationEvidence.map(({ recommendation, sources }) => (
                        <li key={recommendation}>
                          <p>{recommendation}</p>
                          <PerformanceEvidenceList sources={sources} />
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
