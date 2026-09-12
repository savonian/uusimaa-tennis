import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { load } from 'cheerio';

await mkdir('.artifacts', { recursive: true });
const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Helsinki' }).format(new Date());
const browser = await chromium.launch();
try {
  for (const [id, url] of Object.entries({ tennispuisto: 'https://tennispuisto.cintoia.com/', rosegarden: 'https://rosegarden.cintoia.com/', evs: 'https://evs.feel.cintoia.com/' })) {
    const page = await browser.newPage({ timezoneId: 'Europe/Helsinki', locale: 'fi-FI' });
    const requests = [];
    page.on('request', r => { if (/firestore|firebaseio/.test(r.url())) requests.push({ url: r.url(), body: r.postData() }); });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.getByText('Kirjaudu', { exact: true }).first().waitFor();
    await page.locator('.react-datepicker-wrapper, input[type=date]').first().waitFor();
    const native = await page.locator('input[type=date]').evaluateAll(nodes => nodes.map(n => ({ min: n.min, max: n.max, value: n.value })));
    let days = [];
    if (!native.length) {
      await page.locator('.react-datepicker-wrapper svg').click();
      await page.locator('.react-datepicker__day').first().waitFor();
      const collect = () => page.locator('.react-datepicker__day').evaluateAll(nodes => nodes.map(n => ({ text: n.textContent, label: n.getAttribute('aria-label'), disabled: n.getAttribute('aria-disabled'), class: n.className })));
      days = await collect();
      const next = page.locator('.react-datepicker__navigation--next');
      if (await next.count()) { await next.click(); days.push(...await collect()); }
    }
    await writeFile(`.artifacts/horizon-${id}.json`, JSON.stringify({ checkedAt: new Date().toISOString(), today, url, days, native, requests }, null, 2));
    console.log(id, 'visible limits', native.length ? native : days.filter(d => d.disabled === 'false').map(d => d.label));
    await page.screenshot({ path: `.artifacts/horizon-${id}.png` });
    await page.close();
    const configResponse = await fetch('https://firestore.googleapis.com/v1/projects/falcon-328a1/databases/(default)/documents:runQuery', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'inits' }], where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'type' }, op: 'EQUAL', value: { stringValue: 'webr' } } },
        { fieldFilter: { field: { fieldPath: 'hosts' }, op: 'ARRAY_CONTAINS', value: { stringValue: new URL(url).hostname } } },
      ] } } } }), signal: AbortSignal.timeout(15000),
    });
    const config = await configResponse.json();
    await writeFile(`.artifacts/config-${id}.json`, JSON.stringify(config, null, 2));
    console.log(id, 'config', configResponse.status, config.map(r => ({ name: r.document?.name, daysahead: r.document?.fields?.daysahead, account: r.document?.fields?.accountkey })));
  }
  for (const [id, url] of Object.entries({ smash: 'https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=1', olari: 'https://play.fi/smashcenter/booking/booking-calendar?BookingCalForm%5Bp_laji%5D=7', esport: 'https://varaus.esportcenter.fi/varaus/index.php?func=mod_rc_v2&pageId=3' })) {
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
    const html = await response.text();
    const $ = load(html);
    const evidence = { checkedAt: new Date().toISOString(), today, url, picker: html.match(/window\.kvDatepicker_\w+\s*=\s*[^;]+/g), dates: $('select[name=cdate] option').toArray().map(n => $(n).attr('value')) };
    await writeFile(`.artifacts/horizon-${id}.json`, JSON.stringify(evidence, null, 2));
    await writeFile(`.artifacts/horizon-${id}.html`, html);
    console.log(id, evidence);
  }
} finally { await browser.close(); }
