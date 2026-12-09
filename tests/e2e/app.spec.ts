import { expect, test } from "@playwright/test";

const postUrl = "https://x.com/example/status/1234567890";
const lowPerformanceUrl = "https://x.com/example/status/1234567891";
const observedAt = "2026-12-09T12:00:00Z";

test("the three starting points lead to a topic and research action", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Find your next content move." })).toBeVisible();
  await expect(page.locator("#nav-brand-home")).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByRole("radio", { name: /Find trends/ })).toBeChecked();
  await expect(main.getByRole("radio", { name: /Get content ideas/ })).toBeVisible();
  await expect(main.getByRole("radio", { name: /Study standout posts/ })).toBeVisible();
  await expect(main.getByRole("button", { name: "Start research" })).toBeDisabled();

  await main.getByText("Study standout posts", { exact: true }).click();
  await main.getByRole("button", { name: "Use an example" }).click();
  await expect(page.getByLabel("Your industry or topic")).toHaveValue("Founder-led marketing");
  await expect(main.getByRole("button", { name: "Start research" })).toBeEnabled();

  await page.getByRole("link", { name: "My research", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My research" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No research yet" })).toBeVisible();
});

test("a useful brief presents evidence, an idea to try, and private follow-up", async ({ page }) => {
  await page.route("**/api/intelligence/research", async (route) => {
    const input = route.request().postDataJSON();
    expect(input.prompt).toContain("What should I create about");
    expect(input.prompt).toContain("email marketing");
    expect(input.businessContext.targetAudience).toBe("shop owners");
    await route.fulfill({ json: {
      turnId: "test-turn",
      turnIndex: 1,
      sessionId: "test-session",
      userPrompt: "What should I create about email marketing today?",
      verifiedSources: [{
        externalId: "1234567890",
        canonicalUrl: postUrl,
        citationUrl: postUrl,
        authorUsername: "example",
        text: "We replaced our welcome discount with a short product chooser.",
        publishedAt: "2026-12-08T12:00:00Z",
        metricsObservedAt: observedAt,
        likes: null,
        impressions: 16_000,
        relevanceLevel: "central",
        relevanceScore: 95,
        satisfiesObjective: true,
        performanceQualification: {
          version: 1,
          method: "absolute_threshold",
          metric: "views",
          value: 16_000,
          observedAt,
          floor: 10_000,
          followers: 2_000,
          postId: "1234567890",
          authorUsername: "example",
          authorVerification: "named_citation",
        },
      }, {
        externalId: "1234567891",
        canonicalUrl: lowPerformanceUrl,
        citationUrl: lowPerformanceUrl,
        authorUsername: "example",
        text: "A welcome offer promotion.",
        publishedAt: "2026-12-08T12:00:00Z",
        impressions: 11,
        likes: null,
        relevanceLevel: "central",
        relevanceScore: 95,
        satisfiesObjective: true,
      }],
      report: {
        evidenceStatus: "grounded",
        headline: "Help shoppers choose their first product",
        executiveSummary: "The sampled posts suggest making the welcome email useful immediately.",
        keyDiscoveries: [{
          finding: "A welcome email can help people choose",
          observedEvidence: "One store described using a product chooser.",
          aiInterpretation: "A clear recommendation may make the first email easier to act on.",
          sourceUrls: [postUrl],
        }, {
          finding: "Unlinked finding",
          observedEvidence: "This should be hidden",
          sourceUrls: ["https://untrusted.example/"],
        }, {
          finding: "Unqualified promotion",
          observedEvidence: "This should be hidden even though it cites a real post",
          sourceUrls: [lowPerformanceUrl],
        }],
        contentOpportunities: [{
          proposedTopic: "A two-question product chooser",
          intendedAudience: "shop owners",
          recommendedFormat: "Short post",
          suggestedHook: "Help a first-time shopper pick in two questions",
          whyOpportunityExists: "The example gives you a concrete alternative to opening with a discount.",
          supportingSourceUrls: [postUrl],
        }],
      },
    } });
  });

  await page.goto("/");
  await page.getByText("Get content ideas", { exact: true }).click();
  await page.getByLabel("Your industry or topic").fill("email marketing");
  await page.getByText("Add your audience", { exact: false }).click();
  await page.getByPlaceholder("e.g. Independent shop owners").fill("shop owners");
  await page.getByRole("button", { name: "Start research" }).click();
  await expect(page.getByRole("heading", { name: "Help shoppers choose their first product" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "A two-question product chooser" })).toBeVisible();
  await expect(page.getByText("Unlinked finding")).toHaveCount(0);
  await expect(page.getByText("Unqualified promotion")).toHaveCount(0);
  await expect(page.locator(".research-idea").getByText("16,000 views", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: /^Original posts/ }).click();
  await expect(page.getByText("Likes unavailable · 16,000 views")).toBeVisible();
  await expect(page.getByLabel("Keep exploring")).toBeVisible();
  await expect(page.getByRole("button", { name: /share/i })).toHaveCount(0);
});

test("thin evidence reads as a limitation", async ({ page }) => {
  await page.route("**/api/intelligence/research", async (route) => {
    await route.fulfill({ json: {
      turnId: "thin-turn",
      turnIndex: 1,
      sessionId: "",
      userPrompt: "Find recent trends in local SEO",
      verifiedSources: [],
      report: {
        evidenceStatus: "insufficient",
        headline: "We found too little evidence",
        executiveSummary: "Try asking about one specific topic.",
        keyDiscoveries: [],
        contentOpportunities: [],
      },
    } });
  });
  await page.goto("/");
  await page.getByLabel("Your industry or topic").fill("local SEO");
  await page.getByRole("button", { name: "Start research" }).click();
  await expect(page.getByRole("heading", { name: "We found too little evidence" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What to create" })).toHaveCount(0);
});

test("theme toggle switches between light and dark modes", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  const initiallyDark = await html.evaluate((el) => el.classList.contains("dark"));
  await page.locator("#theme-toggle-btn").click();
  if (initiallyDark) await expect(html).not.toHaveClass(/dark/);
  else await expect(html).toHaveClass(/dark/);
});

test("private research and operations are unavailable without authorization", async ({ request }) => {
  const privateReport = await request.get("/research/private-test");
  expect(privateReport.status()).toBe(404);
  const history = await request.get("/api/intelligence/sessions");
  expect(await history.json()).toEqual({ sessions: [] });
  expect((await request.get("/api/admin/overview")).status()).toBe(401);
  expect((await request.get("/api/admin/cost-intelligence")).status()).toBe(401);
  expect((await request.post("/api/mcp", {
    data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
  })).status()).toBe(401);
  const health = await request.get("/api/health");
  const healthJson = await health.json();
  expect(JSON.stringify(healthJson)).not.toMatch(/SUPABASE_SERVICE_ROLE_KEY|XAI_API_KEY/);
  expect(healthJson.provider).toBe("xai_grok");
});
