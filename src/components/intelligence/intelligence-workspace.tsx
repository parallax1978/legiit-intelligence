"use client";

import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Lightbulb, LoaderCircle, LockKeyhole, Plus, TrendingUp, Trophy } from "lucide-react";
import type { IntelligenceBriefingRecord, ResearchTurnResult, UserBusinessContext } from "@/lib/intelligence/types";
import { IntelligenceReportView } from "@/components/intelligence/report-view";
import { PerformanceEvidenceList, xPostLink } from "@/components/intelligence/performance-evidence";
import { isPerformanceQualification } from "@/lib/intelligence/performance-proof";

const TASKS = {
  trends: {
    label: "Find trends",
    detail: "See what people are talking about.",
    icon: TrendingUp,
    example: "Local SEO for small businesses",
    question: (topic: string) => `What's emerging in ${topic} on X in the past 7 days? Identify recurring topics and why they matter. Cite dated posts from different authors and be clear where the sample is too small to call something a trend.`,
  },
  ideas: {
    label: "Get content ideas",
    detail: "Decide what to make next.",
    icon: Lightbulb,
    example: "Email marketing for online shops",
    question: (topic: string) => `What should I create about ${topic} today? Give me specific angles, a hook, and a practical format for each idea. Explain what recent X posts suggest about each idea, with links, and flag assumptions.`,
  },
  examples: {
    label: "Study standout posts",
    detail: "Learn what you can use in your own work.",
    icon: Trophy,
    example: "Founder-led marketing",
    question: (topic: string) => `Find standout posts about ${topic} on X. Explain what their hooks, formats, and angles do well, and give me one way to apply each lesson. Cite original posts, distinguish observed performance from interpretation, and say when comparative numbers aren't available.`,
  },
} as const;

type Task = keyof typeof TASKS;

interface IntelligenceWorkspaceProps {
  mode?: "home" | "research" | "shared";
  isSignedIn: boolean;
  initialSessionId?: string | null;
  initialBusinessProfile?: UserBusinessContext | null;
  initialTurns?: ResearchTurnResult[];
  briefings?: IntelligenceBriefingRecord[];
}

const briefingLabels: Record<IntelligenceBriefingRecord["briefing_type"], string> = {
  trending_now: "Trending",
  emerging_topics: "Emerging topics",
  content_opportunities: "Content ideas",
  recurring_hooks: "Lessons from posts",
  controversial_discussions: "What people are debating",
  personalized: "For you",
};

function ResearchBriefings({ briefings }: { briefings: IntelligenceBriefingRecord[] }) {
  const featured = briefings.flatMap((briefing) => {
    const findings = briefing.structured_findings.keyDiscoveries;
    const summary = Array.isArray(findings)
      ? findings.find((finding) => finding?.finding === briefing.executive_summary)
      : null;
    const opportunities = briefing.structured_findings.contentOpportunities;
    const spotlight = briefing.briefing_type === "content_opportunities" &&
      briefing.structured_findings.evidenceMode === "single_example" &&
      Array.isArray(opportunities) && opportunities.length === 1 &&
      typeof opportunities[0]?.suggestedHook === "string" &&
      typeof opportunities[0]?.recommendedFormat === "string" &&
      opportunities[0]?.supportingSourceUrls?.length === 1
      ? opportunities[0] : null;
    const indexedStandout = briefing.briefing_type === "recurring_hooks" &&
      briefing.structured_findings.evidenceMode === "indexed_standout" && briefing.supporting_sources.length === 1;
    const summaryLinks = indexedStandout ? [briefing.supporting_sources[0]!.canonicalUrl]
      : spotlight?.supportingSourceUrls ?? summary?.sourceUrls;
    if (!Array.isArray(summaryLinks)) return [];

    const summaryUrls = new Set(summaryLinks.map(xPostLink));
    const sources = briefing.supporting_sources.flatMap((source) => {
      const href = xPostLink(source.canonicalUrl);
      if (!href || !summaryUrls.has(href) || !isPerformanceQualification(source.performanceQualification)) {
        return [];
      }
      return [{ href, author: source.authorUsername, performance: source.performanceQualification }];
    });
    return sources.length ? [{ briefing, sources, spotlight, indexedStandout }] : [];
  }).slice(0, 3);

  return (
    <aside className="research-briefings" aria-labelledby="briefings-title">
      <div className="research-briefings-head">
        <div className="research-icon-tile"><TrendingUp size={21} aria-hidden="true" /></div>
        <div>
          <h2 id="briefings-title">Latest findings</h2>
          <p>Recent research from public posts on X.</p>
        </div>
      </div>
      {featured.length ? (
        <div className="research-briefing-list">
          {featured.map(({ briefing, sources, spotlight, indexedStandout }) => (
              <details key={briefing.id} className="research-briefing">
                <summary>
                  <span className="research-briefing-type">{spotlight ? "Content spotlight" : indexedStandout ? "Standout post" : briefingLabels[briefing.briefing_type]}</span>
                  <span className="research-briefing-title">{briefing.title}</span>
                  <span className="research-briefing-more"><ArrowDown size={16} aria-hidden="true" /></span>
                </summary>
                <div className="research-briefing-body">
                  {!spotlight && <p>{briefing.executive_summary}</p>}
                  {spotlight && <p><strong>{spotlight.recommendedFormat}</strong> · {spotlight.suggestedHook}</p>}
                  {briefing.confidence_note && <p className="research-muted">{briefing.confidence_note}</p>}
                  <PerformanceEvidenceList sources={sources} />
                </div>
              </details>
          ))}
        </div>
      ) : (
        <div className="research-briefings-empty">
          <p>No recent findings to show yet.</p>
          <p>New findings appear when posts meet the performance standard.</p>
        </div>
      )}
    </aside>
  );
}

