import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { parseResources, parseSlots } from "../../lib/providers/cintoia";
import { parsePlayFi } from "../../lib/providers/playfi";
import { parseEsport } from "../../lib/providers/esport";
import { venues } from "../../lib/venues";
import AxeBuilder from "@axe-core/playwright";
const read = (name: string) => readFileSync(`${process.cwd()}/tests/fixtures/${name}`, "utf8");
const json = (name: string) => JSON.parse(read(name));
const stamp = "2026-09-12T10:00:00.000Z";
async function setup(page: Page, mode: "ok" | "failure" | "partial" | "empty" | "horizon" | "partial-empty" = "ok", venueIds?: string) {
  let delay = 0;
  await page.clock.install({ time: new Date(stamp) });
  await page.route("**/api/availability?**", async route => {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const params = new URL(route.request().url()).searchParams;
    const id = params.get("venueIds")!;
    const date = params.get("date")!;
    const venue = venues.find(v => v.id === id)!;
    const name = ["martinmaki", "cherry"].includes(id) ? "evs" : id;
    const laajasaloSlots = () => ["1", "2"].flatMap(sport => parsePlayFi(read(`laajasalo-${sport === "1" ? "indoor" : "outdoor"}.html`).replaceAll("2026-09-23", "2026-09-12").replaceAll("22.09.2026", "12.09.2026"), venue, "2026-09-12", stamp, sport));
    let slots = mode === "empty" || mode === "partial-empty" ? [] : venue.provider === "cintoia" ? parseSlots(json(`${name}-slots.json`), parseResources(json(`${name}-resources.json`)), venue, date, stamp) : id === "laajasalo" ? laajasaloSlots() : venue.provider === "playfi" ? parsePlayFi(read(id === "smash" ? "playfi.html" : "olari.html"), venue, "2026-09-12", stamp) : parseEsport(read("esport4.html"), venue, "2026-09-12", "4", stamp);
    const status = id === "rosegarden" && (mode === "failure" || mode === "horizon") ? "error" : id === "esport" && (mode === "partial" || mode === "partial-empty") ? "partial" : "ok";
    if (status === "error") slots = [];
    await route.fulfill({ json: { slots, providers: [{ venueId: id, provider: venue.provider, status, fetchedAt: status === "error" ? null : stamp, ...(status !== "ok" ? { error: { code: mode === "horizon" ? "unsupported_range" : "network_error" } } : {}), ...(mode === "horizon" ? { bookingWindow: { firstDate: "2026-09-12", lastDate: "2026-09-27" } } : {}) }], partial: status !== "ok" } });
  });
  const params = new URLSearchParams({ date: mode === "horizon" ? "2026-09-28" : "2026-09-12", startTime: "17:00", endTime: "21:00" });
  if (venueIds !== undefined) params.set("venueIds", venueIds);
  await page.goto(`/?${params}`);
  return { delayResponses: () => { delay = 600; } };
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
  const order = page.getByRole("combobox", { name: "Järjestä vuorot" });
  await order.selectOption("price");
  await expect(page).toHaveURL(url => url.searchParams.get("sort") === "price");
  await page.reload();
  await expect(order).toHaveValue("price");
  await expect(page.getByRole("checkbox", { name: /Tapiolan Tennispuisto/ })).not.toBeChecked();
  await expect(page.getByRole("button", { name: "2 h", exact: true })).toHaveAttribute("aria-pressed", "true");
  await order.selectOption("earliest");
  await expect(page).toHaveURL(url => !url.searchParams.has("sort"));
});
test("provider failure is not a no-availability result and other venues remain bookable", async ({ page }) => {
  await setup(page, "failure");
  const rose = page.getByRole("article", { name: "Rosegarden" });
  await expect(rose).toContainText("Saatavuutta ei juuri nyt voitu tarkistaa");
  await expect(rose).not.toContainText("Ei vapaita vuoroja");
  await expect(page.getByRole("article", { name: "Smash Center" }).locator(".book-button").first()).toBeVisible();
});
test("returning visitors with the previous all-club default see new clubs", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("kentälle:venues", JSON.stringify(["tennispuisto", "rosegarden", "martinmaki", "cherry", "smash", "olari", "esport"]));
  });
  await setup(page);
  await expect(page.getByRole("checkbox", { name: /Laajasalon Tennishallit/ })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: /Grani Tennis/ })).toBeChecked();
});
test("a shared club filter loads only those clubs, including without AbortSignal.any", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(AbortSignal, "any", { value: undefined }));
  const requested: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === "/api/availability") requested.push(url.searchParams.get("venueIds")!);
  });
  await setup(page, "ok", "tennispuisto");
  await expect(page.getByRole("article", { name: "Tapiolan Tennispuisto" }).locator(".book-button").first()).toBeVisible();
  expect(requested).toEqual(["tennispuisto"]);
  await page.getByRole("checkbox", { name: /Smash Center/ }).check();
  await expect(page.getByRole("article", { name: "Smash Center" }).locator(".book-button").first()).toBeVisible();
  expect(requested).toEqual(["tennispuisto", "smash"]);
});
test("switching date ignores a late response from the previous day's refresh", async ({ page }) => {
  await setup(page, "ok", "tennispuisto");
  const park = page.getByRole("article", { name: "Tapiolan Tennispuisto" });
  await expect(park.locator(".book-button").first()).toBeVisible();
  let release!: () => void;
  const waitForRelease = new Promise<void>(resolve => { release = resolve; });
  let start!: () => void;
  const oldRequestStarted = new Promise<void>(resolve => { start = resolve; });
  let finish!: () => void;
  const oldResponseFinished = new Promise<void>(resolve => { finish = resolve; });
  await page.route("**/api/availability?**", async route => {
    const oldDay = new URL(route.request().url()).searchParams.get("date") === "2026-09-12";
    if (oldDay) { start(); await waitForRelease; }
    await route.fulfill({ json: { slots: [], providers: [{ venueId: "tennispuisto", provider: "cintoia", status: oldDay ? "error" : "ok", fetchedAt: null }] } });
    if (oldDay) finish();
  });
  const refresh = page.getByRole("button", { name: "Päivitä saatavuus" });
  await refresh.click();
  await oldRequestStarted;
  await page.getByLabel("Päivä", { exact: true }).fill("2026-09-13");
  await expect(park).toContainText("Ei vapaita vuoroja valitulla aikavälillä ja kestolla.");
  release();
  await oldResponseFinished;
  await expect(refresh).toBeEnabled();
  await expect(park).not.toContainText("Tarkistus epäonnistui");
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

test("new venues remain selectable on narrow screens and are included in the share URL", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 320, height: 844 });
  for (const name of ["Laajasalon Tennishallit", "Grani Tennis / Targa Arena"]) {
    const checkbox = page.getByRole("checkbox", { name: new RegExp(name) });
    await expect(checkbox).toBeChecked();
    await expect(page.getByRole("article", { name, exact: true })).toBeVisible();
    await checkbox.uncheck();
    await expect(page.getByRole("article", { name, exact: true })).toHaveCount(0);
    await checkbox.check();
  }
  await expect(page).toHaveURL(url => {
    const selected = url.searchParams.get("venueIds")?.split(",") ?? [];
    return selected.includes("laajasalo") && selected.includes("targa");
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `.artifacts/new-venues-${test.info().project.name}.png`, fullPage: true });
});

