import Link from "next/link";
import { AlertCircle, Clock, Construction, Database, SearchX } from "lucide-react";
import type { EmptyStateReason } from "@/lib/supabase/types";

const CONFIG: Record<
  Exclude<EmptyStateReason, "ok">,
  { title: string; badge: string; icon: typeof SearchX }
> = {
  no_matches: {
    title: "No indexed posts match your current filters",
    badge: "No Matches",
    icon: SearchX,
  },
  insufficient_coverage: {
    title: "Insufficient index coverage for this query yet",
    badge: "Expanding Coverage",
    icon: Database,
  },
  pending_collection: {
    title: "Official X API v2 collection is pending activation",
    badge: "Pending Collection",
    icon: Clock,
  },
  provider_unconfigured: {
    title: "External data connection not configured yet",
    badge: "Configuration Required",
    icon: AlertCircle,
  },
  provider_failure: {
    title: "Unable to query index right now",
    badge: "Provider Error",
    icon: AlertCircle,
  },
  platform_in_development: {
    title: "This platform is currently In Development",
    badge: "In Development",
    icon: Construction,
  },
};

export function EmptyStatePanel({
  reason,
  message,
  showCreatorRequestCta = true,
}: {
  reason: Exclude<EmptyStateReason, "ok">;
  message: string;
  showCreatorRequestCta?: boolean;
}) {
  const meta = CONFIG[reason];
  const Icon = meta.icon;

  return (
    <div
      data-testid="empty-state-panel"
      data-empty-reason={reason}
      className="surface-card rounded-2xl p-8 text-center max-w-2xl mx-auto"
    >
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#8A12DC]/10 text-[#8A12DC] dark:text-[#F472C4]">
        <Icon className="h-6 w-6" />
      </div>
      <span className="inline-flex items-center rounded-full bg-[#F2F4F7] dark:bg-[#1D2939] px-3 py-1 text-xs font-medium text-[#475467] dark:text-[#D0D5DD] mb-3">
        {meta.badge}
      </span>
      <h2 className="text-lg font-semibold text-[#101828] dark:text-white">
        {meta.title}
      </h2>
      <p className="mt-2 text-sm text-[#475467] dark:text-[#98A2B3] leading-relaxed">
        {message}
      </p>
      <p className="mt-3 text-xs text-[#667085] dark:text-[#98A2B3]">
        Legiit Intelligence never displays fabricated posts, synthetic metrics, or placeholder scores.
      </p>
      {showCreatorRequestCta && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/request-creator"
            className="rounded-lg brand-gradient px-4 py-2 text-sm font-medium text-white hover:opacity-95"
          >
            Request an X Creator
          </Link>
          <Link
            href="/topics"
            className="rounded-lg border border-[#E4E7EC] dark:border-[#344054] px-4 py-2 text-sm font-medium text-[#344054] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
          >
            Explore 100 Topics
          </Link>
        </div>
      )}
    </div>
  );
}
