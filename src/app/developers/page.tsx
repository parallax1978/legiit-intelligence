import type { Metadata } from "next";
import Link from "next/link";
import { Code2, KeyRound, Terminal } from "lucide-react";
import { getAppUrl } from "@/lib/env";

export const metadata: Metadata = {
  title: "REST API & Read-Only MCP Documentation",
  description:
    "Authenticate with scoped hashed API tokens to query Legiit Intelligence via REST (/api/v1/*) or Model Context Protocol (/api/mcp).",
  alternates: { canonical: "/developers" },
};

export default function DevelopersPage() {
  const appUrl = getAppUrl();

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#8A12DC] dark:text-[#F472C4]">
          <Code2 className="h-4 w-4" /> Developer Platform
        </div>
        <h1 className="text-3xl font-bold text-[#101828] dark:text-white">
          REST API & Read-Only MCP Server
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3] max-w-2xl">
          Programmatically query public English X research data and deterministic outlier
          metrics using scoped, SHA-256 hashed Bearer tokens. Enforces the same quotas,
          authorization, and X attribution compliance as the web interface.
        </p>
      </div>

      <div className="surface-card rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2 font-semibold text-[#101828] dark:text-white">
          <KeyRound className="h-4 w-4 text-[#8A12DC] dark:text-[#F472C4]" />
          Authentication & Scopes
        </div>
        <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">
          Create scoped API tokens from your{" "}
          <Link href="/account/tokens" className="text-[#8A12DC] dark:text-[#F472C4] underline">
            Developer tokens
          </Link>
          . Supported read-only scopes: <code>search:read</code>, <code>creators:read</code>,{" "}
          <code>trends:read</code>, <code>posts:read</code>, <code>mcp:read</code>.
        </p>
        <p className="text-xs text-[#667085] dark:text-[#98A2B3]">
          Redistribution compliance: When <code>public_redistribution_enabled</code> is off, API
          and MCP responses return Post IDs, canonical <code>x.com</code> URLs, and derived
          deterministic analytics without bulk raw post text redistribution.
        </p>
      </div>

      <section className="surface-card rounded-2xl p-6 space-y-4">
        <h2 className="text-lg font-bold text-[#101828] dark:text-white">
          REST Endpoints (v1)
        </h2>
        <div className="space-y-3 text-xs font-mono">
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
            <span className="font-bold text-[#8A12DC] dark:text-[#F472C4]">GET</span>{" "}
            {`${appUrl}/api/v1/search?q=seo&minOutlier=2&sortBy=outlier_desc`}
          </div>
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
            <span className="font-bold text-[#8A12DC] dark:text-[#F472C4]">GET</span>{" "}
            {`${appUrl}/api/v1/creators/{username}`}
          </div>
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
            <span className="font-bold text-[#8A12DC] dark:text-[#F472C4]">GET</span>{" "}
            {`${appUrl}/api/v1/posts/{id}`}
          </div>
          <div className="rounded-xl bg-[#F8F9FC] dark:bg-[#0B111E] p-3.5">
            <span className="font-bold text-[#8A12DC] dark:text-[#F472C4]">GET</span>{" "}
            {`${appUrl}/api/v1/trends?windowHours=24`}
          </div>
        </div>
      </section>

      <section className="surface-card rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Terminal className="h-5 w-5 text-[#8A12DC] dark:text-[#F472C4]" />
          <h2 className="text-lg font-bold text-[#101828] dark:text-white">
            Read-Only MCP Endpoint (JSON-RPC 2.0)
          </h2>
        </div>
        <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">
          Endpoint: <code>POST {appUrl}/api/mcp</code> with header{" "}
          <code>Authorization: Bearer li_live_...</code>. Exposes 4 read-only tools:{" "}
          <code>search_posts</code>, <code>get_creator_details</code>,{" "}
          <code>get_topic_trends</code>, and <code>get_post_metrics</code>.
        </p>
        <pre className="overflow-x-auto rounded-xl bg-[#101828] text-[#F2F4F7] p-4 text-xs leading-relaxed">
{`curl -X POST "${appUrl}/api/mcp" \\
  -H "Authorization: Bearer YOUR_SCOPED_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "search_posts",
      "arguments": { "q": "SEO", "sortBy": "outlier_desc", "limit": 10 }
    }
  }'`}
        </pre>
      </section>
    </div>
  );
}
