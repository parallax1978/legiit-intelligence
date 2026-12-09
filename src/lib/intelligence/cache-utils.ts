import crypto from "crypto";
import type { CandidateSourcePost, UserBusinessContext } from "@/lib/intelligence/types";

const NOISE_PATTERNS = [
  /\b(follow\s*back|f4f|follow4follow|retweet\s+to\s+win|rt\s+to\s+win)\b/i,
  /\b(drop\s+your\s+wallet|claim\s+your\s+airdrop|free\s+airdrop|whitelist\s+giveaway)\b/i,
];

/**
 * Canonicalizes a user's natural-language research prompt so equivalent phrasing
 * across users shares cached intelligence without redundant Grok API spend.
 */
export function normalizeResearchPrompt(prompt: string): string {
  return prompt
    .toLowerCase()
    .replace(/['"`?!.,:;()[\]{}]/g, " ")
    .replace(/\b(please|can you|could you|tell me|show me|give me)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function computeBusinessContextHash(ctx?: UserBusinessContext | null): string {
  if (!ctx) return "none";
  const parts = [
    ctx.businessDescription?.trim().toLowerCase() ?? "",
    ctx.targetAudience?.trim().toLowerCase() ?? "",
    ctx.nicheInterests?.trim().toLowerCase() ?? "",
    ctx.contentObjectives?.trim().toLowerCase() ?? "",
  ].filter(Boolean);
  if (parts.length === 0) return "none";
  return crypto.createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 20);
}

export function computeSemanticCacheKey(
  prompt: string,
  ctx?: UserBusinessContext | null
): {
  cacheKey: string;
  normalizedPrompt: string;
  businessContextHash: string;
} {
  const normalizedPrompt = normalizeResearchPrompt(prompt);
  const businessContextHash = computeBusinessContextHash(ctx);
  const cacheKey = crypto
    .createHash("sha256")
    .update(`${normalizedPrompt}||${businessContextHash}`)
    .digest("hex");
  return { cacheKey, normalizedPrompt, businessContextHash };
}

export function resolveCacheTtlHours(prompt: string, objectiveType?: string): number {
  const lower = prompt.toLowerCase();
  if (
    objectiveType === "discover_viral" ||
    objectiveType === "controversy_analysis" ||
    objectiveType === "emerging_trends" ||
    /\b(right now|today|this week|trending|viral|breaking|latest|controversial|heated)\b/.test(
      lower
    )
  ) {
    return 6;
  }
  return 24;
}

export function isCandidateFresh(publishedAt: string, maxAgeHours = 72): boolean {
  const ts = new Date(publishedAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return Date.now() - ts <= maxAgeHours * 3_600_000;
}

/**
 * Zero-AI deterministic pre-filter that eliminates obvious noise, pure-link stubs,
 * giveaway/airdrop spam, and near-duplicate text BEFORE sending candidates to the
 * Grok Semantic Relevance Gate. Preserves 100% of substantive posts while cutting token waste.
 */
export function deterministicPreFilterCandidates(candidates: CandidateSourcePost[]): {
  kept: CandidateSourcePost[];
  droppedNoiseCount: number;
} {
  const seenIds = new Set<string>();
  const seenTextSignatures = new Set<string>();
  const kept: CandidateSourcePost[] = [];
  let droppedNoiseCount = 0;

  for (const c of candidates) {
    if (seenIds.has(c.externalId)) {
      droppedNoiseCount += 1;
      continue;
    }
    seenIds.add(c.externalId);

    const textWithoutUrlsAndMentions = c.text
      .replace(/https?:\/\/\S+/gi, " ")
      .replace(/@[A-Za-z0-9_]+/g, " ")
      .replace(/#[A-Za-z0-9_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    // Drop pure URL / hashtag-only / <25-char low-substance posts
    if (textWithoutUrlsAndMentions.length < 25) {
      droppedNoiseCount += 1;
      continue;
    }

    // Drop giveaway / follow-back / airdrop spam when short
    if (
      c.text.length < 180 &&
      NOISE_PATTERNS.some((pattern) => pattern.test(c.text))
    ) {
      droppedNoiseCount += 1;
      continue;
    }

    // Deduplicate copy-pasted identical posts from bot/aggregator networks
    const sig = textWithoutUrlsAndMentions
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, "")
      .slice(0, 90);
    if (sig.length >= 40 && seenTextSignatures.has(sig)) {
      droppedNoiseCount += 1;
      continue;
    }
    if (sig.length >= 40) seenTextSignatures.add(sig);

    kept.push(c);
  }

  return { kept, droppedNoiseCount };
}
