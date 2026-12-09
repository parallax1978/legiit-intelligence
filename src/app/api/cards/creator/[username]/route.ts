import { NextResponse } from "next/server";
import { getCreatorDetailByUsername } from "@/lib/search/details";
import {
  formatNullableMetric,
  formatNullablePercent,
  sanitizeUsername,
} from "@/lib/utils";

export const dynamic = "force-dynamic";

function escXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username: raw } = await context.params;
  const username = sanitizeUsername(raw);
  const detail = username ? await getCreatorDetailByUsername(username) : null;

  const title = detail
    ? `@${detail.profile.username}`
    : `@${username || "creator"}`;
  const gradeLabel =
    detail?.grade.status === "graded" && detail.grade.overallGrade
      ? detail.grade.overallGrade
      : "Pending";
  const followers = formatNullableMetric(detail?.profile.followers_count ?? null);
  const medianEng = formatNullableMetric(detail?.grade.medianEngagement ?? null);
  const engRate = formatNullablePercent(detail?.grade.avgEngagementRate ?? null);
  const sampleNote = detail
    ? `Sampled English X index: ${detail.grade.samplePostCount} posts`
    : "Not indexed yet — Legiit Intelligence never fabricates scores";

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="brandGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#8A12DC"/>
      <stop offset="100%" stop-color="#EB47AC"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="#101828"/>
  <rect x="0" y="0" width="1200" height="10" fill="url(#brandGrad)"/>
  <text x="72" y="92" font-family="Inter, Arial, sans-serif" font-size="30" font-weight="700" fill="#FFFFFF">Legiit</text>
  <text x="172" y="92" font-family="Inter, Arial, sans-serif" font-size="24" font-weight="400" fill="#EB47AC">Intelligence</text>
  <text x="72" y="190" font-family="Inter, Arial, sans-serif" font-size="56" font-weight="700" fill="#FFFFFF">${escXml(title)}</text>
  <text x="72" y="236" font-family="Inter, Arial, sans-serif" font-size="22" fill="#CBD5E1">${escXml(sampleNote)}</text>

  <rect x="920" y="110" width="208" height="168" rx="24" fill="url(#brandGrad)"/>
  <text x="1024" y="162" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="20" fill="#FFFFFF" opacity="0.9">CREATOR GRADE</text>
  <text x="1024" y="240" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="72" font-weight="800" fill="#FFFFFF">${escXml(gradeLabel)}</text>

  <rect x="72" y="320" width="330" height="165" rx="18" fill="#1D2939"/>
  <text x="104" y="370" font-family="Inter, Arial, sans-serif" font-size="18" fill="#98A2B3">FOLLOWERS</text>
  <text x="104" y="442" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">${escXml(followers)}</text>

  <rect x="435" y="320" width="330" height="165" rx="18" fill="#1D2939"/>
  <text x="467" y="370" font-family="Inter, Arial, sans-serif" font-size="18" fill="#98A2B3">MEDIAN ENGAGEMENT</text>
  <text x="467" y="442" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">${escXml(medianEng)}</text>

  <rect x="798" y="320" width="330" height="165" rx="18" fill="#1D2939"/>
  <text x="830" y="370" font-family="Inter, Arial, sans-serif" font-size="18" fill="#98A2B3">AVG ENGAGEMENT RATE</text>
  <text x="830" y="442" font-family="Inter, Arial, sans-serif" font-size="44" font-weight="700" fill="#FFFFFF">${escXml(engRate)}</text>

  <text x="72" y="566" font-family="Inter, Arial, sans-serif" font-size="18" fill="#98A2B3">Verified Public X Metrics via xAI Grok x_search · Sampled Coverage Only · Free Public Launch</text>
</svg>`;

  return new NextResponse(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=600",
    },
  });
}
