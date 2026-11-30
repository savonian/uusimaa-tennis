import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load } from 'cheerio';
import { parsePlayFi, parsePlayFiWindow, playFiCalendarUrl, PlayFiProvider } from '../lib/providers/playfi';
import { parseSlots, parseResources, parseCintoiaWindow, CintoiaProvider } from '../lib/providers/cintoia';
import { venues, cintoiaAccounts } from '../lib/venues';
import { venueCalendarUrl } from '../lib/booking';
const read = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const json = (name: string) => JSON.parse(read(name));
const venue = (id: string) => venues.find(v => v.id === id)!;
const date = '2026-09-23', stamp = '2026-09-22T14:00:00.000Z';
const laaja = (sport: string) => read(`laajasalo-${sport === '1' ? 'indoor' : 'outdoor'}.html`);

test('Laajasalo includes six indoor and four outdoor courts, short slots, and exact tenant links', () => {
  for (const sport of ['1', '2']) {
    const slots = parsePlayFi(laaja(sport), venue('laajasalo'), date, stamp, sport);
    assert.deepEqual([...new Set(slots.map(s => s.courtName))].sort(), sport === '1' ? ['T1','T2','T3','T4','T5','T6'] : ['Kova T10','Massa T7','Massa T8','Massa T9']);
    assert.ok(slots.every(s => s.indoor === (sport === '1') && s.price === undefined));
    assert.ok(slots.some(s => s.durationMinutes === 60));
    if (sport === '1') assert.ok(slots.some(s => s.durationMinutes === 30));
    const closing = load(laaja(sport));
    closing('.booking-table table').append('<tr><td class="s-avail-short">T1<br>22:30</td></tr>');
    assert.deepEqual(parsePlayFi(closing.html(),venue('laajasalo'),date,stamp,sport),slots);
    for (const slot of slots) {
      const url = new URL(slot.bookingUrl);
      assert.equal(url.pathname, '/laajasalo/booking/create-booking');
      assert.equal(url.searchParams.get('resid'), slot.courtId);
      assert.equal(Number(url.searchParams.get('kesto')), slot.durationMinutes);
      assert.ok(url.searchParams.get('alkuaika')?.startsWith(date));
    }
    const url = new URL(playFiCalendarUrl('laajasalo', date, sport));
    assert.equal(url.searchParams.get('BookingCalForm[p_laji]'), sport);
    assert.equal(url.pathname, '/laajasalo/booking/booking-calendar');
    assert.deepEqual(parsePlayFiWindow(laaja(sport)), {firstDate:'2026-09-22',lastDate:'2026-10-20'});
    assert.throws(() => parsePlayFi(laaja(sport), venue('laajasalo'), '2026-10-21', stamp, sport), {code:'unsupported_range'});
    assert.throws(() => parsePlayFi(laaja(sport), venue('laajasalo'), date, stamp, sport === '1' ? '2' : '1'), {code:'response_changed'});
    assert.throws(() => parsePlayFi(laaja(sport).replaceAll('/laajasalo/booking/create-booking', '/smashcenter/booking/create-booking'), venue('laajasalo'), date, stamp, sport), {code:'response_changed'});
    const $ = load(laaja(sport));
    $('.s-avail, .s-avail-short').attr('class','s-booked').empty();
    assert.deepEqual(parsePlayFi($.html(), venue('laajasalo'), date, stamp, sport), []);
  }
  assert.equal(new URL(venueCalendarUrl(venue('laajasalo'), date)).searchParams.get('BookingCalForm[p_pvm]'), date);
});

test('Laajasalo treats its closed seasonal calendar as checked and uses the quoted price for the offered duration', () => {
  const outdoor = load(laaja('2'));
  outdoor('.booking-table table').empty().after('<p>Ei aukioloaikaa valitulle päivälle.</p>');
  assert.deepEqual(parsePlayFi(outdoor.html(), venue('laajasalo'), date, stamp, '2'), []);
  outdoor('.booking-table p').text('Tuntematon virhe.');
  assert.throws(() => parsePlayFi(outdoor.html(), venue('laajasalo'), date, stamp, '2'), { code: 'response_changed' });

  const indoor = load(laaja('1'));
  const anchor = indoor('.s-avail a').first();
  const href = new URL(anchor.attr('href')!, 'https://play.fi').href;
  const duration = new URL(href).searchParams.get('kesto');
  anchor.after('<span>21,50&nbsp;€<br><small>(' + duration + '&nbsp;min)</small></span>');
  const quotedSlot = () => parsePlayFi(indoor.html(), venue('laajasalo'), date, stamp, '1').find(s => s.bookingUrl === href)!;
  assert.equal(quotedSlot().price, 21.5);
  assert.equal(quotedSlot().currency, 'EUR');
  anchor.next().find('small').text('(15 min)');
  assert.equal(quotedSlot().price, undefined);
});

