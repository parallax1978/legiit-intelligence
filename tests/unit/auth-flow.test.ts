import { beforeEach, describe, expect, it, vi } from "vitest";
import { authCallbackUrl, RECOVERY_COOKIE, researchDestination } from "@/lib/auth/redirects";
import { GET } from "@/app/auth/callback/route";
import { updatePassword } from "@/app/auth/update-password/action";

const mocks = vi.hoisted(() => ({
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  getCookie: vi.fn(),
  setCookie: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({ auth: mocks }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: mocks.getCookie, set: mocks.setCookie }),
}));
vi.mock("next/navigation", () => ({
  redirect: (destination: string) => { throw new Error(`Redirect to ${destination}`); },
}));

const origin = "https://legiit.example";
const session = { user: { id: "signed-in-user" }, session: {} };

function location(response: Response) {
  return new URL(response.headers.get("location")!);
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("auth continuation", () => {
  it("keeps an internal route including query and fragment", () => {
    expect(researchDestination("/saved?tab=recent#report")).toBe("/saved?tab=recent#report");
    const callback = new URL(authCallbackUrl(origin, "confirmation", "/saved?tab=recent#report"));
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe("/saved?tab=recent#report");
  });

  it.each([
    undefined,
    ["unexpected query array"],
    "https://other.example/",
    "//other.example/",
    "/directory/..//other.example/",
    "/auth/callback",
    "/api/health",
  ])("uses the research page for an ineligible destination (%s)", (input) => {
    expect(researchDestination(input)).toBe("/research");
  });
});

describe("auth callback", () => {
  it("exchanges a confirmation code and restores the requested page", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ data: { ...session, redirectType: null }, error: null });
    const response = await GET(new Request(`${origin}/auth/callback?code=valid&next=%2Fsaved`));
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("valid", undefined);
    expect(location(response).href).toBe(`${origin}/saved`);
  });

  it("uses the matching verifier for a PKCE recovery flow", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ data: { ...session, redirectType: "recovery" }, error: null });
    const response = await GET(new Request(`${origin}/auth/callback?code=valid&flow=recovery&sb_flow_id=test-flow`));
    expect(mocks.exchangeCodeForSession).toHaveBeenCalledWith("valid", { flowId: "test-flow" });
    expect(location(response).pathname).toBe("/auth/update-password");
  });

  it("sends a failed recovery link back to the reset form", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ data: {}, error: { code: "otp_expired" } });
    const response = await GET(new Request(`${origin}/auth/callback?code=expired&flow=recovery&next=%2Faccount`));
    const destination = location(response);
    expect(destination.pathname).toBe("/auth/reset-password");
    expect(destination.searchParams.get("error")).toBe("expired-link");
    expect(destination.searchParams.get("next")).toBe("/account");
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("takes a verified recovery OTP to the password form with a short-lived session cookie", async () => {
    mocks.verifyOtp.mockResolvedValue({ data: session, error: null });
    const response = await GET(new Request(`${origin}/auth/callback?token_hash=verified&type=recovery&next=%2Fsaved`));
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ token_hash: "verified", type: "recovery" });
    expect(location(response).pathname).toBe("/auth/update-password");
    expect(location(response).searchParams.get("next")).toBe("/saved");
    expect(response.headers.get("set-cookie")).toContain(`${RECOVERY_COOKIE}=signed-in-user`);
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=900");
  });

  it("does not flag a regular sign-in session for password recovery", async () => {
    mocks.exchangeCodeForSession.mockResolvedValue({ data: { ...session, redirectType: null }, error: null });
    const response = await GET(new Request(`${origin}/auth/callback?code=confirmed&flow=recovery`));
    expect(location(response).pathname).toBe("/auth/reset-password");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("password update", () => {
  function passwordForm(confirmation = "new example password") {
    const form = new FormData();
    form.set("next", "/saved");
    form.set("password", "new example password");
    form.set("confirmation", confirmation);
    return form;
  }

  it("updates only the user whose recovery was confirmed and clears the cookie", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: session.user }, error: null });
    mocks.getCookie.mockReturnValue({ value: session.user.id });
    mocks.updateUser.mockResolvedValue({ error: null });

    await expect(updatePassword(null, passwordForm())).rejects.toThrow("Redirect to /saved");
    expect(mocks.updateUser).toHaveBeenCalledWith({ password: "new example password" });
    expect(mocks.setCookie).toHaveBeenCalledWith(RECOVERY_COOKIE, "", expect.objectContaining({ maxAge: 0 }));
  });

  it("rejects sessions without a matching recovery cookie", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: session.user }, error: null });
    mocks.getCookie.mockReturnValue({ value: "different-user" });

    await expect(updatePassword(null, passwordForm())).rejects.toThrow("Redirect to /auth/reset-password");
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it("requires matching passwords", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: session.user }, error: null });
    mocks.getCookie.mockReturnValue({ value: session.user.id });

    await expect(updatePassword(null, passwordForm("different password"))).resolves.toBe("Enter the same password in both fields.");
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });
});
