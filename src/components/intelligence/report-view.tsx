"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Flame,
  Lightbulb,
  Loader2,
  MessageSquare,
  SearchCheck,
  Sparkles,
  TrendingUp,
  Users,
  Wand2,
} from "lucide-react";
import type {
  ContentOpportunity,
  GeneratedContentPiece,
  ResearchTurnResult,
  UserBusinessContext,
} from "@/lib/intelligence/types";
import { formatNullableMetric } from "@/lib/utils";

interface ReportViewProps {
  turn: ResearchTurnResult;
  businessContext?: UserBusinessContext;
  onAskFollowUp?: (prompt: string) => void;
}

const LIFECYCLE_STYLES: Record<ContentOpportunity["lifecycleStage"], string> = {
  emerging:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900",
  established:
    "bg-purple-100 text-[#8A12DC] dark:bg-[#8A12DC]/20 dark:text-[#F472C4] border-[#8A12DC]/30",
  declining:
    "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-200 dark:border-amber-900",
};

export function IntelligenceReportView({
  turn,
  businessContext,
  onAskFollowUp,
}: ReportViewProps) {
  const { report } = turn;
  const [showAuditTrail, setShowAuditTrail] = useState(false);
  const [showAllSources, setShowAllSources] = useState(false);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [draftedPieces, setDraftedPieces] = useState<GeneratedContentPiece[]>(
    report.originalContentIdeas ?? []
  );
  const [draftPlatform, setDraftPlatform] = useState("X");
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const handleCopy = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedIdx(key);
    setTimeout(() => setCopiedIdx(null), 1800);
  };

  const handleDraftFromOpportunity = async (
    opp: ContentOpportunity,
    platform: string,
    format: string
  ) => {
    const key = `${opp.proposedTopic}-${platform}`;
    setGeneratingKey(key);
    setGenError(null);
    try {
      const res = await fetch("/api/intelligence/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: turn.sessionId,
          targetPlatform: platform,
          contentFormat: format,
          count: 3,
          opportunity: opp,
          businessContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setGenError(data.error ?? "Could not generate original content right now.");
        return;
      }
      setDraftedPieces((prev) => [...(data.pieces ?? []), ...prev]);
    } finally {
      setGeneratingKey(null);
    }
  };

  return (
    <article className="space-y-6">
      {/* User Prompt Bubble */}
      <div className="flex items-start justify-between gap-3 rounded-2xl bg-[#F8F9FC] dark:bg-[#1D2939]/70 border border-[#E4E7EC] dark:border-[#2B3648] px-5 py-4">
        <div className="space-y-1">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8A12DC] dark:text-[#F472C4]">
            Research Turn #{turn.turnIndex}
          </div>
          <p className="text-sm sm:text-base font-medium text-[#101828] dark:text-white">
            {turn.userPrompt}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {turn.servedFromCache && (
            <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              Instant Shared Cache
            </span>
          )}
          <span className="rounded-full bg-white dark:bg-[#0B111E] border border-[#E4E7EC] dark:border-[#2B3648] px-2.5 py-1 text-[11px] font-medium text-[#475467] dark:text-[#98A2B3] tabular-nums">
            {(turn.durationMs / 1000).toFixed(1)}s
          </span>
        </div>
      </div>

      {/* Main Executive Intelligence Card */}
      <div className="surface-card rounded-2xl p-6 sm:p-7 space-y-6">
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full brand-gradient px-2.5 py-0.5 font-semibold text-white">
              <Sparkles className="h-3 w-3" /> Grok Intelligence Report
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-2.5 py-0.5 font-medium text-emerald-700 dark:text-emerald-300 tabular-nums">
              <SearchCheck className="h-3 w-3" />
              {turn.verifiedSources.length} verified relevant sources
            </span>
            {turn.rejectedIrrelevantCount > 0 && (
              <span className="rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-2.5 py-0.5 text-[#475467] dark:text-[#98A2B3] tabular-nums">
                {turn.rejectedIrrelevantCount} off-topic filtered out
              </span>
            )}
            {turn.refinedSearchPerformed && (
              <span className="rounded-full bg-[#8A12DC]/10 px-2.5 py-0.5 font-medium text-[#8A12DC] dark:text-[#F472C4]">
                Auto-refined search
              </span>
            )}
            {turn.reusedDbCount > 0 && (
              <span className="rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-2.5 py-0.5 text-[#475467] dark:text-[#98A2B3]">
                {turn.reusedDbCount} reused from knowledge base
              </span>
            )}
          </div>

          <h2 className="text-xl sm:text-2xl font-bold text-[#101828] dark:text-white leading-snug">
            {report.headline}
          </h2>

          <p className="text-sm sm:text-base text-[#344054] dark:text-[#D0D5DD] leading-relaxed whitespace-pre-line">
            {report.executiveSummary}
          </p>

          {/* Strict Verified Facts vs. AI Assessment Distinction */}
          <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#0B111E] px-4 py-2.5 text-xs text-[#475467] dark:text-[#98A2B3] flex items-start gap-2">
            <AlertCircle className="h-4 w-4 text-[#8A12DC] dark:text-[#F472C4] shrink-0 mt-0.5" />
            <span>{report.factVsAiNotice}</span>
          </div>
        </div>

        {/* Collapsible Autonomous Research Trail */}
        <div className="border-t border-[#E4E7EC] dark:border-[#2B3648] pt-4">
          <button
            type="button"
            onClick={() => setShowAuditTrail((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#667085] dark:text-[#98A2B3] hover:text-[#101828] dark:hover:text-white cursor-pointer"
          >
            {showAuditTrail ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
            Inspect autonomous research strategy ({turn.searchRounds.length} search{" "}
            {turn.searchRounds.length === 1 ? "query" : "queries"}, strict semantic relevance gate)
          </button>
          {showAuditTrail && (
            <div className="mt-3 rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-4 space-y-3 text-xs">
              <div>
                <span className="font-semibold text-[#101828] dark:text-white">
                  Strategy ({turn.intentPlan.objectiveType}):
                </span>{" "}
                <span className="text-[#475467] dark:text-[#98A2B3]">
                  {turn.intentPlan.strategySummary}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-2.5">
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    Inclusion criteria:
                  </strong>{" "}
                  {turn.intentPlan.strictInclusionCriteria}
                </div>
                <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 p-2.5">
                  <strong className="text-red-700 dark:text-red-300">Excluded noise:</strong>{" "}
                  {turn.intentPlan.explicitExclusionCriteria}
                </div>
              </div>
              {turn.searchRounds.length > 0 && (
                <div className="space-y-1.5">
                  {turn.searchRounds.map((r, i) => (
                    <div
                      key={i}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] px-3 py-2"
                    >
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                          R{r.round} [{r.purpose}]
                        </span>{" "}
                        <span className="text-[#101828] dark:text-white">&ldquo;{r.query}&rdquo;</span>
                        {r.refinementReason && (
                          <div className="text-[11px] text-[#667085] mt-0.5">
                            Refinement: {r.refinementReason}
                          </div>
                        )}
                      </div>
                      <div className="text-[11px] text-[#667085] tabular-nums shrink-0">
                        {r.fetchedCount} fetched &middot; {r.acceptedCount} kept &middot;{" "}
                        {r.rejectedCount} rejected
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Key Discoveries (Explicitly separating Observed Evidence vs. AI Interpretation) */}
        {report.keyDiscoveries.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-[#8A12DC] dark:text-[#F472C4]" />
              Most Important Discoveries
            </h3>
            <div className="space-y-3">
              {report.keyDiscoveries.map((item, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-2.5"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {idx + 1}. {item.finding}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg bg-[#F8F9FC] dark:bg-[#0B111E] p-3 space-y-1">
                      <span className="inline-block rounded bg-emerald-100 dark:bg-emerald-950/60 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-700 dark:text-emerald-300">
                        Observed Evidence
                      </span>
                      <p className="text-[#344054] dark:text-[#D0D5DD] leading-relaxed">
                        {item.observedEvidence}
                      </p>
                    </div>
                    <div className="rounded-lg bg-[#8A12DC]/5 dark:bg-[#8A12DC]/10 p-3 space-y-1">
                      <span className="inline-block rounded bg-[#8A12DC]/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#8A12DC] dark:text-[#F472C4]">
                        AI Assessment (Grok)
                      </span>
                      <p className="text-[#344054] dark:text-[#D0D5DD] leading-relaxed">
                        {item.aiInterpretation}
                      </p>
                    </div>
                  </div>
                  {item.sourceUrls.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {item.sourceUrls.map((url, uIdx) => (
                        <a
                          key={uIdx}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-[#E4E7EC] dark:border-[#2B3648] px-2 py-0.5 text-[11px] font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                        >
                          Source #{uIdx + 1} <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Adaptive Sections: Controversial Opinions */}
        {report.controversialOpinions && report.controversialOpinions.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <Flame className="h-4 w-4 text-[#EB47AC]" />
              Controversial Opinions &amp; Active Debates
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.controversialOpinions.map((c, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-2 text-xs"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {c.debate}
                  </div>
                  <p className="text-[#475467] dark:text-[#D0D5DD]">
                    <strong>Mainstream take:</strong> {c.dominantViewpoint}
                  </p>
                  <p className="text-[#475467] dark:text-[#D0D5DD]">
                    <strong>Contrarian take:</strong> {c.contrarianViewpoint}
                  </p>
                  <p className="text-[#667085] dark:text-[#98A2B3]">
                    <strong>Why it sparks debate (AI):</strong> {c.whyItSparksDebate}
                  </p>
                  {c.sourceUrls.length > 0 && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      {c.sourceUrls.map((url, uIdx) => (
                        <a
                          key={uIdx}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                        >
                          View post <ExternalLink className="h-3 w-3" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Adaptive Section: Recurring Narratives Across Independent Sources */}
        {report.recurringNarratives && report.recurringNarratives.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white">
              Recurring Themes &amp; Narratives Across Independent Voices
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.recurringNarratives.map((n, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-2 text-xs"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {n.theme}
                  </div>
                  <p className="text-[#475467] dark:text-[#D0D5DD] leading-relaxed">
                    {n.patternSummary}
                  </p>
                  {n.independentAuthors.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {n.independentAuthors.map((a) => (
                        <Link
                          key={a}
                          href={`/creators/${encodeURIComponent(a)}`}
                          className="rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-2 py-0.5 text-[11px] font-medium text-[#344054] dark:text-[#D0D5DD] hover:text-[#8A12DC]"
                        >
                          @{a}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Adaptive Sections: Emerging Topics, Winning Hooks, Frustrations, Questions, Formats */}
        {report.emergingTopics && report.emergingTopics.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white">
              Emerging Topics Gaining Momentum
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {report.emergingTopics.map((t, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1.5 text-xs"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {t.topic}
                  </div>
                  <p className="text-[#475467] dark:text-[#D0D5DD]">{t.momentumSignal}</p>
                  <p className="text-[#667085] dark:text-[#98A2B3]">{t.whyNow}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {report.winningHooks && report.winningHooks.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white">
              High-Performing Content Hooks
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.winningHooks.map((h, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1.5 text-xs"
                >
                  <div className="font-semibold text-sm text-[#8A12DC] dark:text-[#F472C4]">
                    {h.hookPattern}
                  </div>
                  <p className="text-[#101828] dark:text-white italic">
                    &ldquo;{h.exampleAngle}&rdquo;
                  </p>
                  <p className="text-[#667085] dark:text-[#98A2B3]">{h.whyItWorks}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {report.audienceFrustrations && report.audienceFrustrations.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white">
              Audience Frustrations &amp; Pain Points
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {report.audienceFrustrations.map((f, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-1.5 text-xs"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {f.frustration}
                  </div>
                  <div className="text-[11px] font-medium text-[#8A12DC] dark:text-[#F472C4]">
                    Audience: {f.whoFeelsIt}
                  </div>
                  <p className="text-[#475467] dark:text-[#D0D5DD]">{f.evidenceSummary}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {report.frequentQuestions && report.frequentQuestions.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="text-base font-bold text-[#101828] dark:text-white">
              Frequently Discussed Questions
            </h3>
            <div className="space-y-2">
              {report.frequentQuestions.map((q, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] px-4 py-3 text-xs"
                >
                  <div className="font-semibold text-sm text-[#101828] dark:text-white">
                    {q.question}
                  </div>
                  <p className="mt-1 text-[#475467] dark:text-[#98A2B3]">{q.context}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Notable & Lesser-Known Creators Discovered Automatically */}
        {report.notableCreators && report.notableCreators.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-base font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-[#8A12DC] dark:text-[#F472C4]" />
              Creators Discovered Automatically
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {report.notableCreators.map((c) => (
                <div
                  key={c.username}
                  className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-4 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/creators/${encodeURIComponent(c.username)}`}
                      className="font-semibold text-sm text-[#101828] dark:text-white hover:text-[#8A12DC]"
                    >
                      @{c.username}
                    </Link>
                    {c.isLesserKnown && (
                      <span className="rounded-full bg-[#EB47AC]/15 px-2 py-0.5 text-[10px] font-semibold text-[#EB47AC]">
                        Rising / Unknown
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#667085] tabular-nums">
                    Followers: {formatNullableMetric(c.followersCount)}
                  </div>
                  <p className="text-[#475467] dark:text-[#D0D5DD] leading-relaxed">
                    {c.whyNotable}
                  </p>
                  <a
                    href={c.profileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                  >
                    Open on X <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Performance Evidence */}
        {report.performanceEvidence && (
          <section className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#0B111E] p-4 space-y-2.5 text-xs">
            <h3 className="text-sm font-bold text-[#101828] dark:text-white">
              Performance Evidence &amp; Why It Worked
            </h3>
            {report.performanceEvidence.observedHighlights.length > 0 && (
              <ul className="list-disc pl-4 space-y-1 text-[#344054] dark:text-[#D0D5DD]">
                {report.performanceEvidence.observedHighlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            )}
            <p className="text-[#475467] dark:text-[#98A2B3]">
              <strong>AI Assessment:</strong>{" "}
              {report.performanceEvidence.whyContentPerformedAiAssessment}
            </p>
            <p className="text-[11px] text-[#667085]">
              {report.performanceEvidence.unavailableMetricsNote}
            </p>
          </section>
        )}

        {/* Actionable Content Opportunities Engine */}
        {report.contentOpportunities.length > 0 && (
          <section className="space-y-4 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-[#101828] dark:text-white flex items-center gap-2">
                <Lightbulb className="h-4 w-4 text-[#8A12DC] dark:text-[#F472C4]" />
                Actionable Content Opportunities
              </h3>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-[#667085]">Draft for:</span>
                <select
                  value={draftPlatform}
                  onChange={(e) => setDraftPlatform(e.target.value)}
                  className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-1 text-xs"
                >
                  <option value="X">X Post / Thread</option>
                  <option value="Facebook">Facebook Post</option>
                  <option value="LinkedIn">LinkedIn Post</option>
                  <option value="Short-Form Video">Short-Form Video Script</option>
                </select>
              </div>
            </div>

            {genError && (
              <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {genError}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {report.contentOpportunities.map((opp, idx) => {
                const btnKey = `${opp.proposedTopic}-${draftPlatform}`;
                const isBusy = generatingKey === btnKey;
                return (
                  <div
                    key={idx}
                    className="rounded-2xl border border-[#E4E7EC] dark:border-[#2B3648] p-5 flex flex-col justify-between gap-3 bg-white dark:bg-[#101828]"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-sm text-[#101828] dark:text-white">
                          {opp.proposedTopic}
                        </h4>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${LIFECYCLE_STYLES[opp.lifecycleStage]}`}
                        >
                          {opp.lifecycleStage}
                        </span>
                      </div>

                      <div className="rounded-lg bg-[#8A12DC]/5 dark:bg-[#8A12DC]/15 border border-[#8A12DC]/20 px-3 py-2 text-xs text-[#101828] dark:text-white">
                        <span className="font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                          Suggested Hook:{" "}
                        </span>
                        &ldquo;{opp.suggestedHook}&rdquo;
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px] text-[#475467] dark:text-[#98A2B3]">
                        <div>
                          <strong className="text-[#101828] dark:text-white">Audience:</strong>{" "}
                          {opp.intendedAudience}
                        </div>
                        <div>
                          <strong className="text-[#101828] dark:text-white">Format:</strong>{" "}
                          {opp.recommendedFormat}
                        </div>
                      </div>

                      <p className="text-xs text-[#344054] dark:text-[#D0D5DD] leading-relaxed">
                        <strong>Why now:</strong> {opp.whyOpportunityExists}
                      </p>
                      <p className="text-xs text-[#667085] dark:text-[#98A2B3] leading-relaxed">
                        <strong>Supporting research:</strong> {opp.supportingResearch}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E4E7EC] dark:border-[#2B3648]">
                      <div className="flex flex-wrap gap-1.5">
                        {opp.supportingSourceUrls.slice(0, 3).map((u, uIdx) => (
                          <a
                            key={uIdx}
                            href={u}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-[11px] text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                          >
                            Source {uIdx + 1} <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={Boolean(generatingKey)}
                        onClick={() =>
                          void handleDraftFromOpportunity(
                            opp,
                            draftPlatform,
                            draftPlatform === "Short-Form Video"
                              ? "Short-form video script"
                              : opp.recommendedFormat || "Original post"
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg brand-gradient px-3 py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Wand2 className="h-3.5 w-3.5" />
                        )}
                        Draft Original Content
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Original Content Ideas / Generated Drafts */}
        {draftedPieces.length > 0 && (
          <section className="space-y-3 pt-2">
            <h3 className="text-base font-bold text-[#101828] dark:text-white flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[#EB47AC]" />
              Original Content Drafts ({draftedPieces.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {draftedPieces.map((piece, idx) => {
                const cKey = `draft-${idx}`;
                const fullCopy = `${piece.hook}\n\n${piece.body}`;
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#8A12DC]/30 bg-[#8A12DC]/[0.03] dark:bg-[#8A12DC]/10 p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="inline-block rounded-full bg-[#8A12DC]/15 px-2 py-0.5 text-[10px] font-semibold text-[#8A12DC] dark:text-[#F472C4] mb-1">
                          {piece.platform} &middot; {piece.format}
                        </span>
                        <div className="font-bold text-sm text-[#101828] dark:text-white">
                          {piece.title}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(cKey, fullCopy)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-2.5 py-1 text-[11px] font-medium cursor-pointer shrink-0"
                      >
                        {copiedIdx === cKey ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <p className="font-semibold text-[#101828] dark:text-white">{piece.hook}</p>
                    <p className="text-[#344054] dark:text-[#D0D5DD] whitespace-pre-line leading-relaxed">
                      {piece.body}
                    </p>
                    <p className="text-[11px] text-[#667085] dark:text-[#98A2B3]">
                      <strong>Grounded rationale:</strong> {piece.whyItFitsResearch}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Supporting Verified Source Material */}
        {turn.verifiedSources.length > 0 && (
          <section className="space-y-3 pt-2 border-t border-[#E4E7EC] dark:border-[#2B3648]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#101828] dark:text-white">
                Verified Supporting Source Posts ({turn.verifiedSources.length})
              </h3>
              {turn.verifiedSources.length > 4 && (
                <button
                  type="button"
                  onClick={() => setShowAllSources((v) => !v)}
                  className="text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline cursor-pointer"
                >
                  {showAllSources ? "Show fewer" : `Show all ${turn.verifiedSources.length} sources`}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(showAllSources ? turn.verifiedSources : turn.verifiedSources.slice(0, 4)).map(
                (src) => (
                  <div
                    key={src.externalId}
                    className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] p-3.5 space-y-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/creators/${encodeURIComponent(src.authorUsername)}`}
                        className="font-semibold text-[#101828] dark:text-white hover:text-[#8A12DC]"
                      >
                        @{src.authorUsername}
                      </Link>
                      <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        {src.relevanceLevel} ({src.relevanceScore}%)
                      </span>
                    </div>
                    <p className="text-[#344054] dark:text-[#D0D5DD] line-clamp-4 leading-relaxed">
                      {src.text}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#667085] tabular-nums">
                      <span>
                        Views: {formatNullableMetric(src.impressions)} &middot; Likes:{" "}
                        {formatNullableMetric(src.likes)} &middot; Bookmarks:{" "}
                        {formatNullableMetric(src.bookmarks)}
                      </span>
                      <a
                        href={src.canonicalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                      >
                        Original on X <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                )
              )}
            </div>
          </section>
        )}

        {/* Clickable Follow-Up Suggestions */}
        {onAskFollowUp && report.followUpSuggestions.length > 0 && (
          <div className="pt-3 border-t border-[#E4E7EC] dark:border-[#2B3648] space-y-2">
            <div className="text-xs font-semibold text-[#475467] dark:text-[#98A2B3] flex items-center gap-1.5">
              <MessageSquare className="h-3.5 w-3.5 text-[#8A12DC]" /> Continue researching:
            </div>
            <div className="flex flex-wrap gap-2">
              {report.followUpSuggestions.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => onAskFollowUp(s)}
                  className="rounded-full border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3.5 py-1.5 text-xs font-medium text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC] hover:text-[#8A12DC] dark:hover:text-[#F472C4] transition-colors cursor-pointer text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
