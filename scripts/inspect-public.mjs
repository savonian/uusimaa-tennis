import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
const sources = { playfi: 'https://play.fi/smashcenter/booking/booking-calendar', olari: 'https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=7', esport: 'https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2', local: 'http://localhost:3000/?startTime=17:00&endTime=21:00' };
const id = process.argv[2];
sources.esport4 = 'https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=4';
if (!sources[id]) throw new Error('Unknown public source');
await mkdir('.artifacts', { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki', viewport: { width: id === 'local' ? 1440 : 1280, height: 1000 } });
  const pending = [];
  page.on('response', response => {
    if (['xhr','fetch'].includes(response.request().resourceType())) {
      console.log('XHR', response.status(), response.url(), response.request().postData()?.slice(0,1000));
      if (id !== 'local' && new URL(response.url()).hostname === new URL(sources[id]).hostname) pending.push(response.text().then(body => writeFile(`.artifacts/${id}-xhr-${pending.length}.txt`, body)).catch(() => {}));
    }
  });
  page.on('pageerror', e => console.log('BROWSER ERROR', e.message));
  await page.goto(sources[id], { waitUntil: 'networkidle' });
  if (id === 'esport') {
    await page.getByText('Tennis 1-8', { exact: true }).click();
    await page.waitForLoadState('networkidle');
    console.log('PAGE URL', page.url());
    console.log('SCRIPTS', await page.locator('script[src]').evaluateAll(nodes => nodes.map(n => n.src)));
    await page.screenshot({ path: '.artifacts/esport-today.png', fullPage: true });
    await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle' }), page.locator('select[name="cdate"]').selectOption({ index: 1 })]);
  }
  if (id === 'local') await page.locator('.book-button').first().waitFor();
  await writeFile(`.artifacts/${id}.html`, await page.content());
  await writeFile(`.artifacts/${id}.txt`, await page.locator('body').innerText());
  console.log((await page.locator('body').innerText()).slice(0,16000));
  await page.screenshot({ path: `.artifacts/${id}.png`, fullPage: true });
  if (id === 'local') { await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: '.artifacts/local-mobile.png', fullPage: true }); console.log('overflow',await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)); }
  await Promise.allSettled(pending);
} finally { await browser.close(); }
