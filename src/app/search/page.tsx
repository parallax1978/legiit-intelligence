import type { Metadata } from "next";
import { executePostSearch } from "@/lib/search/filters";
import { SearchWorkbench } from "@/components/search/search-workbench";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Search Indexed X Posts",
  description:
    "Search real English X posts with deterministic outlier, velocity, acceleration, format, and follower filters.",
  alternates: { canonical: "/search" },
};

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") flat[k] = v;
  }

  const initialResult = await executePostSearch(flat);

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
          Social Research Search
        </h1>
        <p className="mt-1 text-sm text-[#475467] dark:text-[#98A2B3]">
          Filter real indexed English X posts by metrics, outlier multiples, velocity, and content format—or ask the AI assistant in plain English.
        </p>
      </div>

      <SearchWorkbench initialResult={initialResult} initialQuery={flat.q ?? ""} />
    </div>
  );
}
