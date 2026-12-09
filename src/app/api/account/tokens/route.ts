import { NextResponse } from "next/server";
import { z } from "zod";
import { AuthError, requireAuthenticatedUser } from "@/lib/auth/session";
import { generateScopedApiToken } from "@/lib/crypto/tokens";
import { createServiceRoleClient } from "@/lib/supabase/server";

const ALLOWED_SCOPES = [
  "search:read",
  "creators:read",
  "trends:read",
  "posts:read",
  "mcp:read",
] as const;

const CreateTokenSchema = z.object({
  name: z.string().min(2).max(80),
  scopes: z.array(z.enum(ALLOWED_SCOPES)).min(1).default([...ALLOWED_SCOPES]),
  expiresInDays: z.number().int().min(1).max(365).optional(),
});

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ items: [] });

    const { data } = await db
      .from("api_tokens")
      .select(
        "id, name, token_prefix, scopes, rate_limit_per_hour, last_used_at, expires_at, revoked_at, created_at"
      )
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    return NextResponse.json({ items: data ?? [] });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Failed to load API tokens." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const parsed = CreateTokenSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid token request." }, { status: 400 });
    }

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const { rawToken, prefix, hash } = generateScopedApiToken();
    const expiresAt = parsed.data.expiresInDays
      ? new Date(Date.now() + parsed.data.expiresInDays * 86_400_000).toISOString()
      : null;

    const { data, error } = await db
      .from("api_tokens")
      .insert({
        user_id: user.id,
        name: parsed.data.name.trim(),
        token_prefix: prefix,
        token_hash: hash,
        scopes: parsed.data.scopes,
        expires_at: expiresAt,
      })
      .select("id, name, token_prefix, scopes, rate_limit_per_hour, expires_at, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: "Failed to create API token." }, { status: 500 });
    }

    await db.from("audit_events").insert({
      actor_user_id: user.id,
      actor_type: "user",
      action: "api_token_created",
      target_type: "api_token",
      target_id: data.id,
      metadata: { scopes: parsed.data.scopes },
    });

    // Plaintext token returned ONCE at creation; only SHA-256 hash is stored
    return NextResponse.json({ token: data, plaintextToken: rawToken }, { status: 201 });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unable to create token." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const id = new URL(request.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing token id." }, { status: 400 });

    const db = createServiceRoleClient();
    if (!db) return NextResponse.json({ error: "Database unavailable." }, { status: 503 });

    const { data: revoked, error } = await db
      .from("api_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();

    if (error) return NextResponse.json({ error: "Unable to revoke token." }, { status: 500 });
    if (!revoked) return NextResponse.json({ error: "Token not found." }, { status: 404 });

    await db.from("audit_events").insert({
      actor_user_id: user.id,
      actor_type: "user",
      action: "api_token_revoked",
      target_type: "api_token",
      target_id: id,
    });

    return NextResponse.json({ revoked: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return NextResponse.json({ error: "Unable to revoke token." }, { status: 500 });
  }
}