export function IntelligenceWorkspace({
  mode = "home",
  isSignedIn,
  initialSessionId = null,
  initialBusinessProfile = null,
  initialTurns = [],
  briefings = [],
}: IntelligenceWorkspaceProps) {
  const [task, setTask] = useState<Task>("trends");
  const [topic, setTopic] = useState(initialBusinessProfile?.nicheInterests ?? "");
  const [audience, setAudience] = useState(initialBusinessProfile?.targetAudience ?? "");
  const [question, setQuestion] = useState("");
  const [sessionId, setSessionId] = useState(initialSessionId);
  const [turns, setTurns] = useState(initialTurns);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [customQuestion, setCustomQuestion] = useState(false);
  const resultsRef = useRef<HTMLElement | null>(null);
  const taskConfig = TASKS[task];

  async function runResearch(prompt: string, continuing: boolean) {
    const cleaned = prompt.trim();
    if (cleaned.length < 3 || loading) return;

    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/intelligence/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cleaned,
          sessionId: continuing ? sessionId : null,
          businessContext: { ...initialBusinessProfile, targetAudience: audience.trim() },
        }),
      });
      if (!response.ok) {
        setError(response.status === 429
          ? "You’ve reached today’s research limit. Try again tomorrow."
          : response.status === 404
            ? "This conversation is no longer available here. Start new research to continue."
            : response.status === 409
              ? "This conversation changed. Reopen it or start new research."
              : "We couldn’t finish your research. Your question is still here if you’d like to retry.");
        return;
      }
      const turn: ResearchTurnResult = await response.json();
      setTurns((prior) => continuing ? [...prior, turn] : [turn]);
      setSessionId(turn.sessionId || null);
      if (continuing) setQuestion("");
      requestAnimationFrame(() => resultsRef.current?.focus({ preventScroll: false }));
    } catch {
      setError("We lost the connection. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function submitResearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runResearch(customQuestion ? topic : taskConfig.question(topic.trim()), false);
  }

  function submitFollowUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void runResearch(question, true);
  }

  const inSavedResearch = mode === "shared";

  return (
    <div className="research-shell research-space">
      {!inSavedResearch ? (
        <>
          <div className="research-intro">
            <h1>Find your next <span>content move.</span></h1>
            <p>See what’s taking off in your industry, what to create today, and what you can learn from standout posts on X.</p>
          </div>
          <div className="research-workbench">
            <section className="research-composer" aria-label="Start research">
              <form onSubmit={submitResearch}>
                <fieldset disabled={loading} className="research-fields">
                  <legend>What would you like to find out?</legend>
                  <div className="research-tasks">
                    {(Object.entries(TASKS) as Array<[Task, typeof TASKS[Task]]>).map(([id, config]) => {
                      const Icon = config.icon;
                      return (
                        <label className="research-task" key={id}>
                          <input className="sr-only" type="radio" name="research-task" value={id} checked={task === id && !customQuestion} onChange={() => { setTask(id); setCustomQuestion(false); }} />
                          <Icon size={20} aria-hidden="true" />
                          <span className="research-task-label">{config.label}</span>
                          <span className="research-task-detail">{config.detail}</span>
                        </label>
                      );
                    })}
                  </div>
                  <div className="research-topic-field">
                    <label htmlFor="home-search-input">{customQuestion ? "What’s your question?" : "Your industry or topic"}</label>
                    <input
                      id="home-search-input"
                      name="topic"
                      value={topic}
                      minLength={3}
                      maxLength={customQuestion ? 1200 : 160}
                      onChange={(event) => setTopic(event.target.value)}
                      placeholder={customQuestion ? "Ask anything about content on X" : `e.g. ${taskConfig.example}`}
                      required
                    />
                    <div className="research-input-actions">
                      <button type="button" onClick={() => { setTopic(taskConfig.example); setCustomQuestion(false); }}>
                        Use an example
                      </button>
                      <button type="button" onClick={() => setCustomQuestion((value) => !value)}>
                        {customQuestion ? "Choose a topic instead" : "Ask my own question"}
                      </button>
                    </div>
                  </div>
                  <details className="research-context">
                    <summary><Plus size={15} aria-hidden="true" /> Add your audience <span>Optional</span></summary>
                    <label className="sr-only" htmlFor="research-audience">Who are you trying to reach?</label>
                    <input id="research-audience" maxLength={400} value={audience} onChange={(event) => setAudience(event.target.value)} placeholder="e.g. Independent shop owners" />
                  </details>
                  <div className="research-composer-actions">
                    <p><LockKeyhole size={14} aria-hidden="true" /> Your research is private.</p>
                    <button className="research-button" type="submit" disabled={topic.trim().length < 3}>
                      {loading ? <>Researching <LoaderCircle className="animate-spin" size={17} /></> : <>Start research <ArrowRight size={17} aria-hidden="true" /></>}
                    </button>
                  </div>
                </fieldset>
              </form>
              {!turns.length && error && <p className="research-error" role="alert">{error}</p>}
            </section>
            <ResearchBriefings briefings={briefings} />
          </div>
        </>
      ) : (
        <div className="research-saved-header">
          <Link href="/saved" className="research-text-link">My research</Link>
          <h1>Your research brief</h1>
          <Link href="/" className="research-button research-button-small">New research <Plus size={15} /></Link>
        </div>
      )}

      {loading && (
        <p className="research-progress" role="status">
          <LoaderCircle className="animate-spin" size={18} aria-hidden="true" />
          We’re looking for relevant posts and checking what they support. This can take a minute.
        </p>
      )}
      {!!turns.length && (
        <section className="research-results" aria-label="Research results" tabIndex={-1} ref={resultsRef}>
          {turns.map((turn) => (
            <IntelligenceReportView
              key={turn.turnId}
              turn={turn}
              businessContext={{ ...initialBusinessProfile, targetAudience: audience.trim() }}
            />
          ))}
          {sessionId && (
            <form className="research-followup" onSubmit={submitFollowUp}>
              <label htmlFor="research-follow-up">Keep exploring</label>
              <div className="research-followup-row">
                <input id="research-follow-up" value={question} maxLength={1200} minLength={3} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask a follow-up question" required disabled={loading} />
                <button className="research-button" disabled={loading || question.trim().length < 3} type="submit">Ask <ArrowRight size={16} /></button>
              </div>
            </form>
          )}
          {error && <p className="research-error" role="alert">{error}</p>}
          {!isSignedIn && <p className="research-muted">You can reopen this research from <Link href="/saved" className="research-text-link">My research</Link> in this browser while signed out.</p>}
        </section>
      )}
    </div>
  );
}
