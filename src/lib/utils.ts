import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatNullableMetric(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Unavailable";
  }
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }
  return value.toLocaleString("en-US");
}

export function formatNullablePercent(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Unavailable";
  }
  return `${(value * 100).toFixed(2)}%`;
}

export function formatNullableMultiplier(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Unavailable";
  }
  return `${value.toFixed(2)}x`;
}

export function formatNullableRate(
  value: number | null | undefined,
  unit = "/hr"
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Unavailable";
  }
  const sign = value > 0 ? "+" : "";
  if (Math.abs(value) >= 1_000) {
    return `${sign}${(value / 1_000).toFixed(1)}K${unit}`;
  }
  return `${sign}${value.toFixed(1)}${unit}`;
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Unavailable";
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return "Unavailable";
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 60) return "just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function isSafeCanonicalXUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host === "x.com" || host === "twitter.com";
  } catch {
    return false;
  }
}

export function buildCanonicalXPostUrl(username: string, externalId: string): string {
  const cleanUser = username.replace(/[^A-Za-z0-9_]/g, "");
  const cleanId = externalId.replace(/[^0-9]/g, "");
  return `https://x.com/${cleanUser || "i"}/status/${cleanId}`;
}

export function buildCanonicalXProfileUrl(username: string): string {
  const cleanUser = username.replace(/[^A-Za-z0-9_]/g, "");
  return `https://x.com/${cleanUser}`;
}

export interface SearchCursorPayload {
  sortValue: number | string | null;
  publishedAt: string;
  id: string;
}

export function encodeCursor(payload: SearchCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | null | undefined): SearchCursorPayload | null {
  if (!cursor) return null;
  try {
    const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (
      typeof decoded === "object" &&
      decoded !== null &&
      typeof decoded.id === "string" &&
      typeof decoded.publishedAt === "string"
    ) {
      return decoded as SearchCursorPayload;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeUsername(input: string): string {
  return input.trim().replace(/^@+/, "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 15);
}
