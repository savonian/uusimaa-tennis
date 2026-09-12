import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { load } from 'cheerio';
await mkdir('tests/fixtures', { recursive: true });
const files = await readdir('.artifacts');
for (const venue of ['tennispuisto', 'rosegarden', 'evs']) {
  const captured = JSON.parse(await readFile(`.artifacts/${venue}-ui-get-getResources.json`, 'utf8'));
  const result = JSON.parse(captured.body).result;
  // Retain only public court metadata used by parsing. No customer data or tokens.
  const resources = Object.fromEntries(Object.entries(result).map(([id, r]) => [id, { displayName: r.displayName, sport: r.sport, type: r.type, category: r.category }]));
  await writeFile(`tests/fixtures/${venue}-resources.json`, JSON.stringify({ result: resources }, null, 2) + '\n');
  const blob = files.find(name => name.startsWith(venue + '-') && name.endsWith('_json.json'));
  const response = JSON.parse(await readFile(`.artifacts/${blob}`, 'utf8'));
  await writeFile(`tests/fixtures/${venue}-slots.json`, JSON.stringify(JSON.parse(response.body), null, 2) + '\n');
}
for (const venue of ['playfi', 'olari', 'esport', 'esport4']) {
  const $ = load(await readFile(`.artifacts/${venue}.html`, 'utf8'));
  let html;
  if (venue.startsWith('esport')) {
    html = '<form name="filter_form">' + $('input[name=pageId][checked]').prop('outerHTML') + $('select[name=cdate]').prop('outerHTML') + '</form>' + $('#cal_table').prop('outerHTML');
  } else {
    html = '<form id="form-booking">' + ['p_laji', 'p_pvm'].map(id => $('#bookingcalform-' + id).prop('outerHTML')).join('') + '</form>' + $('.booking-table').prop('outerHTML');
    const picker = $('script').toArray().map(el => $(el).text()).join('\n').match(/window\.kvDatepicker_\w+\s*=\s*(\{[^;]+\});/);
    if (!picker) throw new Error('Missing public date-picker configuration');
    const { startDate, endDate } = JSON.parse(picker[1]);
    html += '<script>window.kvDatepicker_fixture = ' + JSON.stringify({ startDate, endDate }) + ';</script>';
  }
  await writeFile(`tests/fixtures/${venue}.html`, html + '\n');
}
