import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseResources, parseSlots } from "../../lib/providers/cintoia";
import { parsePlayFi } from "../../lib/providers/playfi";
import { parseEsport } from "../../lib/providers/esport";
import { venues } from "../../lib/venues";
const read = (name: string) => readFileSync(`${process.cwd()}/tests/fixtures/${name}`, "utf8");
const json = (name: string) => JSON.parse(read(name));
const stamp = "2026-09-12T10:00:00.000Z";
async function setup(page: Page, mode: "ok" | "failure" | "partial" | "empty" = "ok") {
  await page.clock.install({ time: new Date(stamp) });
  await page.route("**/api/availability?**", async route => {
    const params = new URL(route.request().url()).searchParams;
    const id = params.get("venueIds")!;
    const date = params.get("date")!;
    const venue = venues.find(v => v.id === id)!;
    const name = ["martinmaki", "cherry"].includes(id) ? "evs" : id;
    let slots = mode === "empty" ? [] : venue.provider === "cintoia" ? parseSlots(json(`${name}-slots.json`), parseResources(json(`${name}-resources.json`)), venue, date, stamp) : venue.provider === "playfi" ? parsePlayFi(read(id === "smash" ? "playfi.html" : "olari.html"), venue, "2026-09-12", stamp) : parseEsport(read("esport4.html"), venue, "2026-09-12", "4", stamp);
    const status = id === "rosegarden" && mode === "failure" ? "error" : id === "esport" && mode === "partial" ? "partial" : "ok";
    if (status === "error") slots = [];
    await route.fulfill({ json: { slots, providers: [{ venueId: id, provider: venue.provider, status, fetchedAt: status === "error" ? null : stamp, ...(status !== "ok" ? { error: { code: "network_error" } } : {}) }], partial: status !== "ok" } });
  });
  await page.goto("/?date=2026-09-12&startTime=17:00&endTime=21:00");
}
test("real-response fixture results, time filters, duration, venue selection and share URL", async ({ page }) => {
  await setup(page);
  await expect(page.getByRole("heading", { name: /vapaata vuoroa/ })).toBeVisible();
  const park = page.getByRole("article", { name: "Tapiolan Tennispuisto" });
  await expect(park.locator(".book-button").first()).toBeVisible();
  await page.getByLabel("Aikaisintaan", { exact: true }).selectOption("18:00");
  await expect(park.locator("time").first()).toHaveText("18:00");
  await expect(page).toHaveURL(/startTime=18%3A00/);
  await page.getByRole("button", { name: "2 h", exact: true }).click();
  await expect(park.locator(".slot-time").first()).toHaveText("18:00–20:00");
  await page.getByRole("checkbox", { name: /Tapiolan Tennispuisto/ }).uncheck();
  await expect(park).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("checkbox", { name: /Tapiolan Tennispuisto/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "2 h", exact: true })).toHaveAttribute("aria-pressed", "true");
});
test("provider failure is not a no-availability result and other venues remain bookable", async ({ page }) => {
  await setup(page, "failure");
  const rose = page.getByRole("article", { name: "Rosegarden" });
  await expect(rose).toContainText("Saatavuutta ei juuri nyt voitu tarkistaa");
  await expect(rose).not.toContainText("Ei vapaita vuoroja");
  await expect(page.getByRole("article", { name: "Smash Center" }).locator(".book-button").first()).toBeVisible();
});
test("partial court group results are marked explicitly", async ({ page }) => {
  await setup(page, "partial");
  const esport = page.getByRole("article", { name: "Esport Center" });
  await expect(esport).toContainText("Osa kentistä jäi tarkistamatta");
  await expect(esport.locator(".book-button").first()).toBeVisible();
});
test("genuine empty state suggests widening the search", async ({ page }) => {
  await setup(page, "empty");
  await expect(page.getByRole("heading", { name: "Tälle haulle ei löytynyt vuoroa." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Näytä koko päivän vuorot" })).toBeVisible();
});
test("responsive page has no horizontal overflow and booking links remain accessible", async ({ page }) => {
  await setup(page);
  await expect(page.locator(".book-button").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const link = page.locator(".book-button").first();
  await link.focus();
  await expect(link).toBeFocused();
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  const height = await link.evaluate(el => el.getBoundingClientRect().height);
  expect(height).toBeGreaterThanOrEqual(39);
  await page.screenshot({ path: `.artifacts/test-${test.info().project.name}.png`, fullPage: true });
});
