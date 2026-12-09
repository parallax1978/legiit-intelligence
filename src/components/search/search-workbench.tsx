"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookmarkPlus,
  ExternalLink,
  Filter,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { PostCard } from "@/components/posts/post-card";
import { PerformanceEvidenceList, xPostLink } from "@/components/intelligence/performance-evidence";
import type { PerformanceQualification } from "@/lib/intelligence/types";
import { EmptyStatePanel } from "@/components/search/empty-state-panel";
import type {
  EmptyStateReason,
  IndexedPostItem,
  PlatformSlug,
} from "@/lib/supabase/types";
import type { SearchExecutionResult } from "@/lib/search/filters";

const PLATFORMS: Array<{ slug: PlatformSlug; label: string; active: boolean }> = [
  { slug: "x", label: "X (Live)", active: true },
  { slug: "facebook", label: "Facebook · In Dev", active: false },
  { slug: "instagram", label: "Instagram · In Dev", active: false },
  { slug: "tiktok", label: "TikTok · In Dev", active: false },
  { slug: "youtube", label: "YouTube · In Dev", active: false },
];

type ResearchEvidence = { authorUsername: string; canonicalUrl: string; performanceQualification: PerformanceQualification };

interface AiResearchState {
  status: string;
  summary: string;
  filterRationale: string;
  keyFindings: string[];
  findingEvidence?: Array<{ text: string; sources: ResearchEvidence[] }>;
  caveats: string[];
  citations: Array<{
    postId: string;
    authorUsername: string;
    canonicalUrl: string;
    excerpt: string;
    outlierScore: number | null;
    performanceQualification?: PerformanceQualification;
  }>;
}

