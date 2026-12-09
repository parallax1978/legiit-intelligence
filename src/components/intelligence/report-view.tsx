"use client";

import { useState } from "react";
import { ArrowUpRight, BookOpen, Check, Clipboard, Lightbulb, LoaderCircle } from "lucide-react";
import type {
  ContentOpportunity,
  GeneratedContentPiece,
  ResearchTurnResult,
  UserBusinessContext,
} from "@/lib/intelligence/types";

import { isQualifiedPerformanceSource } from "@/lib/intelligence/performance-proof";
import { PerformanceEvidenceList, xPostLink, type PerformanceSource } from "@/components/intelligence/performance-evidence";

function linkedSources(urls: string[], verified: ReadonlyMap<string, PerformanceSource>) {
  return Array.from(new Set(urls.map(xPostLink)))
    .flatMap((href) => {
      const source = href ? verified.get(href) : undefined;
      return source ? [source] : [];
    });
}

function EvidenceLinks({ urls, verified }: { urls: string[]; verified: ReadonlyMap<string, PerformanceSource> }) {
  return <PerformanceEvidenceList sources={linkedSources(urls, verified)} />;
}

function sourceDate(value: string | null) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  }).format(date);
}

interface ReportViewProps {
  turn: ResearchTurnResult;
  businessContext: UserBusinessContext;
}

