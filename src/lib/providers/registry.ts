import { getServerEnv } from "@/lib/env";
import type { PlatformSlug } from "@/lib/supabase/types";
import {
  PlatformInDevelopmentError,
  ProviderNotConfiguredError,
  type SocialDataProvider,
} from "@/lib/providers/types";
import { XOfficialProvider } from "@/lib/providers/x-official/client";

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
    summary: "Official X API v2 public English discovery & OAuth 2.0 PKCE own-account analytics.",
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
  options?: { bearerToken?: string; fetchFn?: typeof fetch }
): SocialDataProvider {
  if (platformSlug !== "x") {
    throw new PlatformInDevelopmentError(platformSlug);
  }

  const env = getServerEnv();
  if (env.SOCIAL_DATA_PROVIDER !== "x_official") {
    throw new ProviderNotConfiguredError(
      `Unsupported SOCIAL_DATA_PROVIDER=${env.SOCIAL_DATA_PROVIDER}. Launch requires x_official.`
    );
  }

  const bearerToken = options?.bearerToken ?? env.X_BEARER_TOKEN;
  return new XOfficialProvider({
    bearerToken,
    fetchFn: options?.fetchFn,
  });
}
