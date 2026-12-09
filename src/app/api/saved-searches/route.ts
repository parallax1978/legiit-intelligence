import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { SearchFiltersSchema } from "@/lib/search/filters";

const CreateSchema = z.object({
  name: z.string().min(1).max(120),
  queryText: z.string().max(200).optional().default(""),
  filters: z.record(z.unknown()).optional().default({}),
  sortBy: z.string().max(40).optional().default("outlier_desc"),
  alertEnabled: z.boolean().optional().default(false),
  alertFrequency: z.enum(["off", "daily", "weekly"]).optional().default("off"),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ items: [] });

    const { data } = await db
      .from("saved_searches")
      .select("*")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    return NextResponse.json({ items: data ?? [] });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load saved searches." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await request.json();
    const parsed = CreateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid saved search payload." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const validatedFilters = SearchFiltersSchema.parse({
      ...parsed.data.filters,
      q: parsed.data.queryText,
    });

    const { data, error } = await db
      .from("saved_searches")
      .insert({
        user_id: user.id,
        name: parsed.data.name.trim(),
        query_text: validatedFilters.q,
        filters: validatedFilters,
        sort_by: validatedFilters.sortBy,
        alert_enabled: parsed.data.alertEnabled && parsed.data.alertFrequency !== "off",
        alert_frequency: parsed.data.alertEnabled ? parsed.data.alertFrequency : "off",
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: "Failed to save search." }, { status: 500 });
    }

    if (parsed.data.alertEnabled) {
      await db
        .from("user_profiles")
        .update({ email_alerts_opt_in: true })
        .eq("id", user.id);
    }

    return NextResponse.json({ item: data }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unable to create saved search." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    await db.from("saved_searches").delete().eq("id", id).eq("user_id", user.id);
    return NextResponse.json({ deleted: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unable to delete saved search." }, { status: 500 });
  }
}