export function SearchWorkbench({
  initialResult,
  initialQuery = "",
}: {
  initialResult: SearchExecutionResult;
  initialQuery?: string;
}) {
  const [mode, setMode] = useState<"search" | "ai">("search");
  const [platform, setPlatform] = useState<PlatformSlug>(
    initialResult.appliedFilters.platform
  );
  const [q, setQ] = useState(initialQuery || initialResult.appliedFilters.q);
  const [topic, setTopic] = useState(initialResult.appliedFilters.topic);
  const [author, setAuthor] = useState(initialResult.appliedFilters.author);
  const [contentFormat, setContentFormat] = useState(
    initialResult.appliedFilters.contentFormat
  );
  const [postType, setPostType] = useState(initialResult.appliedFilters.postType);
  const [sortBy, setSortBy] = useState(initialResult.appliedFilters.sortBy);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [minFollowers, setMinFollowers] = useState("");
  const [maxFollowers, setMaxFollowers] = useState("");
  const [minViews, setMinViews] = useState("");
  const [minLikes, setMinLikes] = useState("");
  const [minReplies, setMinReplies] = useState("");
  const [minReposts, setMinReposts] = useState("");
  const [minBookmarks, setMinBookmarks] = useState("");
  const [minEngagement, setMinEngagement] = useState("");
  const [minOutlier, setMinOutlier] = useState("");
  const [minVelocity, setMinVelocity] = useState("");
  const [minAcceleration, setMinAcceleration] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [items, setItems] = useState<IndexedPostItem[]>(initialResult.items);
  const [nextCursor, setNextCursor] = useState<string | null>(initialResult.nextCursor);
  const [emptyReason, setEmptyReason] = useState<EmptyStateReason>(
    initialResult.emptyReason
  );
  const [emptyMessage, setEmptyMessage] = useState<string | null>(
    initialResult.emptyMessage
  );
  const [loading, setLoading] = useState(false);

  const [aiPrompt, setAiPrompt] = useState("");
  const [aiResult, setAiResult] = useState<AiResearchState | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const buildQueryString = (cursor?: string) => {
    const params = new URLSearchParams();
    params.set("platform", platform);
    if (q) params.set("q", q);
    if (topic) params.set("topic", topic);
    if (author) params.set("author", author);
    if (contentFormat) params.set("contentFormat", contentFormat);
    if (postType) params.set("postType", postType);
    if (sortBy) params.set("sortBy", sortBy);
    if (dateFrom) params.set("dateFrom", new Date(dateFrom).toISOString());
    if (dateTo) params.set("dateTo", new Date(dateTo).toISOString());
    if (minFollowers) params.set("minFollowers", minFollowers);
    if (maxFollowers) params.set("maxFollowers", maxFollowers);
    if (minViews) params.set("minViews", minViews);
    if (minLikes) params.set("minLikes", minLikes);
    if (minReplies) params.set("minReplies", minReplies);
    if (minReposts) params.set("minReposts", minReposts);
    if (minBookmarks) params.set("minBookmarks", minBookmarks);
    if (minEngagement) params.set("minEngagement", minEngagement);
    if (minOutlier) params.set("minOutlier", minOutlier);
    if (minVelocity) params.set("minVelocity", minVelocity);
    if (minAcceleration) params.set("minAcceleration", minAcceleration);
    if (cursor) params.set("cursor", cursor);
    return params.toString();
  };

  const runSearch = async (append = false, cursor?: string) => {
    setLoading(true);
    setSaveMessage(null);
    try {
      const res = await fetch(`/api/search?${buildQueryString(cursor)}`);
      const data = await res.json();
      if (!res.ok) {
        setEmptyReason("provider_failure");
        setEmptyMessage(data.error ?? "Search request failed.");
        if (!append) setItems([]);
        return;
      }
      setItems((prev) => (append ? [...prev, ...(data.items ?? [])] : (data.items ?? [])));
      setNextCursor(data.nextCursor ?? null);
      setEmptyReason(data.emptyReason ?? "ok");
      setEmptyMessage(data.emptyMessage ?? null);
    } finally {
      setLoading(false);
    }
  };

  const runAiResearch = async () => {
    if (!aiPrompt.trim()) return;
    setLoading(true);
    setAiResult(null);
    try {
      const res = await fetch("/api/ai/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiResult({
          status: "error",
          summary: data.error ?? "AI research request failed.",
          filterRationale: "",
          keyFindings: [],
          caveats: [],
          citations: [],
        });
        return;
      }
      setAiResult(data);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSearch = async () => {
    const name = q ? `Search: ${q}` : topic ? `Topic: ${topic}` : "Custom X Filter";
    const res = await fetch("/api/saved-searches", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        queryText: q,
        filters: { topic, author, contentFormat, postType, minOutlier, minEngagement },
        sortBy,
        alertEnabled: false,
        alertFrequency: "off",
      }),
    });
    if (res.status === 401) {
      setSaveMessage("Sign in to save searches and configure opt-in email alerts.");
      return;
    }
    setSaveMessage(res.ok ? "Saved to your workspace." : "Could not save search.");
  };

  return (
    <div className="space-y-6">
      {/* Platform selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Platforms">
          {PLATFORMS.map((p) => (
            <button
              key={p.slug}
              type="button"
              role="tab"
              aria-selected={platform === p.slug}
              onClick={() => {
                setPlatform(p.slug);
                if (!p.active) {
                  setItems([]);
                  setNextCursor(null);
                  setEmptyReason("platform_in_development");
                  setEmptyMessage(
                    `${p.label.split(" ")[0]} integration is currently In Development. Only X (powered by xAI Grok x_search) is live at launch.`
                  );
                }
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                platform === p.slug
                  ? p.active
                    ? "brand-gradient text-white"
                    : "bg-[#101828] dark:bg-[#2B3648] text-white"
                  : "surface-card text-[#475467] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939]"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="inline-flex rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] p-0.5 bg-white dark:bg-[#101828]">
          <button
            type="button"
            id="mode-keyword-search"
            onClick={() => setMode("search")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
              mode === "search"
                ? "bg-[#101828] dark:bg-white text-white dark:text-[#101828]"
                : "text-[#475467] dark:text-[#D0D5DD]"
            }`}
          >
            <Search className="h-3.5 w-3.5" />
            Keyword & Filters
          </button>
          <button
            type="button"
            id="mode-ai-research"
            onClick={() => setMode("ai")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
              mode === "ai"
                ? "brand-gradient text-white"
                : "text-[#475467] dark:text-[#D0D5DD]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            AI Grounded Research
          </button>
        </div>
      </div>

      {mode === "search" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(false);
          }}
          className="surface-card rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#667085]" />
              <input
                id="search-keyword-input"
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search English X posts by keyword, hook, or topic (e.g. cold email, SEO, AI agents)..."
                className="w-full rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] pl-10 pr-4 py-2.5 text-sm text-[#101828] dark:text-white placeholder:text-[#667085] focus:outline-none focus:ring-2 focus:ring-[#8A12DC]"
              />
            </div>

            <select
              id="search-sort-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort results"
              className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-3 py-2.5 text-sm text-[#101828] dark:text-white"
            >
              <option value="recent_desc">Most Recent</option>
              <option value="outlier_desc">Qualified Standouts by Relative Performance</option>
              <option value="velocity_desc">Fastest Velocity</option>
              <option value="acceleration_desc">Highest Acceleration</option>
              <option value="engagement_desc">Most Engagement</option>
              <option value="views_desc">Most Views</option>
              <option value="likes_desc">Most Likes</option>
            </select>

            <button
              type="button"
              id="toggle-filters-btn"
              onClick={() => setShowFilters((v) => !v)}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#D0D5DD] dark:border-[#344054] px-3.5 py-2.5 text-sm font-medium text-[#344054] dark:text-[#D0D5DD] hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939] cursor-pointer"
            >
              <Filter className="h-4 w-4" />
              Filters
            </button>

            <button
              type="submit"
              id="search-submit-btn"
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              Search
            </button>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#E4E7EC] dark:border-[#2B3648] text-xs">
              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Author Handle</span>
                <input
                  type="text"
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                  placeholder="username"
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Topic Slug</span>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="seo, ai-agents, copywriting"
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Content Format</span>
                <select
                  value={contentFormat}
                  onChange={(e) => setContentFormat(e.target.value as typeof contentFormat)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                >
                  <option value="">Any format</option>
                  <option value="text">Text</option>
                  <option value="image">Image</option>
                  <option value="video">Video</option>
                  <option value="link">Link</option>
                  <option value="thread">Thread</option>
                  <option value="poll">Poll</option>
                  <option value="quote">Quote</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Post Type</span>
                <select
                  value={postType}
                  onChange={(e) => setPostType(e.target.value as typeof postType)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                >
                  <option value="">Any type</option>
                  <option value="original">Original</option>
                  <option value="reply">Reply</option>
                  <option value="quote">Quote</option>
                  <option value="repost">Repost</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Published From</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Published To</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min / Max Followers</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="Min"
                    value={minFollowers}
                    onChange={(e) => setMinFollowers(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Max"
                    value={maxFollowers}
                    onChange={(e) => setMaxFollowers(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min Views / Likes</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="Views"
                    value={minViews}
                    onChange={(e) => setMinViews(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Likes"
                    value={minLikes}
                    onChange={(e) => setMinLikes(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min Replies / Reposts</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="Replies"
                    value={minReplies}
                    onChange={(e) => setMinReplies(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Reposts"
                    value={minReposts}
                    onChange={(e) => setMinReposts(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min Bookmarks / Engagement</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="Bookmarks"
                    value={minBookmarks}
                    onChange={(e) => setMinBookmarks(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Engagement"
                    value={minEngagement}
                    onChange={(e) => setMinEngagement(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                </div>
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min Verified Baseline Multiple (×)</span>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  placeholder="e.g. 2.5"
                  value={minOutlier}
                  onChange={(e) => setMinOutlier(e.target.value)}
                  className="w-full rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2.5 py-2 text-sm"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#475467] dark:text-[#98A2B3]">Min Velocity / Accel</span>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Vel/hr"
                    value={minVelocity}
                    onChange={(e) => setMinVelocity(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                  <input
                    type="number"
                    step="0.5"
                    placeholder="Accel"
                    value={minAcceleration}
                    onChange={(e) => setMinAcceleration(e.target.value)}
                    className="w-1/2 rounded-lg border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-2 py-2 text-sm"
                  />
                </div>
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085] dark:text-[#98A2B3]">
            <span>Language locked to English (en) &middot; {initialResult.coverageCaveat}</span>
            <div className="flex items-center gap-3">
              {saveMessage && <span className="text-[#8A12DC] dark:text-[#F472C4]">{saveMessage}</span>}
              <button
                type="button"
                onClick={handleSaveSearch}
                className="inline-flex items-center gap-1 font-medium text-[#344054] dark:text-[#D0D5DD] hover:text-[#8A12DC] dark:hover:text-[#F472C4] cursor-pointer"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save Search
              </button>
            </div>
          </div>
        </form>
      ) : (
        <div className="surface-card rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="ai-research-input"
              type="text"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="Find SEO posts where a smaller creator outperformed their usual results"
              className="flex-1 rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#0B111E] px-4 py-2.5 text-sm text-[#101828] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#8A12DC]"
            />
            <button
              type="button"
              id="ai-research-submit"
              disabled={loading}
              onClick={runAiResearch}
              className="inline-flex items-center justify-center gap-2 rounded-xl brand-gradient px-5 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60 cursor-pointer"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Research Live X Posts
            </button>
          </div>
          <p className="text-xs text-[#667085] dark:text-[#98A2B3]">
            Grok finds public X posts and checks the evidence for exceptional performance before recommending an example.
          </p>

          {aiResult && (
            <div className="rounded-xl border border-[#E4E7EC] dark:border-[#2B3648] bg-[#F8F9FC] dark:bg-[#0B111E] p-4 space-y-3">
              <p className="text-sm leading-relaxed text-[#101828] dark:text-white">
                {aiResult.summary}
              </p>
              {aiResult.filterRationale && (
                <p className="text-xs text-[#667085] dark:text-[#98A2B3]">
                  Filter rationale: {aiResult.filterRationale}
                </p>
              )}
              {aiResult.findingEvidence && aiResult.findingEvidence.length > 0 && (
                <ul className="list-disc pl-5 space-y-3 text-sm text-[#344054] dark:text-[#D0D5DD]">
                  {aiResult.findingEvidence.map((finding, idx) => (
                    <li key={idx}>
                      <p>{finding.text}</p>
                      <PerformanceEvidenceList sources={finding.sources.flatMap((source) => {
                        const href = xPostLink(source.canonicalUrl);
                        return href ? [{ href, author: source.authorUsername, performance: source.performanceQualification }] : [];
                      })} />
                    </li>
                  ))}
                </ul>
              )}
              {aiResult.citations.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#667085]">
                    Cited Real Records
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {aiResult.citations.map((c) => (
                      <div
                        key={c.postId}
                        className="rounded-lg border border-[#E4E7EC] dark:border-[#2B3648] bg-white dark:bg-[#101828] p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <Link
                            href={`/posts/${encodeURIComponent(c.postId)}`}
                            className="font-semibold text-[#8A12DC] dark:text-[#F472C4] hover:underline"
                          >
                            @{c.authorUsername}
                          </Link>
                          <a
                            href={c.canonicalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#667085] hover:underline"
                          >
                            X <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <p className="text-[#475467] dark:text-[#D0D5DD] line-clamp-2">
                          {c.excerpt}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Results list or honest empty state */}
      {mode === "search" && (items.length > 0 ? (
        <div className="space-y-4">
          {items.map((post) => (
            <PostCard key={post.id} post={post} />
          ))}
          {nextCursor && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void runSearch(true, nextCursor)}
                className="rounded-xl border border-[#D0D5DD] dark:border-[#344054] bg-white dark:bg-[#101828] px-6 py-2.5 text-sm font-medium text-[#101828] dark:text-white hover:bg-[#F2F4F7] dark:hover:bg-[#1D2939] cursor-pointer"
              >
                {loading ? "Loading..." : "Load More Posts"}
              </button>
            </div>
          )}
        </div>
      ) : (
        <EmptyStatePanel
          reason={emptyReason === "ok" ? "no_matches" : emptyReason}
          message={
            emptyMessage ??
            "No indexed English posts matched this query yet."
          }
        />
      ))}
    </div>
  );
}
