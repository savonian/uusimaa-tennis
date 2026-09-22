import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const id = process.argv[2];
const esportGroup = process.argv[3] === '4' ? '4' : '3';
if (!['smash', 'olari', 'esport', 'laajasalo'].includes(id)) throw new Error('Choose smash, olari, laajasalo or esport');
const date = process.env.VERIFY_DATE || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(new Date());
const baseUrl = process.env.BASE_URL || 'http://localhost:3000';
const url = id === 'esport' ? `https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=${esportGroup}&cdate=${date.split('-').reverse().join('.')}` : `https://play.fi/${id === 'laajasalo' ? 'laajasalo' : 'smashcenter'}/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=${id === 'laajasalo' && process.argv[3] === '2' ? 2 : id === 'olari' ? 7 : 1}&BookingCalForm%5Bp_pvm%5D=${date}`;
await mkdir('.artifacts', { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki', viewport: { width: 1280, height: 960 } });
  await page.goto(url, { waitUntil: 'networkidle' });
  const data = await fetch(`${baseUrl}/api/availability?venueIds=${id}&date=${date}`).then(r => r.json());
  assert.equal(data.providers[0].status, 'ok', JSON.stringify(data.providers));
  let checked;
  if (id !== 'esport') {
    const candidates = data.slots.filter(s => id !== 'laajasalo' || s.indoor === (process.argv[3] !== '2'));
    checked = candidates.find(s => s.start.includes('T15:00')) || candidates[0];
    assert.ok(checked, 'No live slots; manual empty-calendar check required');
    const link = page.locator('.booking-table a').filter({ hasText: checked.courtName }).filter({ hasText: new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit' }).format(new Date(checked.start)) }).first();
    assert.ok(await link.isVisible(), 'Normalized booking is not visible in public calendar');
    assert.equal(new URL(await link.getAttribute('href'), 'https://play.fi').href, checked.bookingUrl);
    console.log('VISIBLE BOOKING', await link.innerText(), checked.durationMinutes, 'minutes');
  } else {
    checked = esportGroup === '4' ? data.slots.find(s => s.bookingUrl.includes('pageId=4')) : data.slots.find(s => s.courtName === 'Tennis 2' && s.start.includes('T14:00')) || data.slots.find(s => Number(s.courtId) <= 107);
    assert.ok(checked, 'No live Esport slot to validate');
    const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Helsinki', hour: '2-digit', minute: '2-digit' }).format(new Date(checked.start));
    const headers = await page.locator('#cal_table th.rescal_header').allTextContents();
    const index = headers.findIndex(t => t.trim() === checked.courtName);
    const row = page.locator('#cal_table tr').filter({ has: page.locator('th.datarow', { hasText: `${time} -` }) }).last();
    const cell = row.locator(':scope > td').nth(index);
    assert.ok(await cell.isVisible());
    assert.ok((await cell.getAttribute('class')).includes('res_success'));
    assert.ok((await cell.getAttribute('class')).includes('state_white'));
    console.log('VISIBLE AVAILABLE CELL', checked.courtName, await row.locator('th.datarow').innerText(), await cell.getAttribute('class'));
  }
  await page.screenshot({ path: `.artifacts/verified-${id}.png`, fullPage: true });
  await writeFile(`.artifacts/verified-${id}.json`, JSON.stringify({ checkedAt: new Date().toISOString(), source: url, localApi: checked }, null, 2));
  console.log('VERIFIED', id, checked.courtName, checked.start);
} finally { await browser.close(); }
