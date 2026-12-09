import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { getSocialDataProvider } from "@/lib/providers/registry";
import { assertCollectionAllowed, recordProviderUsage } from "@/lib/ingestion/pipeline";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { sanitizeUsername } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TrackHandleSchema = z.object({
  username: z.string().min(1).max(30).optional(),
  accountId: z.string().uuid().optional(),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ accounts: [], metrics: [] });

    const [{ data: accounts }, { data: metrics }] = await Promise.all([
      db
        .from("connected_accounts")
        .select(
          "id, external_user_id, username, display_name, granted_scopes, status, last_synced_at, sync_error, created_at"
        )
        .eq("user_id", user.id)
        .order("created_at", { ascending: false }),
      db
        .from("private_account_metrics")
        .select(
          "id, connected_account_id, external_post_id, post_text_excerpt, published_at, observed_at, impressions, likes, replies, reposts, quotes, bookmarks, url_link_clicks, user_profile_clicks, metric_scope, authorized_fields"
        )
        .eq("user_id", user.id)
        .order("published_at", { ascending: false })
        .limit(50),
    ]);

    return NextResponse.json({
      accounts: accounts ?? [],
      metrics: metrics ?? [],
      isolationNotice:
        "Tracked own-handle snapshots are isolated to your account via RLS and refreshed via xAI Grok x_search. Non-public X click metrics are strictly Unavailable.",
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load tracked handle analytics." }, { status: 500 });
  }
}

/**
 * Links or refreshes a logged-in user's own public X @handle via xAI Grok x_search.
 * Stores verified public metrics (impressions, likes, replies, reposts, quotes, bookmarks)
 * isolated to user_id via RLS; private-only fields (URL clicks, profile clicks) remain NULL.
 */
export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    await assertCollectionAllowed();

    let body: unknown = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }
    const parsed = TrackHandleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) {
      return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
    }

    const { data: xPlatform } = await db
      .from("platforms")
      .select("id")
      .eq("slug", "x")
      .single();
    if (!xPlatform) {
      return NextResponse.json({ error: "Platform row for X missing." }, { status: 500 });
    }

    let targetUsername = sanitizeUsername(parsed.data.username ?? "");
    let accountId = parsed.data.accountId ?? null;

    if (!targetUsername) {
      const query = db
        .from("connected_accounts")
        .select("id, username")
        .eq("user_id", user.id)
        .eq("status", "connected");
      const { data: existingAcc } = accountId
        ? await query.eq("id", accountId).maybeSingle()
        : await query.limit(1).maybeSingle();

      if (!existingAcc) {
        return NextResponse.json(
          { error: "Enter a public X @handle to track your creator metrics." },
          { status: 400 }
        );
      }
      targetUsername = sanitizeUsername(String(existingAcc.username));
      accountId = String(existingAcc.id);
    }

    const provider = getSocialDataProvider("x");
    const lookup = await provider.lookupProfileByUsername(targetUsername);
    await recordProviderUsage(lookup.usage, {
      uniqueRecordsIngested: lookup.profile ? 1 : 0,
    });

    if (!lookup.profile) {
      return NextResponse.json(
        { error: `Public X profile @${targetUsername} could not be found via Grok x_search.` },
        { status: 404 }
      );
    }
    if (lookup.profile.isProtected) {
      return NextResponse.json(
        { error: `@${targetUsername} is protected on X and cannot be tracked publicly.` },
        { status: 403 }
      );
    }

    const observedAt = new Date().toISOString();
    const { data: upsertedAccount, error: accErr } = await db
      .from("connected_accounts")
      .upsert(
        {
          user_id: user.id,
          platform_id: xPlatform.id,
          external_user_id: lookup.profile.externalId,
          username: lookup.profile.username,
          display_name: lookup.profile.displayName,
          granted_scopes: ["grok_x_search:public_posts"],
          access_token_encrypted: null,
          status: "connected",
          last_synced_at: observedAt,
          sync_error: null,
          updated_at: observedAt,
        },
        { onConflict: "user_id,platform_id,external_user_id" }
      )
      .select("id, username")
      .single();

    if (accErr || !upsertedAccount) {
      return NextResponse.json({ error: "Failed to save tracked X handle." }, { status: 500 });
    }

    const timeline = await provider.getUserTimeline(lookup.profile.externalId, {
      maxResults: 10,
    });
    await recordProviderUsage(timeline.usage, {
      uniqueRecordsIngested: timeline.posts.length,
    });

    for (const p of timeline.posts) {
      await db.from("private_account_metrics").insert({
        user_id: user.id,
        connected_account_id: upsertedAccount.id,
        external_post_id: p.externalId,
        post_text_excerpt: p.text.slice(0, 220),
        published_at: p.publishedAt,
        observed_at: observedAt,
        impressions: p.metrics.impressions,
        likes: p.metrics.likes,
        replies: p.metrics.replies,
        reposts: p.metrics.reposts,
        quotes: p.metrics.quotes,
        bookmarks: p.metrics.bookmarks,
        url_link_clicks: null,
        user_profile_clicks: null,
        metric_scope: "public",
        authorized_fields: p.metrics.rawMetricKeys,
      });
    }

    return NextResponse.json({
      accountId: upsertedAccount.id,
      username: upsertedAccount.username,
      syncedCount: timeline.posts.length,
      note: `Synced ${timeline.posts.length} verified public English posts for @${upsertedAccount.username} via xAI Grok x_search. Private-only X click metrics remain Unavailable.`,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to sync tracked X handle via Grok x_search.",
      },
      { status: 502 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing tracked handle id." }, { status: 400 });
    }
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    await db
      .from("private_account_metrics")
      .delete()
      .eq("connected_account_id", id)
      .eq("user_id", user.id);

    await db
      .from("connected_accounts")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    return NextResponse.json({ removed: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to remove tracked X handle." }, { status: 500 });
  }
}
