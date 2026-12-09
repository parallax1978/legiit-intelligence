import { expect, test } from "@playwright/test";

test.describe("Legiit Intelligence — Desktop & Mobile Launch Verification", () => {
  test("homepage renders brand lockup, search hero, and deferred platform states", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("#home-search-input")).toBeVisible();
    await expect(page.locator("#nav-brand-home")).toBeVisible();
    await expect(page.getByText("In Development").first()).toBeVisible();
  });

  test("theme toggle switches between accessible light and dark modes", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const initiallyDark = await html.evaluate((el) => el.classList.contains("dark"));
    await page.click("#theme-toggle-btn");
    const afterToggle = await html.evaluate((el) => el.classList.contains("dark"));
    expect(afterToggle).toBe(!initiallyDark);
  });

  test("search workbench distinguishes deferred platforms without fabricated results", async ({
    page,
  }) => {
    await page.goto("/search");
    await expect(page.locator("#search-keyword-input")).toBeVisible();
    await page.getByRole("tab", { name: /Instagram/i }).click();
    const emptyPanel = page.getByTestId("empty-state-panel");
    await expect(emptyPanel).toBeVisible();
    await expect(emptyPanel).toHaveAttribute(
      "data-empty-reason",
      "platform_in_development"
    );
  });

  test("public pages (research, platforms, grader, leaderboards, developers, privacy, terms) render cleanly", async ({
    page,
  }) => {
    for (const route of [
      "/research",
      "/platforms",
      "/grader",
      "/leaderboards",
      "/request-creator",
      "/developers",
      "/privacy",
      "/terms",
    ]) {
      const res = await page.goto(route);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1")).toBeVisible();
    }
  });

  test("admin page and admin/MCP APIs enforce server-side authorization and leak no secrets", async ({
    page,
    request,
  }) => {
    await page.goto("/admin");
    await expect(page.getByText("Administrator Access Required")).toBeVisible();

    const adminApi = await request.get("/api/admin/overview");
    expect(adminApi.status()).toBe(401);

    const costApi = await request.get("/api/admin/cost-intelligence");
    expect(costApi.status()).toBe(401);

    const mcpApi = await request.post("/api/mcp", {
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    expect(mcpApi.status()).toBe(401);

    const health = await request.get("/api/health");
    const healthJson = await health.json();
    const serialized = JSON.stringify(healthJson);
    expect(serialized).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(serialized).not.toContain("XAI_API_KEY");
    expect(healthJson.provider).toBe("xai_grok");
  });
});
