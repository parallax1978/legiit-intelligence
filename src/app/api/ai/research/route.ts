import { NextResponse } from "next/server";
import { z } from "zod";
import { POST as runLiveResearch } from "@/app/api/intelligence/research/route";
import type { ResearchTurnResult } from "@/lib/intelligence/types";
import { isQualifiedPerformanceSource } from "@/lib/intelligence/performance-proof";

export const maxDuration = 90;

const BodySchema = z.object({
  prompt: z.string().min(3).max(500),
});

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please enter a research question between 3 and 500 characters." },
      { status: 400 }
    );
  }

  // Reuse the primary route's private history, authentication and shared quota.
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  const response = await runLiveResearch(new Request(request.url, {
    method: "POST",
    headers,
    body: JSON.stringify(parsed.data),
  }));
  if (!response.ok) return response;

  const result: ResearchTurnResult & { quota: unknown } = await response.json();
  const grounded = result.report.evidenceStatus === "grounded";
  const citations = (grounded ? result.verifiedSources : []).flatMap((source) => {
    if (!isQualifiedPerformanceSource(source)) return [];
    const proof = source.performanceQualification;
    return [{
      postId: source.externalId,
      externalId: source.externalId,
      authorUsername: source.authorUsername,
      canonicalUrl: source.canonicalUrl,
      excerpt: source.text.slice(0, 180),
      outlierScore: proof.comparator?.multiple ?? null,
      engagement: source.engagementTotal,
      performanceQualification: proof,
    }];
  });
  const byUrl = new Map(citations.map((source) => [source.canonicalUrl, source]));
  const findings = grounded ? [
    ...result.report.keyDiscoveries.map((item) => ({ text: item.finding, urls: item.sourceUrls })),
    ...result.report.contentOpportunities.map((item) => ({
      text: item.suggestedHook ? `${item.proposedTopic} — ${item.suggestedHook}` : item.proposedTopic,
      urls: item.supportingSourceUrls,
    })),
    ...(result.report.winningHooks ?? []).map((item) => ({
      text: `${item.hookPattern} — ${item.exampleAngle}`,
      urls: item.sourceUrls,
    })),
  ] : [];
  const findingEvidence = findings.flatMap(({ text, urls }) => {
    const sources = urls.flatMap((url) => {
      const item = byUrl.get(url);
      return item ? [item] : [];
    });
    return sources.length ? [{ text, sources }] : [];
  });

  return NextResponse.json({
    status: grounded ? "ok" : result.report.evidenceStatus === "unavailable" ? "unavailable" : "no_records",
    naturalLanguagePrompt: parsed.data.prompt,
    filterRationale: "",
    summary: result.report.executiveSummary,
    keyFindings: findingEvidence.map(({ text }) => text),
    findingEvidence,
    caveats: [result.report.evidenceNote].filter(Boolean),
    citations,
    totalMatchedEstimate: citations.length,
    emptyReason: grounded ? "ok" : "insufficient_coverage",
    modelUsed: result.modelUsed,
    quota: result.quota,
  }, { headers: response.headers });
}
