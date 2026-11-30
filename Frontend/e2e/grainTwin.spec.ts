import { expect, test } from "@playwright/test";

const stagingBaseUrl = process.env.GRAINTWIN_E2E_BASE_URL;
const stagingApiUrl = process.env.GRAINTWIN_E2E_API_URL;
const siloId = process.env.GRAINTWIN_E2E_SILO_ID;
const cycleId = process.env.GRAINTWIN_E2E_CYCLE_ID;
const alertId = process.env.GRAINTWIN_E2E_ALERT_ID;
const stagingIsExplicitlyIsolated =
  process.env.GRAINTWIN_E2E_ENV === "staging"
  && process.env.GRAINTWIN_E2E_ISOLATED_DB === "true"
  && Boolean(stagingBaseUrl && stagingApiUrl);

test.describe("GrainTwin staging journeys", () => {
  test.skip(
    !stagingIsExplicitlyIsolated,
    "BLOCKED: set staging URL/API URL and confirm an isolated MongoDB database before running public API journeys.",
  );

  test("opens pages without authentication and switches theme", async ({ page }) => {
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { name: "Analytics", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Sign in" })).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Storage Overview" })).toBeVisible();
    for (const route of [
      { label: "Live Monitoring", heading: "Live Monitoring" },
      { label: "Silos", heading: "Silos" },
      { label: "Storage Cycles", heading: "Storage Cycles" },
      { label: "Grain Profiles", heading: "Grain Profiles" },
      { label: "Alerts", heading: "Alert Center" },
      { label: "Devices", heading: "Devices" },
      { label: "Analytics", heading: "Analytics" },
      { label: "Reports", heading: "Reports" },
      { label: "Settings", heading: "Settings" },
    ]) {
      await page.getByRole("link", { name: route.label }).click();
      await expect(page.getByRole("heading", { name: route.heading, level: 1 })).toBeVisible();
    }

    await page.getByRole("button", { name: "Toggle theme" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test.describe("requires seeded telemetry", () => {
    test.skip(!siloId || !cycleId, "BLOCKED: a staging silo and cycle fixture are required.");

    test("selects the configured silo and cycle and shows actual telemetry and risk", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Live Monitoring" }).click();
    const selectors = page.getByRole("combobox");
    await selectors.nth(0).selectOption(siloId!);
    await selectors.nth(2).selectOption(cycleId!);

    await expect(page.getByText("Current Reading")).toBeVisible();
    await expect(page.getByText("Operational Risk Assessment")).toBeVisible();
    await expect(page.locator(".telemetry-grid .metric-card").first()).toBeVisible();
    await expect(page.locator(".risk-category")).not.toBeEmpty();
    });
  });

  test.describe("requires a disposable alert fixture", () => {
    test.skip(!alertId, "BLOCKED: a disposable staging alert fixture is required.");

    test("acknowledges the explicitly seeded staging alert", async ({ page, request }) => {
    await page.goto("/");
    const alertResponse = await request.get(`${apiEndpoint()}/alerts/${encodeURIComponent(alertId!)}`);
    expect(alertResponse.ok()).toBeTruthy();
    const alert = await alertResponse.json() as { message: string; acknowledgedAt?: string | null };
    expect(alert.acknowledgedAt).toBeFalsy();

    await page.getByRole("link", { name: "Alerts" }).click();
    const alertRow = page.locator(".alert-item").filter({ hasText: alert.message });
    const acknowledgeButton = alertRow.getByRole("button", { name: "Acknowledge" });
    await expect(acknowledgeButton).toBeVisible();
    await acknowledgeButton.click();
    await expect(page.getByText("Alert acknowledged")).toBeVisible();
    await expect(alertRow.getByRole("button", { name: "Acknowledge" })).toHaveCount(0);
    });
  });

  test("creates, edits, and deletes a grain profile with cleanup", async ({ page, request }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Grain Profiles" }).click();
    const name = `E2E profile ${Date.now()}`;
    let createdProfileId: string | undefined;

    try {
      await page.getByRole("button", { name: "Create profile" }).click();
      await page.getByLabel("Grain name").fill(name);
      await page.getByLabel("Temperature warning (°C)").fill("28");
      await page.getByLabel("Humidity warning (%)").fill("70");
      await page.getByLabel("Grain moisture warning (%)").fill("14");
      await page.getByLabel("Source references (one per line)").fill("E2E disposable staging fixture");
      await page.getByLabel("Configuration version").fill("1.0");
      const createResponsePromise = page.waitForResponse((response) =>
        response.request().method() === "POST"
        && new URL(response.url()).pathname.endsWith("/grain-profiles"),
      );
      await page.getByRole("button", { name: "Save" }).click();
      const createResponse = await createResponsePromise;
      expect(createResponse.ok()).toBeTruthy();
      const createdProfile = await createResponse.json() as { _id: string };
      createdProfileId = createdProfile._id;

      const profileCard = page.locator(".resource-card").filter({ hasText: name });
      await expect(profileCard).toBeVisible();

      await profileCard.getByRole("button", { name: "Edit" }).click();
      await page.getByLabel("Grain name").fill(`${name} updated`);
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText(`${name} updated`)).toBeVisible();

      page.once("dialog", (dialog) => dialog.accept());
      await page.locator(".resource-card").filter({ hasText: `${name} updated` }).getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText(`${name} updated`)).toHaveCount(0);
      createdProfileId = undefined;
    } finally {
      if (createdProfileId) {
        const cleanupResponse = await request.delete(
          `${apiEndpoint()}/grain-profiles/${encodeURIComponent(createdProfileId)}`,
        );
        expect(cleanupResponse.ok() || cleanupResponse.status() === 404).toBeTruthy();
      } else {
        const profilesResponse = await request.get(`${apiEndpoint()}/grain-profiles?page=1&limit=100`);
        if (profilesResponse.ok()) {
          const payload = await profilesResponse.json() as {
            items: Array<{ _id: string; name: string }>;
          };
          const createdProfile = payload.items.find((profile) =>
            profile.name === name || profile.name === `${name} updated`,
          );
          if (createdProfile) {
            const cleanupResponse = await request.delete(
              `${apiEndpoint()}/grain-profiles/${encodeURIComponent(createdProfile._id)}`,
            );
            expect(cleanupResponse.ok() || cleanupResponse.status() === 404).toBeTruthy();
          }
        }
      }
    }
  });

  test("downloads CSV and PDF reports", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Reports" }).click();
    const csvDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /CSV/ }).click();
    expect((await csvDownload).suggestedFilename()).toMatch(/\.csv$/i);

    const pdfDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: /PDF/ }).click();
    expect((await pdfDownload).suggestedFilename()).toMatch(/\.pdf$/i);
  });
});

function apiEndpoint(): string {
  return stagingApiUrl!.replace(/\/+$/, "");
}
