import "server-only";
import { z } from "zod";
import { getResolvedXaiApiKey, getServerEnv } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { estimateGrokAiCostUsd, sanitizeUntrustedPostForPrompt } from "@/lib/ai/client";

export interface GrokStructuredCallResult<T> {
  data: T;
  model: string;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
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
 * Tracks exact spend from `cost_in_usd_ticks` in `provider_usage` and enforces Zod output contracts.
 */
export async function callGrokStructuredJson<S extends z.ZodTypeAny>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: S;
  operation: string;
  temperature?: number;
  maxTokens?: number;
  fetchFn?: typeof fetch;
}): Promise<GrokStructuredCallResult<z.infer<S>>> {
  const apiKey = getResolvedXaiApiKey();
  if (!apiKey) {
    throw new Error("XAI_API_KEY is not configured. Add XAI_API_KEY to run Grok intelligence.");
  }

  const env = getServerEnv();
  const model = env.XAI_MODEL || "grok-4.20-0309-non-reasoning";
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
  });

  const latencyMs = Date.now() - started;
  const payload = (await res.json().catch(() => ({}))) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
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
  const tokensOut = payload.usage?.completion_tokens ?? 0;
  const costUsd = estimateGrokAiCostUsd(tokensIn, tokensOut, payload.usage?.cost_in_usd_ticks);

  const parsedJson = extractJsonObject(rawContent);
  const validated = params.schema.parse(parsedJson);

  const db = createServiceRoleClient();
  if (db) {
    try {
      await db.from("provider_usage").insert({
        provider: "xai_grok",
        endpoint: "/v1/chat/completions",
        operation: params.operation,
        request_count: 1,
        records_returned: 1,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
        http_status: res.status,
        latency_ms: latencyMs,
        estimated_cost_usd: costUsd,
      });
    } catch {
      // Never block research on telemetry insert
    }
  }

  return {
    data: validated,
    model,
    tokensIn,
    tokensOut,
    costUsd,
    latencyMs,
  };
}
