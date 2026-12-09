import type { Metadata } from "next";
import Link from "next/link";
import { getTopicsCatalog } from "@/lib/search/filters";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "100 English Research Topics",
  description:
    "Explore 100 automatically discovered English X topics across AI, marketing, SaaS, creators, sales, and business.",
  alternates: { canonical: "/topics" },
};

export default async function TopicsPage() {
  const topics = await getTopicsCatalog();

  const grouped = new Map<string, typeof topics>();
  for (const t of topics) {
    const list = grouped.get(t.category) ?? [];
    list.push(t);
    grouped.set(t.category, list);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-8 space-y-8">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#101828] dark:text-white">
          Topics Directory
        </h1>
        <p className="mt-1 text-sm text-[#475467] dark:text-[#98A2B3]">
          100 broad English discovery topics seeded automatically for autonomous creator and post discovery.
        </p>
      </div>

      {topics.length === 0 ? (
        <div className="surface-card rounded-2xl p-8 text-center text-sm text-[#475467] dark:text-[#98A2B3]">
          Connect Supabase and apply migrations (`0001`–`0004`) to load the 100 seeded English topics.
        </div>
      ) : (
        Array.from(grouped.entries()).map(([category, items]) => (
          <section key={category} className="space-y-3">
            <h2 className="text-base font-semibold text-[#101828] dark:text-white">
              {category}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {items.map((t) => (
                <Link
                  key={t.slug}
                  href={`/topics/${encodeURIComponent(t.slug)}`}
                  className="surface-card rounded-xl p-4 hover:border-[#8A12DC] transition-colors flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="font-semibold text-sm text-[#101828] dark:text-white">
                      {t.name}
                    </div>
                    <p className="mt-1 text-xs text-[#667085] dark:text-[#98A2B3] line-clamp-2">
                      {t.description}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#667085] dark:text-[#98A2B3] pt-1 tabular-nums">
                    <span>{t.post_count_7d} posts (7d)</span>
                    <span>{t.creator_count_7d} creators</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
