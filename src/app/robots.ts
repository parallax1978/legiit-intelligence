import type { MetadataRoute } from "next";
import { getAppUrl } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getAppUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/search", "/trending", "/topics", "/grader", "/leaderboards", "/platforms", "/developers", "/privacy", "/terms"],
        disallow: ["/admin", "/account", "/saved", "/api/"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
