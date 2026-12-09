import type { MetadataRoute } from "next";
import { getAppUrl } from "@/lib/env";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getAppUrl();
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: "hourly", priority: 1.0 },
    { url: `${baseUrl}/research`, lastModified: now, changeFrequency: "hourly", priority: 0.95 },
    { url: `${baseUrl}/search`, lastModified: now, changeFrequency: "hourly", priority: 0.8 },
    { url: `${baseUrl}/trending`, lastModified: now, changeFrequency: "hourly", priority: 0.85 },
    { url: `${baseUrl}/topics`, lastModified: now, changeFrequency: "daily", priority: 0.8 },
    { url: `${baseUrl}/grader`, lastModified: now, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/leaderboards`, lastModified: now, changeFrequency: "daily", priority: 0.75 },
    { url: `${baseUrl}/platforms`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${baseUrl}/developers`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${baseUrl}/privacy`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
    { url: `${baseUrl}/terms`, lastModified: now, changeFrequency: "monthly", priority: 0.3 },
  ];

  // Include ONLY substantive dynamic pages with real indexed content (never thin empty pages)
  const db = createServiceRoleClient();
  if (!db) return staticEntries;

  const [{ data: sessions }, { data: topics }, { data: creators }, { data: posts }] =
    await Promise.all([
      db
        .from("research_sessions")
        .select("share_slug, updated_at")
        .eq("is_public", true)
        .gte("total_verified_sources", 3)
        .order("updated_at", { ascending: false })
        .limit(100),
      db
        .from("topics")
        .select("slug, updated_at")
        .eq("active", true)
        .gte("post_count_7d", 3)
        .limit(100),
      db
        .from("profiles")
        .select("username, updated_at")
        .eq("deletion_state", "active")
        .eq("is_protected", false)
        .order("followers_count", { ascending: false, nullsFirst: false })
        .limit(250),
      db
        .from("posts")
        .select("id, updated_at")
        .eq("deletion_state", "active")
        .order("published_at", { ascending: false })
        .limit(250),
    ]);

  const dynamicEntries: MetadataRoute.Sitemap = [
    ...(sessions ?? []).map((s) => ({
      url: `${baseUrl}/research/${encodeURIComponent(String(s.share_slug))}`,
      lastModified: new Date(String(s.updated_at)),
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...(topics ?? []).map((t) => ({
      url: `${baseUrl}/topics/${encodeURIComponent(String(t.slug))}`,
      lastModified: new Date(String(t.updated_at)),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    ...(creators ?? []).map((c) => ({
      url: `${baseUrl}/creators/${encodeURIComponent(String(c.username))}`,
      lastModified: new Date(String(c.updated_at)),
      changeFrequency: "daily" as const,
      priority: 0.7,
    })),
    ...(posts ?? []).map((p) => ({
      url: `${baseUrl}/posts/${encodeURIComponent(String(p.id))}`,
      lastModified: new Date(String(p.updated_at)),
      changeFrequency: "daily" as const,
      priority: 0.6,
    })),
  ];

  return [...staticEntries, ...dynamicEntries];
}