export function IntelligenceReportView({ turn, businessContext }: ReportViewProps) {
  const { report } = turn;
  const [drafts, setDrafts] = useState<GeneratedContentPiece[]>(report.originalContentIdeas ?? []);
  const [pendingDraft, setPendingDraft] = useState<string | null>(null);
  const [draftError, setDraftError] = useState("");
  const [copied, setCopied] = useState<number | null>(null);
  const sources = turn.verifiedSources.flatMap((source) => {
    const href = xPostLink(source.canonicalUrl);
    return href ? [{ ...source, href }] : [];
  });
  const qualifiedSources = sources.flatMap((source) => isQualifiedPerformanceSource(source) ? [source] : []);
  const verified = new Map<string, PerformanceSource>(qualifiedSources.map((source) => [
    source.href,
    { href: source.href, author: source.authorUsername, performance: source.performanceQualification },
  ]));
  const hasEvidence = report.evidenceStatus === "grounded" && qualifiedSources.length > 0;
  const olderReport = !hasEvidence && (report.evidenceStatus === "grounded" ||
    (report.evidenceStatus === undefined && sources.length > 0));
  const qualifiedDrafts = drafts.filter((piece) => linkedSources(piece.inspiredBySourceUrls, verified).length);
  const findings = (report.keyDiscoveries ?? []).filter((entry) => linkedSources(entry.sourceUrls, verified).length);
  const topics = (report.emergingTopics ?? []).filter((entry) => linkedSources(entry.sourceUrls, verified).length);
  const hooks = (report.winningHooks ?? []).filter((entry) => linkedSources(entry.sourceUrls, verified).length);
  const patterns = (report.recurringNarratives ?? []).filter((entry) => linkedSources(entry.sourceUrls, verified).length);
  const formats = (report.successfulFormats ?? []).filter((entry) => linkedSources(entry.sourceUrls, verified).length);
  const ideas = (report.contentOpportunities ?? []).filter((entry) => linkedSources(entry.supportingSourceUrls, verified).length);

  async function draftIdea(idea: ContentOpportunity) {
    setPendingDraft(idea.proposedTopic);
    setDraftError("");
    try {
      const response = await fetch("/api/intelligence/generate-content", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: turn.sessionId,
          targetPlatform: "X",
          contentFormat: idea.recommendedFormat,
          count: 1,
          opportunity: idea,
          businessContext,
        }),
      });
      if (!response.ok) throw new Error("Draft failed");
      const data: { pieces?: GeneratedContentPiece[] } = await response.json();
      if (!data.pieces?.length) throw new Error("Draft missing");
      setDrafts((prior) => [...data.pieces!, ...prior]);
    } catch {
      setDraftError("We couldn’t create a draft. Try again in a moment.");
    } finally {
      setPendingDraft(null);
    }
  }

  async function copyDraft(piece: GeneratedContentPiece, index: number) {
    try {
      await navigator.clipboard.writeText(`${piece.hook}\n\n${piece.body}`);
      setCopied(index);
    } catch {
      setDraftError("Copying is unavailable here. You can still select and copy the draft text.");
    }
  }

  return (
    <article className="research-report" aria-label={`Research brief ${turn.turnIndex}`}>
      <header className="research-report-header">
        <p className="research-report-question">{turn.userPrompt}</p>
        <h2>{olderReport ? "Earlier research" : report.headline || "Your research brief"}</h2>
        <p>{olderReport ? "Run new research to see which posts meet the current performance standard." : report.executiveSummary}</p>
        {!hasEvidence && !olderReport && report.evidenceNote && report.evidenceNote !== report.executiveSummary && (
          <p className="research-muted">{report.evidenceNote}</p>
        )}
        {!!qualifiedSources.length && <p className="research-report-scope"><BookOpen size={15} /> {qualifiedSources.length} {qualifiedSources.length === 1 ? "post" : "posts"} met the performance standard</p>}
      </header>

      {hasEvidence && (
        <>
          {!!findings.length && (
            <section className="research-report-section">
              <h3>What we found</h3>
              <div className="research-findings">
                {findings.map((finding, index) => (
                  <div key={index} className="research-finding">
                    <h4>{finding.finding}</h4>
                    <p>{finding.observedEvidence}</p>
                    {finding.aiInterpretation && <p><strong>What it may mean</strong> {finding.aiInterpretation}</p>}
                    <EvidenceLinks urls={finding.sourceUrls} verified={verified} />
                  </div>
                ))}
              </div>
            </section>
          )}
          {!!topics.length && (
            <section className="research-report-section">
              <h3>Topics people are discussing</h3>
              <div className="research-findings">
                {topics.map((topic, index) => (
                  <div key={index} className="research-finding">
                    <h4>{topic.topic}</h4>
                    <p>{topic.momentumSignal}</p>
                    <p><strong>Why it may matter</strong> {topic.whyNow}</p>
                    <EvidenceLinks urls={topic.sourceUrls} verified={verified} />
                  </div>
                ))}
              </div>
            </section>
          )}
          {!!patterns.length && (
            <section className="research-report-section">
              <h3>What keeps coming up</h3>
              <div className="research-findings">
                {patterns.map((pattern, index) => (
                  <div key={index} className="research-finding">
                    <h4>{pattern.theme}</h4>
                    <p>{pattern.patternSummary}</p>
                    <EvidenceLinks urls={pattern.sourceUrls} verified={verified} />
                  </div>
                ))}
              </div>
            </section>
          )}
          {(!!hooks.length || !!formats.length) && (
            <section className="research-report-section">
              <h3>Lessons from standout posts</h3>
              <div className="research-findings">
                {hooks.map((hook, index) => (
                  <div key={`hook-${index}`} className="research-finding">
                    <h4>{hook.hookPattern}</h4>
                    <p>{hook.exampleAngle}</p>
                    <p><strong>Why it may work</strong> {hook.whyItWorks}</p>
                    <EvidenceLinks urls={hook.sourceUrls} verified={verified} />
                  </div>
                ))}
                {formats.map((format, index) => (
                  <div key={`format-${index}`} className="research-finding">
                    <h4>{format.format}</h4>
                    <p>{format.whyEffective}</p>
                    <EvidenceLinks urls={format.sourceUrls} verified={verified} />
                  </div>
                ))}
              </div>
            </section>
          )}
          {!!ideas.length && (
            <section className="research-report-section">
              <h3>What to create</h3>
              <div className="research-findings">
                {ideas.map((idea, index) => (
                  <div key={index} className="research-finding research-idea">
                    <h4>{idea.proposedTopic}</h4>
                    <p className="research-muted">{[idea.recommendedFormat, idea.intendedAudience].filter(Boolean).join(" · ")}</p>
                    {idea.suggestedHook && <blockquote>{idea.suggestedHook}</blockquote>}
                    <p>{idea.whyOpportunityExists}</p>
                    <EvidenceLinks urls={idea.supportingSourceUrls} verified={verified} />
                    {turn.sessionId && <button className="research-secondary-button" type="button" disabled={pendingDraft !== null} onClick={() => void draftIdea(idea)}>
                      {pendingDraft === idea.proposedTopic ? <LoaderCircle className="animate-spin" size={15} /> : <Lightbulb size={15} />}
                      {pendingDraft === idea.proposedTopic ? "Writing…" : "Draft an X post"}
                    </button>}
                  </div>
                ))}
              </div>
            </section>
          )}
          {!!qualifiedDrafts.length && (
            <section className="research-report-section">
              <h3>Drafts to make your own</h3>
              <div className="research-findings">
                {qualifiedDrafts.map((piece, index) => (
                  <div key={index} className="research-finding">
                    <h4>{piece.title}</h4>
                    <p><strong>{piece.hook}</strong></p>
                    <p className="whitespace-pre-wrap">{piece.body}</p>
                    <EvidenceLinks urls={piece.inspiredBySourceUrls} verified={verified} />
                    <button className="research-secondary-button" type="button" onClick={() => void copyDraft(piece, index)}>
                      {copied === index ? <Check size={15} /> : <Clipboard size={15} />} {copied === index ? "Copied" : "Copy draft"}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
          {draftError && <p role="alert" className="research-error">{draftError}</p>}
        </>
      )}

      {!!sources.length && (
        <details className="research-evidence">
          <summary>Original posts <span>{sources.length}</span></summary>
          <p className="research-muted">These posts are a sample of public conversations on X. Missing figures are shown as unavailable.</p>
          <ul>
            {sources.map((source) => (
              <li key={source.externalId}>
                <div className="research-evidence-meta">
                  <a href={source.href} target="_blank" rel="noreferrer">@{source.authorUsername} <ArrowUpRight size={14} /></a>
                  <span>{sourceDate(source.publishedAt)}</span>
                </div>
                <p>{source.text}</p>
                <p className="research-muted">{source.likes === null ? "Likes unavailable" : `${source.likes.toLocaleString()} likes`} · {source.impressions === null ? "Views unavailable" : `${source.impressions.toLocaleString()} views`}</p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </article>
  );
}
