import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, authenticateScopedApiToken } from "@/lib/auth/session";
import { checkAndConsumeQuota } from "@/lib/quotas/limiter";
import { executePostSearch } from "@/lib/search/filters";
import { getCreatorDetailByUsername, getPostDetailById } from "@/lib/search/details";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { computeTopicTrend } from "@/lib/scoring/engine";

const JsonRpcRequestSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string(),
  params: z.record(z.unknown()).optional().default({}),
});

export const MCP_READ_ONLY_TOOLS = [
  {
    name: "search_posts",
    description:
      "Read-only search of indexed public English X posts, including verified standouts and observed engagement.",
    inputSchema: {
      type: "object",
      properties: {
        q: { type: "string", description: "Search keywords" },
        topic: { type: "string", description: "Topic slug" },
        author: { type: "string", description: "X username without @" },
        contentFormat: {
          type: "string",
          enum: ["text", "image", "video", "link", "thread", "poll", "quote", "other"],
        },
        minOutlier: { type: "number", description: "Minimum verified multiple of the creator’s baseline" },
        exceptionalOnly: { type: "boolean", description: "Return only posts with verified exceptional performance evidence" },
        minEngagement: { type: "number" },
        sortBy: {
          type: "string",
          enum: [
            "outlier_desc",
            "velocity_desc",
            "acceleration_desc",
            "engagement_desc",
            "views_desc",
            "likes_desc",
            "recent_desc",
          ],
        },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
  },
  {
    name: "get_creator_details",
    description:
      "Read-only creator profile, follower growth snapshots, format breakdown, and factual grade from indexed X data.",
    inputSchema: {
      type: "object",
      required: ["username"],
      properties: {
        username: { type: "string", description: "X handle" },
      },
    },
  },
  {
    name: "get_topic_trends",
    description:
      "Read-only equal-window trend comparison across indexed English topics with independent creator counts and coverage caveats.",
    inputSchema: {
      type: "object",
      properties: {
        windowHours: { type: "integer", minimum: 1, maximum: 720 },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: "get_post_metrics",
    description:
      "Read-only timestamped metric snapshots and deterministic score breakdown for an indexed X post ID.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string", description: "Legiit Intelligence UUID or X post external ID" },
      },
    },
  },
] as const;

export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 }
    );
  }

  const parsed = JsonRpcRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request" } },
      { status: 400 }
    );
  }

  const { id = null, method, params } = parsed.data;

  // Enforce real scoped token auth + quotas identically to REST & Web
  let token;
  try {
    token = await authenticateScopedApiToken(request, "mcp:read");
  } catch (err) {
    const status = err instanceof AuthError ? err.status : 401;
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32001,
          message: err instanceof Error ? err.message : "Unauthorized",
        },
      },
      { status }
    );
  }

  const quota = await checkAndConsumeQuota({
    subjectKey: `user:${token.userId}`,
    quotaType: "mcp_request",
    limit: token.dailyApiQuota,
  });
  if (!quota.allowed) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id,
        error: { code: -32029, message: "Daily MCP/API quota exceeded." },
      },
      { status: 429 }
    );
  }

  if (method === "initialize") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        serverInfo: { name: "legiit-intelligence-mcp", version: "1.0.0" },
        capabilities: { tools: {} },
      },
    });
  }

  if (method === "tools/list") {
    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      result: { tools: MCP_READ_ONLY_TOOLS },
    });
  }

  if (method === "tools/call") {
    const toolName = String(params.name ?? "");
    const args = (params.arguments as Record<string, unknown> | undefined) ?? {};
    const db = createServiceRoleClient();
    const { data: flag } = db
      ? await db
          .from("feature_flags")
          .select("enabled")
          .eq("key", "public_redistribution_enabled")
          .maybeSingle()
      : { data: null };
    const allowHydratedText = Boolean(flag?.enabled);

    if (toolName === "search_posts") {
      const res = await executePostSearch({
        ...args,
        platform: "x",
        limit: Math.min(25, Number(args.limit ?? 10) || 10),
      });
      const payload = {
        items: res.items.map((item) => ({
          id: item.id,
          external_id: item.external_id,
          canonical_url: item.canonical_url,
          author_username: item.author.username,
          published_at: item.published_at,
          text: allowHydratedText ? item.text : null,
          engagement: item.latest_engagement,
          impressions: item.latest_impressions,
          score: item.score,
          performance_qualification: item.performanceQualification ?? null,
        })),
        emptyReason: res.emptyReason,
        coverageCaveat: res.coverageCaveat,
        redistributionMode: allowHydratedText ? "hydrated" : "id_and_derived_analytics_only",
      };
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(payload) }] },
      });
    }

    if (toolName === "get_creator_details") {
      const username = String(args.username ?? "");
      const detail = await getCreatorDetailByUsername(username);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                detail
                  ? {
                      profile: detail.profile,
                      growth: detail.growth,
                      grade: detail.grade,
                      formatBreakdown: detail.formatBreakdown,
                    }
                  : { found: false, username }
              ),
            },
          ],
        },
      });
    }

    if (toolName === "get_topic_trends") {
      const windowHours = Math.max(1, Math.min(720, Number(args.windowHours ?? 24) || 24));
      const limit = Math.max(1, Math.min(50, Number(args.limit ?? 15) || 15));
      const { data } = db
        ? await db.rpc("get_topic_trends", { p_window_hours: windowHours, p_limit: limit })
        : { data: [] };
      const trends = (Array.isArray(data) ? data : []).map((r: Record<string, unknown>) => ({
        slug: r.slug,
        name: r.name,
        category: r.category,
        currentPosts: Number(r.current_posts ?? 0),
        previousPosts: Number(r.previous_posts ?? 0),
        evaluation: computeTopicTrend({
          windowHours,
          currentPosts: Number(r.current_posts ?? 0),
          previousPosts: Number(r.previous_posts ?? 0),
          currentCreators: Number(r.current_creators ?? 0),
          previousCreators: Number(r.previous_creators ?? 0),
          currentEngagement: Number(r.current_engagement ?? 0),
          previousEngagement: Number(r.previous_engagement ?? 0),
        }),
      }));
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify({ windowHours, trends }) }] },
      });
    }

    if (toolName === "get_post_metrics") {
      const postId = String(args.id ?? "");
      const detail = await getPostDetailById(postId);
      return NextResponse.json({
        jsonrpc: "2.0",
        id,
        result: {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                detail
                  ? {
                      id: detail.post.id,
                      external_id: detail.post.external_id,
                      canonical_url: detail.post.canonical_url,
                      text: allowHydratedText ? detail.post.text : null,
                      score: detail.post.score,
                      performance_qualification: detail.post.performanceQualification ?? null,
                      snapshots: detail.snapshots,
                    }
                  : { found: false, id: postId }
              ),
            },
          ],
        },
      });
    }

    return NextResponse.json({
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Unknown read-only MCP tool: ${toolName}` },
    });
  }

  return NextResponse.json({
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Unsupported MCP method: ${method}` },
  });
}
