import Link from "next/link";
import { getCurrentUserProfile } from "@/lib/auth/session";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { formatRelativeTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function SavedWorkspacePage() {
  const user = await getCurrentUserProfile();
  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#101828] dark:text-white">
          Sign in to access your saved research
        </h1>
        <p className="text-sm text-[#475467] dark:text-[#98A2B3]">
          Save filtered searches, opt into daily or weekly email alerts, bookmark outlier posts,
          and organize creator watchlists.
        </p>
        <div className="flex justify-center gap-3">
          <Link
            href="/auth/login"
            className="rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white"
          >
            Sign In
          </Link>
          <Link
            href="/auth/signup"
            className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] px-5 py-2.5 text-sm font-medium"
          >
            Create Free Account
          </Link>
        </div>
      </div>
    );
  }

  const db = createServiceRoleClient();
  const [{ data: savedSearches }, { data: bookmarks }, { data: watchlists }] = db
    ? await Promise.all([
        db
          .from("saved_searches")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false }),
        db
          .from("bookmarks")
          .select("id, collection_name, notes, created_at, posts(id, text, canonical_url)")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false }),
        db
          .from("watchlists")
          .select("id, name, description, created_at, watchlist_items(profiles(username, display_name))")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
          Saved Research Workspace
        </h1>
        <p className="mt-1 text-sm text-[#475467] dark:text-[#98A2B3]">
          Private to {user.email} via Postgres Row-Level Security.
        </p>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Saved Searches & Opt-In Alerts</h2>
          <Link href="/search" className="text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline">
            + Create from Search
          </Link>
        </div>
        {(savedSearches ?? []).length === 0 ? (
          <div className="surface-card rounded-xl p-5 text-sm text-[#667085]">
            No saved searches yet. Run any query on <Link href="/search" className="underline">Search</Link> and click Save Search.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(savedSearches ?? []).map((s) => (
              <div key={String(s.id)} className="surface-card rounded-xl p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm">{String(s.name)}</span>
                  <span className="rounded-md bg-[#F2F4F7] dark:bg-[#1D2939] px-2 py-0.5 text-[11px]">
                    Alerts: {s.alert_enabled ? String(s.alert_frequency) : "off"}
                  </span>
                </div>
                <p className="text-xs text-[#667085]">
                  Query: {String(s.query_text || "All English posts")} &middot; Sort: {String(s.sort_by)}
                </p>
                <Link
                  href={`/search?q=${encodeURIComponent(String(s.query_text ?? ""))}&sortBy=${encodeURIComponent(String(s.sort_by ?? "outlier_desc"))}`}
                  className="inline-block text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline pt-1"
                >
                  Open Search &rarr;
                </Link>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Bookmarked Posts</h2>
        {(bookmarks ?? []).length === 0 ? (
          <div className="surface-card rounded-xl p-5 text-sm text-[#667085]">
            No bookmarked posts yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {(bookmarks ?? []).map((b) => {
              const post = (Array.isArray(b.posts) ? b.posts[0] : b.posts) as
                | { id?: string; text?: string }
                | null;
              return (
                <div key={String(b.id)} className="surface-card rounded-xl p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-[#667085]">
                    <span>{String(b.collection_name)}</span>
                    <span>Saved {formatRelativeTime(String(b.created_at))}</span>
                  </div>
                  <p className="text-sm line-clamp-2">{post?.text ?? "Post unavailable"}</p>
                  {post?.id && (
                    <Link
                      href={`/posts/${encodeURIComponent(post.id)}`}
                      className="text-xs font-medium text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                    >
                      Inspect Post &rarr;
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Creator Watchlists</h2>
        {(watchlists ?? []).length === 0 ? (
          <div className="surface-card rounded-xl p-5 text-sm text-[#667085]">
            No watchlists created yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(watchlists ?? []).map((w) => (
              <div key={String(w.id)} className="surface-card rounded-xl p-4 space-y-1">
                <div className="font-semibold text-sm">{String(w.name)}</div>
                {w.description && <p className="text-xs text-[#667085]">{String(w.description)}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
