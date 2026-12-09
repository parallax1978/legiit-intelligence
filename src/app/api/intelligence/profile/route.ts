import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const ProfileSchema = z.object({
  businessDescription: z.string().max(600).default(""),
  targetAudience: z.string().max(400).default(""),
  nicheInterests: z.string().max(400).default(""),
  contentObjectives: z.string().max(400).default(""),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ profile: null });

    const { data } = await db
      .from("user_business_profiles")
      .select("business_description, target_audience, niche_interests, content_objectives, updated_at")
      .eq("user_id", user.id)
      .maybeSingle();

    return NextResponse.json({
      profile: data
        ? {
            businessDescription: data.business_description,
            targetAudience: data.target_audience,
            nicheInterests: data.niche_interests,
            contentObjectives: data.content_objectives,
            updatedAt: data.updated_at,
          }
        : null,
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load business profile." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const parsed = ProfileSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid profile fields." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const nowIso = new Date().toISOString();
    const { error } = await db.from("user_business_profiles").upsert(
      {
        user_id: user.id,
        business_description: parsed.data.businessDescription.trim(),
        target_audience: parsed.data.targetAudience.trim(),
        niche_interests: parsed.data.nicheInterests.trim(),
        content_objectives: parsed.data.contentObjectives.trim(),
        updated_at: nowIso,
      },
      { onConflict: "user_id" }
    );

    if (error) {
      return NextResponse.json({ error: "Failed to save personalization profile." }, { status: 500 });
    }

    return NextResponse.json({ saved: true, profile: parsed.data, updatedAt: nowIso });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to save business profile." }, { status: 500 });
  }
}