test("booking windows explain availability and offer a supported date", async ({ page }) => {
  await setup(page, "horizon");
  const rose = page.getByRole("article", { name: "Rosegarden" });
  await expect(rose).toContainText("Ei vielä varattavissa");
  await expect(rose).toContainText("12.9.–27.9.");
  await expect(rose).not.toContainText("Ei yhteyttä");
  await rose.getByRole("button", { name: "Näytä 27.9. vuorot" }).click();
  await expect(page.getByLabel("Päivä", { exact: true })).toHaveValue("2026-09-27");
});

test("partial empty results never claim a completely checked empty search", async ({ page }) => {
  await setup(page, "partial-empty");
  await expect(page.getByRole("heading", { name: "Kaikkia vuoroja ei voitu tarkistaa" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tälle haulle ei löytynyt vuoroa." })).toHaveCount(0);
});

test("refresh retains visible slots and expansion while checking fresh data", async ({ page }) => {
  const control = await setup(page);
  const park = page.getByRole("article", { name: "Tapiolan Tennispuisto" });
  const expand = park.getByRole("button", { name: /Näytä kaikki/ });
  await expand.click();
  const count = await park.locator(".book-button").count();
  control.delayResponses();
  const refresh = page.getByRole("button", { name: "Päivitä saatavuus" });
  await expect(refresh).toBeEnabled();
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await expect(park.locator(".book-button")).toHaveCount(count);
  await expect(refresh).toBeEnabled();
  await expect(park.getByRole("button", { name: "Näytä vähemmän" })).toHaveAttribute("aria-expanded", "true");
});

test("WCAG accessibility checks pass for results and provider failures", async ({ page }) => {
  await setup(page, "failure");
  await expect(page.getByRole("button", { name: "Päivitä saatavuus" })).toBeEnabled();
  const audit = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(audit.violations).toEqual([]);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("production API rejects invalid input and hides process diagnostics", async ({ request }) => {
  const response = await request.get("/api/availability?date=2026-02-30");
  expect(response.status()).toBe(400);
  expect(response.headers()["cache-control"]).toBe("no-store");
  expect(response.headers()["x-content-type-options"]).toBe("nosniff");
  expect((await request.get("/api/health")).status()).toBe(404);
});
