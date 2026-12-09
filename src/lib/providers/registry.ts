import { getResolvedXaiApiKey, getServerEnv } from "@/lib/env";
import type { PlatformSlug } from "@/lib/supabase/types";
import {
  PlatformInDevelopmentError,
  type SocialDataProvider,
} from "@/lib/providers/types";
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
      "Live public English X discovery, creator intelligence, and trend analysis powered by the xAI Grok API (api.x.ai + native x_search).",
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
    xaiApiKey?: string;
    model?: string;
    fetchFn?: typeof fetch;
  }
): SocialDataProvider {
  if (platformSlug !== "x") {
    throw new PlatformInDevelopmentError(platformSlug);
  }

  const env = getServerEnv();
  return new XaiGrokProvider({
    apiKey: options?.xaiApiKey ?? getResolvedXaiApiKey(),
    model: options?.model ?? env.XAI_MODEL,
    fetchFn: options?.fetchFn,
  });
}