test('Laajasalo merges groups; failed or malformed groups stay partial even with no available slots', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async input => new Response(laaja(new URL(String(input)).searchParams.get('BookingCalForm[p_laji]')!));
    assert.equal((await new PlayFiProvider().getAvailability(venue('laajasalo'),date)).status,'ok');
    for (const empty of [false,true]) {
      const $=load(laaja('1')); if(empty) $('.s-avail, .s-avail-short').attr('class','s-booked').empty();
      globalThis.fetch = async input => new URL(String(input)).searchParams.get('BookingCalForm[p_laji]') === '1' ? new Response($.html()) : new Response('down',{status:503});
      const result = await new PlayFiProvider().getAvailability(venue('laajasalo'),date);
      assert.equal(result.status,'partial'); assert.equal(result.error?.code,'unavailable');
      assert.ok(result.slots.every(s=>s.indoor)); if(empty) assert.deepEqual(result.slots,[]);
    }
    globalThis.fetch = async () => new Response('<html>Maintenance</html>');
    await assert.rejects(new PlayFiProvider().getAvailability(venue('laajasalo'),date),{code:'response_changed'});
  } finally { globalThis.fetch = original; }
});

test('Targa includes every indoor/Grani/Targa outdoor court, source duration prices, and excludes other sports/equipment', () => {
  const slots = parseSlots(json('targa-slots.json'),parseResources(json('targa-resources.json')),venue('targa'),date,stamp);
  assert.deepEqual([...new Set(slots.map(s=>s.courtName))].sort(), ['Grani 1','Grani 2','Grani 3','T1','T2','T3 AKTIA','T4','T5','Targa 1','Targa 2']);
  assert.deepEqual([...new Set(slots.map(s=>s.durationMinutes))].sort((a,b)=>a-b),[60,90,120,150,180]);
  for(const s of slots) {
    const outside=/^(Grani|Targa) /.test(s.courtName);
    assert.equal(s.indoor,!outside);
    assert.equal(new URL(s.bookingUrl).host,'targaarena.cintoia.com');
    assert.equal(new URL(s.bookingUrl).searchParams.get('_rcat'),outside?'ulkotennis':'tennis');
    assert.equal(s.bookingLinkKind,'calendar');
  }
  const grani = slots.find(s=>s.courtName==='Grani 1' && s.durationMinutes===90)!;
  assert.equal(grani.price,27); assert.equal(grani.currency,'EUR');
  const court=grani.courtId;
  assert.equal(parseSlots({[court]:[{s:'1200',e:'1300'}]},parseResources(json('targa-resources.json')),venue('targa'),date,stamp)[0].price,undefined);
  assert.deepEqual(parseCintoiaWindow(json('targa-config.json'),cintoiaAccounts.targa,'2026-09-22'),{firstDate:'2026-09-22',lastDate:'2026-10-06'});
  assert.throws(()=>parseResources({result:{}}),{code:'unavailable'});
  assert.throws(()=>parseSlots({unknown:[]},parseResources(json('targa-resources.json')),venue('targa'),date,stamp),{code:'response_changed'});
});

test('Targa missing daily publication remains unavailable, never an empty checked calendar', async () => {
  const original=globalThis.fetch;
  try {
    globalThis.fetch=async input=>Response.json(String(input).includes('runQuery')?json('targa-config.json'):String(input).includes('ui-get')?json('targa-resources.json'):{fields:{}});
    await assert.rejects(new CintoiaProvider().getAvailability(venue('targa'),new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Helsinki'}).format(new Date())),{code:'unavailable'});
  } finally {globalThis.fetch=original;}
});
