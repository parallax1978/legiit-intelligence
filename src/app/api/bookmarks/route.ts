import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

const BookmarkSchema = z.object({
  postId: z.string().uuid(),
  collectionName: z.string().min(1).max(60).optional().default("General"),
  notes: z.string().max(500).optional(),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ items: [] });

    const { data } = await db
      .from("bookmarks")
      .select(
        "id, collection_name, notes, created_at, posts!inner(id, external_id, text, canonical_url, published_at, latest_engagement, latest_impressions, deletion_state, profiles(username, display_name))"
      )
      .eq("user_id", user.id)
      .eq("posts.deletion_state", "active")
      .order("created_at", { ascending: false });

    return NextResponse.json({ items: data ?? [] });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load bookmarks." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const parsed = BookmarkSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid bookmark payload." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const { data, error } = await db
      .from("bookmarks")
      .upsert(
        {
          user_id: user.id,
          post_id: parsed.data.postId,
          collection_name: parsed.data.collectionName,
          notes: parsed.data.notes ?? null,
        },
        { onConflict: "user_id,post_id" }
      )
      .select("*")
      .single();

    if (error) return NextResponse.json({ error: "Could not save bookmark." }, { status: 500 });
    return NextResponse.json({ item: data }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to bookmark post." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const postId = new URL(request.url).searchParams.get("postId");
    if (!postId) return NextResponse.json({ error: "Missing postId." }, { status: 400 });

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    await db.from("bookmarks").delete().eq("post_id", postId).eq("user_id", user.id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to remove bookmark." }, { status: 500 });
  }
}
