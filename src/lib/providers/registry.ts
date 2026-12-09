import { getResolvedXaiApiKey, getServerEnv } from "@/lib/env";
import type { PlatformSlug } from "@/lib/supabase/types";
import {
  PlatformInDevelopmentError,
  type SocialDataProvider,
} from "@/lib/providers/types";
import { XOfficialProvider } from "@/lib/providers/x-official/client";
import { XaiGrokProvider } from "@/lib/providers/xai-grok/client";

export const PLATFORM_CATALOG: Array<{
  slug: PlatformSlug;
  name: string;
  status: "active" | "in_development";
  summary: string;
}> = [
  {
    slug: "x",
    name: "X",
    status: "active",
    summary:
      "First-party X discovery powered by xAI Grok API (x_search) with replaceable Official X API v2 adapter.",
  },
  {
    slug: "facebook",
    name: "Facebook",
    status: "in_development",
    summary: "In Development — public post research adapter scheduled after X launch.",
  },
  {
    slug: "instagram",
    name: "Instagram",
    status: "in_development",
    summary: "In Development — creator reels & post research adapter scheduled after X launch.",
  },
  {
    slug: "tiktok",
    name: "TikTok",
    status: "in_development",
    summary: "In Development — short-form video intelligence adapter scheduled after X launch.",
  },
  {
    slug: "youtube",
    name: "YouTube",
    status: "in_development",
    summary: "In Development — channel & video outlier adapter scheduled after X launch.",
  },
];

export function isPlatformActive(slug: PlatformSlug): boolean {
  return slug === "x";
}

export function getSocialDataProvider(
  platformSlug: PlatformSlug = "x",
  options?: {
    providerOverride?: "xai_grok" | "x_official";
    bearerToken?: string;
    xaiApiKey?: string;
    fetchFn?: typeof fetch;
  }
): SocialDataProvider {
  if (platformSlug !== "x") {
    throw new PlatformInDevelopmentError(platformSlug);
  }

  const env = getServerEnv();
  const activeProvider = options?.providerOverride ?? env.SOCIAL_DATA_PROVIDER;

  if (activeProvider === "xai_grok") {
    return new XaiGrokProvider({
      apiKey: options?.xaiApiKey ?? getResolvedXaiApiKey(),
      model: env.XAI_MODEL,
      fetchFn: options?.fetchFn,
    });
  }

  return new XOfficialProvider({
    bearerToken: options?.bearerToken ?? env.X_BEARER_TOKEN,
    fetchFn: options?.fetchFn,
  });
}
