const DEFAULT_DESTINATION = "/research";
const INTERNAL_ORIGIN = "https://app.invalid";

export const RECOVERY_COOKIE = "li-password-recovery";
export const RECOVERY_PATH = "/auth/update-password";

export function researchDestination(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x1f\x7f]/.test(value)) {
    return DEFAULT_DESTINATION;
  }

  try {
    const url = new URL(value, INTERNAL_ORIGIN);
    if (url.origin !== INTERNAL_ORIGIN || url.pathname.startsWith("//") || /^\/(?:api|auth)(?:\/|$)/i.test(url.pathname)) {
      return DEFAULT_DESTINATION;
    }
    return url.pathname + url.search + url.hash;
  } catch {
    return DEFAULT_DESTINATION;
  }
}

export function authPath(path: string, destination: string, extra?: Record<string, string>): string {
  return `${path}?${new URLSearchParams({ next: researchDestination(destination), ...extra })}`;
}

export function authCallbackUrl(origin: string, flow: "confirmation" | "recovery", destination: string) {
  return new URL(authPath("/auth/callback", destination, { flow }), origin).href;
}
