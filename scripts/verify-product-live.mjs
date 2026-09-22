import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.env.BASE_URL || 'http://localhost:3000';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(new Date());
const day = new Date(`${today}T12:00:00Z`); day.setUTCDate(day.getUTCDate() + 1);
const date = process.env.VERIFY_DATE || day.toISOString().slice(0, 10);
await mkdir('.artifacts', { recursive: true });
const browser = await chromium.launch();
try {
  const response = await fetch(`${base}/api/availability?date=${date}`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.providers.length, 9);
  console.log('PROVIDERS', data.providers);
  const page = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki', viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`${base}/?date=${date}&startTime=08:00&endTime=22:00`, { waitUntil: 'networkidle' });
  await page.locator('.book-button').first().waitFor();
  await page.locator('.refresh-button:not(:disabled)').waitFor({ timeout: 60000 });
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width < 700 ? 844 : 1000 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Overflow at ${width}px`);
    await page.screenshot({ path: `.artifacts/product-live-${width}.png`, fullPage: true });
    await page.screenshot({ path: `.artifacts/product-live-${width}-viewport.png` });
  }
  assert.deepEqual(errors, []);
  const links = [];
  for (const id of ['laajasalo', 'targa', 'smash', 'olari', 'esport', 'rosegarden', 'tennispuisto', 'martinmaki', 'cherry']) {
    const slot = data.slots.find(s => s.venueId === id);
    if (!slot) { links.push({ venue: id, skipped: 'No confirmed slot', status: data.providers.find(p => p.venueId === id) }); continue; }
    const destination = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki' });
    // Cintoia keeps a Firestore stream open: wait for visible UI, not network idleness.
    const result = await destination.goto(slot.bookingUrl, { waitUntil: 'domcontentloaded' });
    assert.ok(result?.ok(), `${id}: booking destination HTTP ${result?.status()}`);
    if (slot.provider === 'cintoia') {
      const categories = { targa: slot.indoor ? 'Tennis' : 'Ulkotennis', tennispuisto: new URL(slot.bookingUrl).searchParams.get('_rcat') === 'ulkotennis' ? 'Ulkotennis' : 'Sisätennis', rosegarden: 'Tennis', martinmaki: 'Martinmäki', cherry: 'Cherry Arena' };
      await expect(destination.getByRole('button', { name: categories[id], exact: true })).toHaveClass(/\bactive\b/, { timeout: 15000 });
    }
    const body = await destination.locator('body').innerText();
    assert.ok(body.trim().length > 40, `${id}: empty booking destination`);
    assert.equal(new URL(destination.url()).hostname, new URL(slot.bookingUrl).hostname);
    if (slot.provider === 'playfi') assert.match(body, /kirjaudu|varaus|varaaminen/i);
    if (slot.provider === 'esport') assert.equal(await destination.locator('select[name=cdate]').inputValue(), date.split('-').reverse().join('.'));
    links.push({ venue: id, requested: slot.bookingUrl, landed: destination.url(), status: result.status(), kind: slot.bookingLinkKind, visibleText: body.slice(0, 1200) });
    await destination.screenshot({ path: `.artifacts/booking-link-${id}.png` });
    await destination.close();
  }
  await writeFile('.artifacts/verified-product.json', JSON.stringify({ checkedAt: new Date().toISOString(), date, providers: data.providers, viewportWidths: [1440, 768, 390, 320], errors, links }, null, 2));
  console.log('Visual layouts and available booking links verified', links.map(l => ({ venue: l.venue, status: l.status, landed: l.landed })));
} finally { await browser.close(); }
