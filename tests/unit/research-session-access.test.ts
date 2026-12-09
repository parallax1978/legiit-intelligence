import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createResearchGuest,
  getResearchViewer,
  RESEARCH_GUEST_COOKIE,
  researchOwnerFilter,
} from "@/lib/intelligence/session-access";

const { getCookie, getCurrentUserProfile } = vi.hoisted(() => ({
  getCookie: vi.fn(),
  getCurrentUserProfile: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: getCookie }),
}));

vi.mock("@/lib/auth/session", () => ({ getCurrentUserProfile }));

describe("Private research ownership", () => {
  beforeEach(() => vi.resetAllMocks());

  it("uses the same guest identity when the browser returns its cookie", async () => {
    const guest = createResearchGuest();
    getCookie.mockReturnValue({ value: guest.token });

    const { viewer } = await getResearchViewer();

    expect(getCookie).toHaveBeenCalledWith(RESEARCH_GUEST_COOKIE);
    expect(viewer).toEqual({ userId: null, guestOwnerHash: guest.guestOwnerHash });
    expect(researchOwnerFilter(viewer)).toBe(
      `and(user_id.is.null,guest_owner_hash.eq.${guest.guestOwnerHash})`
    );
    expect(guest.guestOwnerHash).not.toBe(guest.token);
  });

  it("limits signed-in viewers to account history even when the browser has a guest cookie", async () => {
    const guest = createResearchGuest();
    const userId = "6a4f1fa0-a2f2-45d9-a478-87535b7fb2b8";
    getCurrentUserProfile.mockResolvedValue({ id: userId });
    getCookie.mockReturnValue({ value: guest.token });

    const { viewer } = await getResearchViewer();

    expect(viewer).toEqual({ userId, guestOwnerHash: null });
    expect(researchOwnerFilter(viewer)).toBe(`user_id.eq.${userId}`);
  });

  it("loads no sessions without a valid account or guest cookie", async () => {
    getCurrentUserProfile.mockResolvedValue(null);
    getCookie.mockReturnValue({ value: "old-or-invalid-token" });

    const { viewer } = await getResearchViewer();

    expect(researchOwnerFilter(viewer)).toBeNull();
  });
});
