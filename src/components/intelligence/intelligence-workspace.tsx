"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Briefcase,
  Check,
  Construction,
  ExternalLink,
  Flame,
  Lightbulb,
  Loader2,
  Plus,
  Send,
  Share2,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { IntelligenceReportView } from "@/components/intelligence/report-view";
import type {
  ContentOpportunity,
  IntelligenceBriefingRecord,
  ResearchTurnResult,
  UserBusinessContext,
} from "@/lib/intelligence/types";
import { formatNullableMetric } from "@/lib/utils";

const STARTER_PROMPTS = [
  "What controversial opinions about AI are going viral right now?",
  "Find SEO topics generating unusually high engagement this week.",
  "What are business owners complaining about most frequently?",
  "Find successful posts from relatively unknown creators in marketing.",
  "I run an SEO marketplace targeting business owners. Find content opportunities for me today.",
  "Find 10 original content ideas about AI workflows I can adapt for my Facebook audience.",
];

const RESEARCH_STAGES = [
  "Interpreting your objective & building strict relevance rules...",
  "Investigating live X discussions & checking verified knowledge base...",
  "Filtering out off-topic posts, spam, and tangential mentions...",
  "Checking evidence depth & running adaptive refinement if needed...",
  "Synthesizing structured intelligence & actionable content opportunities...",
];

const LOCAL_BIZ_KEY = "legiit_intelligence_business_profile_v1";

interface IntelligenceWorkspaceProps {
  mode: "home" | "research" | "shared";
  isSignedIn: boolean;
  initialSessionId?: string | null;
  initialShareSlug?: string | null;
  initialTurns?: ResearchTurnResult[];
  initialBusinessProfile?: UserBusinessContext | null;
  briefings?: IntelligenceBriefingRecord[];
  recentSessions?: Array<{
    id: string;
    share_slug: string;
    title: string;
    turn_count: number;
    total_verified_sources: number;
    updated_at: string;
  }>;
}

