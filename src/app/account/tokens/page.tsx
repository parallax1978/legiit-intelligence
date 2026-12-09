import Link from "next/link";
import { authPath } from "@/lib/auth/redirects";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { authLink } from "@/components/auth/styles";
import { TokenManager } from "./token-manager";

export const dynamic = "force-dynamic";

export default async function TokensPage() {
  const user = await getCurrentUserProfile();
  const db = createServiceRoleClient();
  const result = user && db
    ? await db.from("api_tokens")
        .select("id, name, token_prefix, scopes, revoked_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
    : null;

  return (
    <section className="mx-auto max-w-2xl space-y-4 px-4 py-10 sm:px-6">
      <Link href="/account" className={`${authLink} text-sm`}>Account settings</Link>
      <h1 className="text-3xl font-semibold tracking-tight text-[#101828] dark:text-white">Developer tokens</h1>
      <p className="text-sm text-[#475467] dark:text-[#D0D5DD]">Manage the tokens that give tools read access to the public index.</p>
      {!user ? (
        <Link href={authPath("/auth/login", "/account/tokens")} className={authLink}>Sign in to manage your tokens</Link>
      ) : result?.data && !result.error ? (
        <TokenManager initialTokens={result.data} />
      ) : (
        <p className="text-sm">Tokens aren’t available right now. Try again later.</p>
      )}
    </section>
  );
}
