import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

const CreateWatchlistSchema = z.object({
  action: z.enum(["create_list", "add_creator", "remove_creator"]),
  name: z.string().min(1).max(80).optional(),
  description: z.string().max(240).optional(),
  watchlistId: z.string().uuid().optional(),
  profileId: z.string().uuid().optional(),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ items: [] });

    const { data } = await db
      .from("watchlists")
      .select(
        "id, name, description, created_at, watchlist_items(profile_id, profiles(id, username, display_name, followers_count, canonical_url, deletion_state))"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    return NextResponse.json({ items: data ?? [] });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to fetch watchlists." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const parsed = CreateWatchlistSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid watchlist payload." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    if (parsed.data.action === "create_list") {
      if (!parsed.data.name) {
        return NextResponse.json({ error: "Watchlist name is required." }, { status: 400 });
      }
      const { data, error } = await db
        .from("watchlists")
        .insert({
          user_id: user.id,
          name: parsed.data.name.trim(),
          description: parsed.data.description?.trim() ?? null,
        })
        .select("*")
        .single();
      if (error) return NextResponse.json({ error: "Failed to create watchlist." }, { status: 500 });
      return NextResponse.json({ item: data }, { status: 201 });
    }

    if (!parsed.data.watchlistId || !parsed.data.profileId) {
      return NextResponse.json(
        { error: "watchlistId and profileId are required." },
        { status: 400 }
      );
    }

    // Verify ownership of watchlist before modifying items
    const { data: owned } = await db
      .from("watchlists")
      .select("id")
      .eq("id", parsed.data.watchlistId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!owned) {
      return NextResponse.json({ error: "Watchlist not found." }, { status: 404 });
    }

    if (parsed.data.action === "add_creator") {
      await db.from("watchlist_items").upsert(
        { watchlist_id: owned.id, profile_id: parsed.data.profileId },
        { onConflict: "watchlist_id,profile_id" }
      );
      return NextResponse.json({ added: true });
    }

    await db
      .from("watchlist_items")
      .delete()
      .eq("watchlist_id", owned.id)
      .eq("profile_id", parsed.data.profileId);
    return NextResponse.json({ removed: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Watchlist update failed." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    await db.from("watchlists").delete().eq("id", id).eq("user_id", user.id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to delete watchlist." }, { status: 500 });
  }
}