export function IntelligenceWorkspace({
  mode,
  isSignedIn,
  initialSessionId = null,
  initialShareSlug = null,
  initialTurns = [],
  initialBusinessProfile = null,
  briefings = [],
  recentSessions = [],
}: IntelligenceWorkspaceProps) {
  const [prompt, setPrompt] = useState("");
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  const [shareSlug, setShareSlug] = useState<string | null>(initialShareSlug);
  const [turns, setTurns] = useState<ResearchTurnResult[]>(initialTurns);
  const [loading, setLoading] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const [showPersonalize, setShowPersonalize] = useState(false);
  const [biz, setBiz] = useState<UserBusinessContext>({
    businessDescription: initialBusinessProfile?.businessDescription ?? "",
    targetAudience: initialBusinessProfile?.targetAudience ?? "",
    nicheInterests: initialBusinessProfile?.nicheInterests ?? "",
    contentObjectives: initialBusinessProfile?.contentObjectives ?? "",
  });
  const [bizSavedMsg, setBizSavedMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isSignedIn && !initialBusinessProfile?.businessDescription) {
      try {
        const raw = localStorage.getItem(LOCAL_BIZ_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as UserBusinessContext;
          setBiz(parsed);
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [isSignedIn, initialBusinessProfile]);

  useEffect(() => {
    if (!loading) {
      setStageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setStageIdx((prev) => (prev < RESEARCH_STAGES.length - 1 ? prev + 1 : prev));
    }, 3500);
    return () => clearInterval(timer);
  }, [loading]);

  const saveBusinessContext = async (e: React.FormEvent) => {
    e.preventDefault();
    setBizSavedMsg(null);
    try {
      localStorage.setItem(LOCAL_BIZ_KEY, JSON.stringify(biz));
    } catch {
      // ignore
    }
    if (isSignedIn) {
      const res = await fetch("/api/intelligence/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(biz),
      });
      if (res.ok) {
        setBizSavedMsg("Saved to your account — all future research will personalize automatically.");
        setTimeout(() => setShowPersonalize(false), 900);
        return;
      }
    }
    setBizSavedMsg("Personalization active for your research sessions.");
    setTimeout(() => setShowPersonalize(false), 900);
  };

  const executeResearch = async (questionText: string, overrideSessionId?: string | null) => {
    const clean = questionText.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    setPrompt("");

    try {
      const res = await fetch("/api/intelligence/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: clean,
          sessionId: overrideSessionId !== undefined ? overrideSessionId : sessionId,
          businessContext: biz,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Research failed. Please try again.");
        setPrompt(clean);
        return;
      }
      const turn = data as ResearchTurnResult;
      setSessionId(turn.sessionId);
      setShareSlug(turn.shareSlug);
      setTurns((prev) => [...prev, turn]);
      setTimeout(() => {
        bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } catch {
      setError("Network error running autonomous research. Please retry.");
      setPrompt(clean);
    } finally {
      setLoading(false);
    }
  };

  const startNewSession = () => {
    setSessionId(null);
    setShareSlug(null);
    setTurns([]);
    setError(null);
  };

  const handleCopyShareLink = () => {
    if (!shareSlug) return;
    const shareUrl = `${window.location.origin}/research/${encodeURIComponent(shareSlug)}`;
    void navigator.clipboard?.writeText(shareUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const hasPersonalization = Boolean(
    biz.businessDescription?.trim() || biz.targetAudience?.trim()
  );

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-10">
      {/* Primary Natural-Language Intelligence Hero */}
      <section className="space-y-6">
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#8A12DC]/25 bg-[#8A12DC]/10 px-3.5 py-1 text-xs font-semibold text-[#8A12DC] dark:text-[#F472C4]">
            <Sparkles className="h-3.5 w-3.5" />
            Autonomous AI Social Intelligence &middot; Powered by xAI Grok
          </div>
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-[#101828] dark:text-white leading-tight">
            Ask anything about what&apos;s working on X —{" "}
            <span className="brand-gradient-text">get real intelligence, not raw feeds.</span>
          </h1>
          <p className="text-sm sm:text-base text-[#475467] dark:text-[#98A2B3] leading-relaxed">
            Our autonomous Grok research engine plans multi-query searches, rejects irrelevant
            noise, uncovers hidden creators and recurring narratives, and tells you exactly what
            original content to create next. Zero watchlists or manual setup required.
          </p>
        </div>

        {/* Natural-Language Command Bar */}
        <div className="surface-card rounded-2xl p-4 sm:p-5 shadow-md border-[#8A12DC]/20 dark:border-[#8A12DC]/30 max-w-4xl mx-auto space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeResearch(prompt);
            }}
            className="space-y-3"
          >
            <textarea
              id="home-search-input"
              rows={turns.length > 0 ? 2 : 3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void executeResearch(prompt);
                }
              }}
              placeholder={
                turns.length > 0
                  ? "Ask a follow-up (e.g. 'Investigate the third topic further' or 'Give me 10 original Facebook posts')..."
                  : "Ask anything in plain English (e.g. 'What controversial AI opinions are going viral?' or 'I run an SEO agency — what should I post today?')"
              }
              className="w-full min-h-[104px] sm:min-h-[88px] resize-none rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-4 py-3 text-sm sm:text-base text-[#101828] dark:text-white placeholder:text-[#98A2B3] focus:outline-none focus:ring-2 focus:ring-[#8A12DC]"
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPersonalize((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    hasPersonalization
                      ? "border-[#8A12DC]/40 bg-[#8A12DC]/10 text-[#8A12DC] dark:text-[#F472C4]"
                      : "border-[#D0D5DD] dark:border-[#344054] text-[#475467] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
                  }`}
                >
                  <Briefcase className="h-3.5 w-3.5" />
                  {hasPersonalization ? "Business Personalized" : "Personalize for Your Business"}
                </button>

                {turns.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={startNewSession}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium text-[#475467] dark:text-[#D0D5DD] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" /> New Research
                    </button>
                    {shareSlug && (
                      <button
                        type="button"
                        onClick={handleCopyShareLink}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] dark:border-[#344054] px-3 py-1.5 text-xs font-medium text-[#475467] dark:text-[#D0D5DD] cursor-pointer"
                      >
                        {copiedShare ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-emerald-600" /> Link Copied
                          </>
                        ) : (
                          <>
                            <Share2 className="h-3.5 w-3.5" /> Share Report
                          </>
                        )}
                      </button>
                    )}
                  </>
                )}
              </div>

              <button
                type="submit"
                id="intelligence-submit-btn"
                disabled={loading || !prompt.trim()}
                className="inline-flex items-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Researching...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    {turns.length > 0 ? "Ask Follow-Up" : "Run Autonomous Research"}
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Natural-Language Personalization Drawer */}
          {showPersonalize && (
            <form
              onSubmit={saveBusinessContext}
              className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#0B111E] p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-[#101828] dark:text-white">
                Describe your business in plain English (no complex setup needed)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <input
                  type="text"
                  value={biz.businessDescription ?? ""}
                  onChange={(e) =>
                    setBiz((prev) => ({ ...prev, businessDescription: e.target.value }))
                  }
                  placeholder="What is your business? (e.g. SEO marketplace for small business owners)"
                  className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-3 py-2"
                />
                <input
                  type="text"
                  value={biz.targetAudience ?? ""}
                  onChange={(e) => setBiz((prev) => ({ ...prev, targetAudience: e.target.value }))}
                  placeholder="Who is your target audience? (e.g. Agency founders & local SMBs)"
                  className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-3 py-2"
                />
                <input
                  type="text"
                  value={biz.nicheInterests ?? ""}
                  onChange={(e) => setBiz((prev) => ({ ...prev, nicheInterests: e.target.value }))}
                  placeholder="Topics you care about (e.g. SEO, AI automation, client acquisition)"
                  className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-3 py-2"
                />
                <input
                  type="text"
                  value={biz.contentObjectives ?? ""}
                  onChange={(e) =>
                    setBiz((prev) => ({ ...prev, contentObjectives: e.target.value }))
                  }
                  placeholder="Goal (e.g. Daily authority posts on X & Facebook that drive inbound leads)"
                  className="rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-3 py-2"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#667085]">
                  {bizSavedMsg ?? "Used automatically to tailor discoveries and content opportunities."}
                </span>
                <button
                  type="submit"
                  className="rounded-lg brand-gradient px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  Save Personalization
                </button>
              </div>
            </form>
          )}

          {/* Starter Prompts (when starting fresh) */}
          {turns.length === 0 && !loading && (
            <div className="flex flex-wrap gap-2 pt-1">
              {STARTER_PROMPTS.map((sp) => (
                <button
                  key={sp}
                  type="button"
                  onClick={() => void executeResearch(sp, null)}
                  className="rounded-full border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#0B111E] px-3 py-1.5 text-xs text-[#344054] dark:text-[#D0D5DD] hover:border-[#8A12DC] hover:text-[#8A12DC] dark:hover:text-[#F472C4] transition-colors cursor-pointer text-left"
                >
                  {sp}
                </button>
              ))}
            </div>
          )}

          {/* Platform Status Strip (Explicitly marking deferred platforms In Development) */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 pt-1 text-[11px] text-[#667085] dark:text-[#98A2B3]">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#8A12DC]/10 px-2.5 py-0.5 font-semibold text-[#8A12DC] dark:text-[#F472C4] whitespace-nowrap">
              X — Active (Live Grok Research)
            </span>
            {["Facebook", "Instagram", "TikTok", "YouTube"].map((p) => (
              <Link
                key={p}
                href="/platforms"
                className="inline-flex items-center gap-1 rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-2 py-0.5 hover:underline whitespace-nowrap"
              >
                <Construction className="h-3 w-3" /> {p} (In Development)
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Error Notice */}
      {error && (
        <div className="max-w-4xl mx-auto rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Multi-Step Live Research Progress Banner (initial turn) */}
      {loading && turns.length === 0 && (
        <div className="max-w-4xl mx-auto surface-card rounded-2xl p-6 space-y-4 border-[#8A12DC]/40">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-[#8A12DC] dark:text-[#F472C4]" />
            <div>
              <div className="text-sm font-semibold text-[#101828] dark:text-white">
                Autonomous Grok Research Engine Running...
              </div>
              <div className="text-xs text-[#8A12DC] dark:text-[#F472C4]">
                {RESEARCH_STAGES[stageIdx]}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {RESEARCH_STAGES.map((_, i) => (
              <div
                key={i}
                className={`h-1.5 rounded-full transition-colors ${
                  i <= stageIdx ? "brand-gradient" : "bg-[#E4E7EC] dark:bg-[#2B3648]"
                }`}
              />
            ))}
          </div>
        </div>
      )}

      {/* Active Conversational Intelligence Thread */}
      {turns.length > 0 && (
        <section className="max-w-4xl mx-auto space-y-8">
          {turns.map((t, idx) => (
            <div key={t.turnId} ref={idx === turns.length - 1 ? bottomRef : undefined}>
              <IntelligenceReportView
                turn={t}
                businessContext={biz}
                onAskFollowUp={(q) => void executeResearch(q)}
              />
            </div>
          ))}

          {/* Multi-Step Progress Banner during Follow-Up Turn */}
          {loading && (
            <div className="surface-card rounded-2xl p-6 space-y-4 border-[#8A12DC]/40">
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-[#8A12DC] dark:text-[#F472C4]" />
                <div>
                  <div className="text-sm font-semibold text-[#101828] dark:text-white">
                    Investigating your follow-up question...
                  </div>
                  <div className="text-xs text-[#8A12DC] dark:text-[#F472C4]">
                    {RESEARCH_STAGES[stageIdx]}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {RESEARCH_STAGES.map((_, i) => (
                  <div
                    key={i}
                    className={`h-1.5 rounded-full transition-colors ${
                      i <= stageIdx ? "brand-gradient" : "bg-[#E4E7EC] dark:bg-[#2B3648]"
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Bottom Conversational Follow-Up Bar */}
          {!loading && (
            <div className="surface-card rounded-2xl p-4 sm:p-5 border-[#8A12DC]/25 shadow-sm space-y-3">
              <div className="text-xs font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                Continue this research conversation (context &amp; verified sources preserved)
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executeResearch(prompt);
                }}
                className="flex flex-col sm:flex-row gap-2.5"
              >
                <input
                  id="bottom-followup-input"
                  type="text"
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Ask a follow-up (e.g. 'Investigate the second topic deeper' or 'Write 5 original Facebook posts from this')..."
                  className="flex-1 rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-4 py-2.5 text-sm text-[#101828] dark:text-white placeholder:text-[#98A2B3] focus:outline-none focus:ring-2 focus:ring-[#8A12DC]"
                />
                <button
                  type="submit"
                  disabled={!prompt.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Send className="h-4 w-4" />
                  Ask Follow-Up
                </button>
              </form>
            </div>
          )}
        </section>
      )}

      {/* Immediately Useful Live Autonomous Intelligence Feed (Homepage default before searching) */}
      {turns.length === 0 && !loading && mode === "home" && (
        <div className="space-y-10">
          {/* Live Autonomous Briefings generated by Background Intelligence Agents */}
          {briefings.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-xl sm:text-2xl font-bold text-[#101828] dark:text-white flex items-center gap-2">
                    <TrendingUp className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
                    Live Autonomous Intelligence Briefings
                  </h2>
                  <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
                    Continuously investigated by our background Grok research agents — ready the
                    moment you arrive, with zero setup.
                  </p>
                </div>
                <Link
                  href="/research"
                  className="text-xs font-semibold text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                >
                  Open full research workspace &rarr;
                </Link>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {briefings.slice(0, 3).map((b) => {
                  const findings = b.structured_findings as {
                    sessionShareSlug?: string;
                    contentOpportunities?: ContentOpportunity[];
                    keyDiscoveries?: Array<{ finding: string }>;
                  };
                  const topOpps = (findings.contentOpportunities ?? []).slice(0, 2);
                  const badgeLabel =
                    b.briefing_type === "trending_now"
                      ? "Trending & Emerging"
                      : b.briefing_type === "content_opportunities"
                        ? "Content Opportunities"
                        : "Debates & Frustrations";

                  return (
                    <div
                      key={b.id}
                      className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#8A12DC]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                            {b.briefing_type === "controversial_discussions" ? (
                              <Flame className="h-3 w-3" />
                            ) : b.briefing_type === "content_opportunities" ? (
                              <Lightbulb className="h-3 w-3" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            {badgeLabel}
                          </span>
                          <span className="text-[11px] text-[#667085] tabular-nums">
                            {b.supporting_sources.length} verified posts
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-[#101828] dark:text-white leading-snug">
                          {b.title}
                        </h3>

                        <p className="text-xs text-[#475467] dark:text-[#D0D5DD] leading-relaxed line-clamp-4">
                          {b.executive_summary}
                        </p>

                        {topOpps.length > 0 && (
                          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3 space-y-1.5">
                            <div className="text-[11px] font-semibold text-[#8A12DC] dark:text-[#F472C4]">
                              Top Opportunity
                            </div>
                            <div className="text-xs font-medium text-[#101828] dark:text-white">
                              {topOpps[0]!.proposedTopic}
                            </div>
                            <div className="text-[11px] text-[#667085] italic line-clamp-2">
                              &ldquo;{topOpps[0]!.suggestedHook}&rdquo;
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="space-y-3 pt-2 border-t border-[#E4E7EC] dark:border-[#2B3648]">
                        {b.supporting_sources.length > 0 && (
                          <div className="flex flex-wrap gap-2">
                            {b.supporting_sources.slice(0, 2).map((s, sIdx) => (
                              <a
                                key={sIdx}
                                href={s.canonicalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-[#667085] hover:text-[#8A12DC]"
                              >
                                @{s.authorUsername}
                                {s.impressions !== null
                                  ? ` (${formatNullableMetric(s.impressions)} views)`
                                  : ""}{" "}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            ))}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void executeResearch(
                                `Investigate deeper into: ${b.title}. Give me the sharpest hooks, hidden creators, and 3 original post ideas.`,
                                null
                              )
                            }
                            className="text-xs font-semibold text-[#8A12DC] dark:text-[#F472C4] hover:underline cursor-pointer"
                          >
                            Investigate deeper &rarr;
                          </button>
                          {findings.sessionShareSlug && (
                            <Link
                              href={`/research/${encodeURIComponent(findings.sessionShareSlug)}`}
                              className="inline-flex items-center gap-0.5 text-[11px] text-[#667085] hover:text-[#101828] dark:hover:text-white"
                            >
                              Full report <ArrowUpRight className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Recent Shareable Intelligence Reports */}
          {recentSessions.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-[#101828] dark:text-white">
                  Recent Live Research Reports
                </h2>
                <Link
                  href="/search"
                  className="text-xs font-medium text-[#667085] hover:text-[#8A12DC]"
                >
                  Secondary: Browse raw post index &rarr;
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {recentSessions.slice(0, 6).map((s) => (
                  <Link
                    key={s.id}
                    href={`/research/${encodeURIComponent(s.share_slug)}`}
                    className="surface-card rounded-xl p-4 hover:border-[#8A12DC] transition-colors flex flex-col justify-between gap-2"
                  >
                    <div className="font-semibold text-sm text-[#101828] dark:text-white line-clamp-2">
                      {s.title}
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#667085] tabular-nums">
                      <span>
                        {s.turn_count} {s.turn_count === 1 ? "turn" : "turns"} &middot;{" "}
                        {s.total_verified_sources} verified sources
                      </span>
                      <span className="text-[#8A12DC] dark:text-[#F472C4] font-medium">
                        Open &rarr;
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
