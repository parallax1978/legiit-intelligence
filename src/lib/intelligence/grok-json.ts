import "server-only";
import { z } from "zod";
import { getResolvedXaiApiKey } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { sanitizeUntrustedPostForPrompt } from "@/lib/ai/client";
import {
  computeCostBreakdown,
  resolveModelForTask,
  type IntelligenceTaskType,
} from "@/lib/intelligence/model-router";

export interface GrokStructuredCallResult<T> {
  data: T;
  model: string;
  tokensIn: number;
  cachedTokens: number;
  tokensOut: number;
  reasoningTokens: number;
  actualCostUsd: number | null;
  costUsd: number;
  costSource: "provider_reported" | "estimated" | "cached";
  cached: boolean;
  latencyMs: number;
}

export function sanitizeUntrustedBlock(text: string, maxLen = 450): string {
  return sanitizeUntrustedPostForPrompt(text).slice(0, maxLen);
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace
      ? candidate.slice(firstBrace, lastBrace + 1)
      : candidate;
  return JSON.parse(slice);
}

/**
 * Shared resilient xAI Grok JSON completion caller (`POST https://api.x.ai/v1/chat/completions`).
 * - Routes model by task complexity via `resolveModelForTask`.
 * - Supports optional deterministic DB response caching (`ai_classification_cache`) with cache-hit telemetry.
 * - Captures exact input, cached, output, and reasoning tokens plus provider-reported `cost_in_usd_ticks`.
 */
export async function callGrokStructuredJson<S extends z.ZodTypeAny>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: S;
  operation: string;
  taskType?: IntelligenceTaskType;
  temperature?: number;
  maxTokens?: number;
  userId?: string | null;
  sessionId?: string | null;
  agentType?: string | null;
  jobId?: string | null;
  timeoutMs?: number;
  cacheKey?: {
    contentHash: string;
    promptVersion: string;
    taskType: "topic_classification" | "research_filter";
  };
  fetchFn?: typeof fetch;
}): Promise<GrokStructuredCallResult<z.infer<S>>> {
  const apiKey = getResolvedXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not configured. Add XAI_API_KEY to run Grok intelligence.");
  }

  const model = resolveModelForTask(params.taskType ?? "intent_plan");
  const db = createServiceRoleClient();

  // Check deterministic cache before calling xAI API ($0.00 cost on hit)
  if (params.cacheKey && db) {
    try {
      const { data: cachedRow } = await db
        .from("ai_classification_cache")
        .select("result")
        .eq("content_hash", params.cacheKey.contentHash)
        .eq("model_name", model)
        .eq("prompt_version", params.cacheKey.promptVersion)
        .eq("task_type", params.cacheKey.taskType)
        .maybeSingle();

      if (cachedRow?.result) {
        const parsed = params.schema.safeParse(cachedRow.result);
        if (parsed.success) {
          await db.from("provider_usage").insert({
            provider: "xai_grok",
            model_name: model,
            endpoint: "/v1/chat/completions",
            operation: params.operation,
            request_count: 0,
            records_returned: 1,
            tokens_in: 0,
            tokens_out: 0,
            cached_tokens: 0,
            reasoning_tokens: 0,
            http_status: 200,
            latency_ms: 1,
            actual_cost_usd: 0,
            estimated_cost_usd: 0,
            cost_source: "cached",
            cache_hit: true,
            user_id: params.userId ?? null,
            session_id: params.sessionId ?? null,
            agent_type: params.agentType ?? null,
            job_id: params.jobId ?? null,
          });
          return {
            data: parsed.data,
            model,
            tokensIn: 0,
            cachedTokens: 0,
            tokensOut: 0,
            reasoningTokens: 0,
            actualCostUsd: 0,
            costUsd: 0,
            costSource: "cached",
            cached: true,
            latencyMs: 1,
          };
        }
      }
    } catch {
      // Fall through to live API call
    }
  }

  const fetchFn = params.fetchFn ?? fetch;
  const started = Date.now();

  const res = await fetchFn("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature: params.temperature ?? 0.2,
      ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(params.timeoutMs ?? 25_000),
  });

  const latencyMs = Date.now() - started;
  const payload = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
      completion_tokens_details?: { reasoning_tokens?: number };
      cost_in_usd_ticks?: number;
    };
    error?: string | { message?: string };
  };

  if (!res.ok) {
    const msg =
      typeof payload.error === "string"
        ? payload.error
        : payload.error?.message ?? `xAI Grok API returned HTTP ${res.status}`;
    if (res.status === 402 || (res.status === 403 && /credits|spending limit|balance/i.test(msg))) {
      throw new Error(
        `xAI Grok credits exhausted (${msg}). Replenish credits at https://console.x.ai.`
      );
    }
    throw new Error(msg);
  }

  const rawContent = payload.choices?.[0]?.message?.content ?? "{}";
  const tokensIn = payload.usage?.prompt_tokens ?? 0;
  const cachedTokens = payload.usage?.prompt_tokens_details?.cached_tokens ?? 0;
  const tokensOut = payload.usage?.completion_tokens ?? 0;
  const reasoningTokens = payload.usage?.completion_tokens_details?.reasoning_tokens ?? 0;

  const cost = computeCostBreakdown({
    model,
    inputTokens: tokensIn,
    cachedTokens,
    outputTokens: tokensOut,
    reasoningTokens,
    costInUsdTicks: payload.usage?.cost_in_usd_ticks,
  });

  if (db) {
    try {
      await db.from("provider_usage").insert({
        provider: "xai_grok",
        model_name: model,
        endpoint: "/v1/chat/completions",
        operation: params.operation,
        request_count: 1,
        records_returned: 1,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        cached_tokens: cachedTokens,
        reasoning_tokens: reasoningTokens,
        http_status: res.status,
        latency_ms: latencyMs,
        actual_cost_usd: cost.actualCostUsd,
        estimated_cost_usd: cost.estimatedCostUsd,
        cost_source: cost.costSource,
        cache_hit: false,
        user_id: params.userId ?? null,
        session_id: params.sessionId ?? null,
        agent_type: params.agentType ?? null,
        job_id: params.jobId ?? null,
      });
    } catch {
      // Never block research on telemetry insert
    }
  }

  const parsedJson = extractJsonObject(rawContent);
  const validated = params.schema.parse(parsedJson);

  if (db && params.cacheKey) {
    try {
      await db.from("ai_classification_cache").upsert(
        {
          content_hash: params.cacheKey.contentHash,
          model_name: model,
          prompt_version: params.cacheKey.promptVersion,
          task_type: params.cacheKey.taskType,
          result: validated as Record<string, unknown>,
          tokens_in: tokensIn,
          tokens_out: tokensOut,
          estimated_cost_usd: cost.estimatedCostUsd,
        },
        { onConflict: "content_hash,model_name,prompt_version,task_type" }
      );
    } catch {
      // Never block research on cache upsert
    }
  }

  return {
    data: validated,
    model,
    tokensIn,
    cachedTokens,
    tokensOut,
    reasoningTokens,
    actualCostUsd: cost.actualCostUsd,
    costUsd: cost.estimatedCostUsd,
    costSource: cost.costSource,
    cached: false,
    latencyMs,
  };
}
