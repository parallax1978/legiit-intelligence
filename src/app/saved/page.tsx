import Link from "next/link";
import { ArrowRight, Bookmark, Plus } from "lucide-react";
import { getResearchViewer, researchOwnerFilter } from "@/lib/intelligence/session-access";
import { createServiceRoleClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "My research", robots: { index: false, follow: false } };

export default async function SavedWorkspacePage() {
  const { viewer } = await getResearchViewer();
  const ownerFilter = researchOwnerFilter(viewer);
  const db = createServiceRoleClient();
  const { data, error } = db && ownerFilter
    ? await db.from("research_sessions")
        .select("id, initial_objective, turn_count, updated_at")
        .or(ownerFilter)
        .order("updated_at", { ascending: false })
        .limit(30)
    : { data: [], error: null };

  return (
    <div className="research-shell research-space research-history">
      <div className="research-saved-header">
        <h1>My research</h1>
        <Link href="/" className="research-button research-button-small">New research <Plus size={16} /></Link>
      </div>
      <p className="research-muted">Pick up a private conversation where you left off.</p>

      {error ? <p className="research-error" role="status">We couldn’t load your research. Try refreshing the page.</p> :
        data?.length ? (
          <ul className="research-history-list">
            {data.map((session) => (
              <li key={session.id}>
                <Link href={`/research/${encodeURIComponent(session.id)}`}>
                  <div>
                    <h2 className="line-clamp-2">{session.initial_objective}</h2>
                    <p>{session.turn_count} {session.turn_count === 1 ? "answer" : "answers"} · {new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(session.updated_at))}</p>
                  </div>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <section className="research-history-empty">
            <div className="research-icon-tile"><Bookmark size={21} aria-hidden="true" /></div>
            <h2>No research yet</h2>
            <p>Start with an industry or topic. Your brief will be here when you’re ready to return.</p>
            <Link href="/" className="research-button">Start research <ArrowRight size={16} /></Link>
          </section>
        )}
    </div>
  );
}
