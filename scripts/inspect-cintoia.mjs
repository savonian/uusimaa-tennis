import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

// Public, anonymous browsing only. Local artifacts are intentionally not committed.
const venue = process.argv[2] || 'tennispuisto';
const hosts = { targa: 'targaarena.cintoia.com', tennispuisto: 'tennispuisto.cintoia.com', rosegarden: 'rosegarden.cintoia.com', evs: 'evs.feel.cintoia.com' };
if (!hosts[venue]) throw new Error('Unknown venue');
await mkdir('.artifacts', { recursive: true });
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ locale: 'fi-FI', timezoneId: 'Europe/Helsinki' });
const pending = [];
page.on('response', response => {
  if (['fetch', 'xhr'].includes(response.request().resourceType())) {
    pending.push((async () => {
      const url = response.url();
      console.log(response.status(), response.request().method(), url.split('?')[0]);
      if (/cloudfunctions|amazonaws/.test(url)) {
        const body = await response.text().catch(() => '');
        const query = response.request().postData();
        let suffix = '';
        try { suffix = '-' + JSON.parse(query).data.q; } catch {}
        const name = url.split('/').pop().split('?')[0].replace(/[^a-z0-9_-]/gi, '_') + suffix;
        await writeFile(`.artifacts/${venue}-${name}.json`, JSON.stringify({ url, request: response.request().postData(), body }, null, 2));
      }
    })());
  }
});
try {
  await page.goto(`https://${hosts[venue]}`, { waitUntil: 'domcontentloaded' });
  await page.getByText('36,00').first().waitFor({ timeout: 20000 }).catch(() => {});
  await page.screenshot({ path: `.artifacts/${venue}.png`, fullPage: true });
  await writeFile(`.artifacts/${venue}.txt`, await page.locator('body').innerText());
  console.log((await page.locator('body').innerText()).slice(0, 18000));
  await Promise.allSettled(pending);
} finally { await browser.close(); }
