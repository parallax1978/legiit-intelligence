import { getServerEnv } from "@/lib/env";

export type IntelligenceTaskType =
  | "intent_plan"
  | "relevance_gate"
  | "x_search_orchestration"
  | "topic_classification"
  | "report_synthesis"
  | "content_generation"
  | "creator_assessment";

/**
 * Official xAI Grok API token pricing per 1M tokens (USD) from docs.x.ai/developers/pricing.
 */
export const XAI_MODEL_PRICING_PER_MILLION: Record<
  string,
  { input: number; cachedInput: number; output: number }
> = {
  "grok-4.20-0309-non-reasoning": { input: 1.25, cachedInput: 0.2, output: 2.5 },
  "grok-4.20-0309-reasoning": { input: 1.25, cachedInput: 0.2, output: 2.5 },
  "grok-4.20-multi-agent-0309": { input: 1.25, cachedInput: 0.2, output: 2.5 },
  "grok-4.3": { input: 1.25, cachedInput: 0.2, output: 2.5 },
  "grok-4.5": { input: 2.0, cachedInput: 0.3, output: 6.0 },
  "grok-4.6": { input: 2.0, cachedInput: 0.5, output: 6.0 },
  "grok-4.7": { input: 2.0, cachedInput: 0.5, output: 6.0 },
};

export const XAI_TOOL_UNIT_PRICING = {
  xPostFetchedUsd: 0.005, // $5.00 / 1,000 posts fetched
  xUserProfileFetchedUsd: 0.01, // $10.00 / 1,000 user profiles fetched
} as const;

/**
 * Task-complexity model router:
 * - Fast structured/classification/filtering/tool-orchestration tasks ALWAYS use
 *   `grok-4.20-0309-non-reasoning` ($1.25/$2.50 per 1M, $0.20 cached, zero reasoning token overhead).
 * - Deep synthesis/original content defaults to `grok-4.20-0309-non-reasoning` (37.5–58% cheaper than
 *   grok-4.7) and supports optional `XAI_SYNTHESIS_MODEL` override if the owner explicitly opts into
 *   `grok-4.3` or `grok-4.7`.
 */
export function resolveModelForTask(task: IntelligenceTaskType): string {
  const env = getServerEnv();
  const baseFastModel = env.XAI_MODEL || "grok-4.20-0309-non-reasoning";
  const synthesisOverride = process.env.XAI_SYNTHESIS_MODEL?.trim();

  switch (task) {
    case "intent_plan":
    case "relevance_gate":
    case "x_search_orchestration":
    case "topic_classification":
    case "creator_assessment":
      return baseFastModel;
    case "report_synthesis":
    case "content_generation":
      return synthesisOverride || baseFastModel;
  }
}

export function computeCostBreakdown(params: {
  model: string;
  inputTokens: number;
  cachedTokens?: number;
  outputTokens: number;
  reasoningTokens?: number;
  xPostsFetched?: number;
  xUsersFetched?: number;
  costInUsdTicks?: number | null;
}): {
  actualCostUsd: number | null;
  estimatedCostUsd: number;
  costSource: "provider_reported" | "estimated";
} {
  const ticks = params.costInUsdTicks;
  if (typeof ticks === "number" && Number.isFinite(ticks) && ticks > 0) {
    const exact = Number((ticks / 1e10).toFixed(6));
    return {
      actualCostUsd: exact,
      estimatedCostUsd: exact,
      costSource: "provider_reported",
    };
  }

  const rates =
    XAI_MODEL_PRICING_PER_MILLION[params.model] ??
    XAI_MODEL_PRICING_PER_MILLION["grok-4.20-0309-non-reasoning"]!;
  const cached = Math.max(0, Math.min(params.cachedTokens ?? 0, params.inputTokens));
  const uncachedInput = Math.max(0, params.inputTokens - cached);
  const totalOut = Math.max(0, params.outputTokens + (params.reasoningTokens ?? 0));

  const tokenUsd =
    (uncachedInput / 1_000_000) * rates.input +
    (cached / 1_000_000) * rates.cachedInput +
    (totalOut / 1_000_000) * rates.output;

  const toolUsd =
    (params.xPostsFetched ?? 0) * XAI_TOOL_UNIT_PRICING.xPostFetchedUsd +
    (params.xUsersFetched ?? 0) * XAI_TOOL_UNIT_PRICING.xUserProfileFetchedUsd;

  return {
    actualCostUsd: null,
    estimatedCostUsd: Number((tokenUsd + toolUsd).toFixed(6)),
    costSource: "estimated",
  };
}
