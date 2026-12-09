import { NextResponse } from "next/server";
import { authPath, RECOVERY_COOKIE, RECOVERY_PATH, researchDestination } from "@/lib/auth/redirects";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const flowId = url.searchParams.get("sb_flow_id");
  const type = url.searchParams.get("type");
  const destination = researchDestination(url.searchParams.get("next"));
  const recovery = url.searchParams.get("flow") === "recovery" || type === "recovery";

  const expired = () =>
    NextResponse.redirect(
      new URL(
        authPath(recovery ? "/auth/reset-password" : "/auth/login", destination, {
          error: "expired-link",
        }),
        url,
      ),
    );

  if (!code && !tokenHash) return expired();

  const supabase = await createServerSupabaseClient();
  if (!supabase) return expired();

  const validType = type === "recovery" || type === "signup" || type === "email";
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code, flowId ? { flowId } : undefined)
    : tokenHash && validType
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : null;
  if (!result) return expired();
  if (result.error || !result.data.session || !result.data.user) return expired();

  const recoverySession = code
    ? "redirectType" in result.data && result.data.redirectType === "recovery"
    : type === "recovery";
  if (recovery && !recoverySession) return expired();
  if (!recoverySession) return NextResponse.redirect(new URL(destination, url));

  const response = NextResponse.redirect(new URL(authPath(RECOVERY_PATH, destination), url));
  response.cookies.set(RECOVERY_COOKIE, result.data.user.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: url.protocol === "https:",
    maxAge: 15 * 60,
    path: RECOVERY_PATH,
  });
  return response;
}
