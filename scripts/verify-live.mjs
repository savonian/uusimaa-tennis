import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const id = process.argv[2] || 'tennispuisto';
const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
const date = process.env.VERIFY_DATE || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(new Date());
const configurations = {
  targa: ['https://targaarena.cintoia.com/?_rcat=' + (process.argv[3] === 'outdoor' ? 'ulkotennis' : 'tennis'), process.argv[3] === 'outdoor' ? 'Ulkotennis' : 'Tennis', process.argv[3] === 'outdoor' ? 'Grani ' : 'T'],
  tennispuisto: ['https://tennispuisto.cintoia.com/', 'Sisätennis', 'Sisätennis'],
  rosegarden: ['https://rosegarden.cintoia.com/', 'Tennis', 'Tennis '],
  martinmaki: ['https://evs.feel.cintoia.com/?_c=tennis%20martinm%C3%A4ki', 'Martinmäki', 'Martinmäki '],
  cherry: ['https://evs.feel.cintoia.com/', 'Cherry Arena', 'Cherry '],
};
if (!configurations[id]) throw new Error('Unknown venue');
const [url, category, prefix] = configurations[id];
await mkdir('.artifacts', { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki' });
  const loaded = page.waitForResponse(r => r.url().includes('falconft.s3.') && r.status() === 200);
  await page.context().addCookies([{ name: 'selectedDay', value: date, url, secure: true, sameSite: 'Lax' }]);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await loaded;
  await page.getByText(category, { exact: true }).first().waitFor();
  if (id === 'martinmaki') await page.getByText('Martinmäki', { exact: true }).first().click();
  const api = await fetch(`${baseUrl}/api/availability?venueIds=${id}&date=${date}`).then(r => r.json());
  assert.equal(api.providers[0].status, 'ok', JSON.stringify(api.providers));
  const candidates = api.slots.filter(s => s.courtName.startsWith(prefix) && (id !== 'targa' || s.indoor === (process.argv[3] !== 'outdoor')) && s.durationMinutes === 60);
  assert.ok(candidates.length > 0, 'No live one-hour slots to validate; inspect manually');
  const chosen = candidates.find(s => s.start.includes('T15:00')) || candidates[0];
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit' }).format(new Date(chosen.start));
  await page.getByText(time, { exact: true }).first().click();
  await page.getByText(chosen.courtName, { exact: true }).first().waitFor();
  const visible = await page.locator('body').innerText();
  console.log(visible.slice(0, 10000));
  assert.ok(visible.includes(chosen.courtName));
  const expandedText = visible.slice(visible.indexOf(time + '\n'));
  const courtText = expandedText.slice(expandedText.indexOf(chosen.courtName + '\n'));
  assert.ok(courtText.startsWith(chosen.courtName + '\n1 h\n'), 'One-hour duration not found for selected court');
  if (chosen.price !== undefined) assert.ok(courtText.startsWith(`${chosen.courtName}\n1 h\n${new Intl.NumberFormat('fi-FI').format(chosen.price)} €`), 'API price not found for selected court and duration');
  await page.screenshot({ path: `.artifacts/verified-${id}.png`, fullPage: true });
  const evidence = { checkedAt: new Date().toISOString(), source: url, category, localApi: chosen, visibleCalendar: visible };
  await writeFile(`.artifacts/verified-${id}.json`, JSON.stringify(evidence, null, 2));
  console.log('VERIFIED', id, time, chosen.courtName, chosen.price);
} finally { await browser.close(); }
