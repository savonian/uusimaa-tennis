'use client';
/* eslint-disable react-hooks/set-state-in-effect */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { venues } from '@/lib/venues';
import { helsinkiDate, helsinkiInstant, isDate, addDays } from '@/lib/time';
import { coverageState, expectedWatchScopes, validateWatch, type Watch, type WatchScopeStatus, type WatchSpec } from '@/lib/watches/model';

type TelegramBotLogin = { token: string; botUrl: string; expiresAt: string };
async function readJson(r: Response) {
  const text = await r.text();
  if (!text) throw new Error('Palvelin ei vastannut. Yritä uudelleen.');
  try { return JSON.parse(text); } catch { throw new Error('Palvelimen vastaus oli virheellinen. Yritä uudelleen.'); }
}

export default function Watches({ botUsername }: { botUsername: string }) {
  const [now, setNow] = useState(0);
  const [client, setClient] = useState<SupabaseClient>();
  const [token, setToken] = useState('');
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const [list, setList] = useState<Watch[]>([]);
  const [coverage, setCoverage] = useState<WatchScopeStatus[]>([]); const [staleAfterSeconds, setStaleAfterSeconds] = useState(900);
  const [linked, setLinked] = useState(false);
  const [telegramLogin, setTelegramLogin] = useState<TelegramBotLogin>();
  const [spec, setSpec] = useState<WatchSpec>();
  const [courts, setCourts] = useState<{id:string; name:string}[]>([]);
  const [events, setEvents] = useState<{id:string; state:string; created_at:string}[]>([]);
  useEffect(() => {
    setNow(Date.now());
    const p = new URLSearchParams(location.search), requestedDate = p.get('date') || '';
    const date = isDate(requestedDate) && requestedDate >= helsinkiDate() && requestedDate <= addDays(helsinkiDate(),30) ? requestedDate : helsinkiDate();
    setSpec({ venueIds: p.has('venueIds') ? p.get('venueIds')!.split(',').filter(Boolean) : venues.map(v => v.id), courtIds: [], firstDate: date, lastDate: date, startTime: p.get('startTime') || '17:00', endTime: p.get('endTime') || '22:00', durationMinutes: Number(p.get('duration')) || 60, maxTotalPrice: null, expiresAt: helsinkiInstant(date,'24:00'), notifyExisting: false, notifications: true });
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) { setMessage('Seuranta ei ole vielä käytössä. Ylläpitäjän on määritettävä Supabase ja Telegram.'); return; }
    const c = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY); setClient(c);
    const savedLogin = sessionStorage.getItem('kenttalle-telegram-login');
    if (savedLogin) { try { setTelegramLogin(JSON.parse(savedLogin)); } catch { sessionStorage.removeItem('kenttalle-telegram-login'); } }
    const { data } = c.auth.onAuthStateChange((_event, session) => setToken(session?.access_token || ''));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!client || !telegramLogin || token) return;
    let stopped = false; let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const r = await fetch('/api/auth/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: telegramLogin.token }) });
        const data = await readJson(r);
        if (r.status === 202) { if (!stopped) timer = setTimeout(poll, 2000); return; }
        if (!r.ok) throw new Error(data.error || 'Telegram-kirjautuminen epäonnistui');
        const { error } = await client.auth.setSession({ access_token: data.accessToken, refresh_token: data.refreshToken });
        if (error) throw error;
        sessionStorage.removeItem('kenttalle-telegram-login'); setTelegramLogin(undefined); setMessage('Telegram on yhdistetty. Voit nyt tallentaa hakuvahdin.');
      } catch (error) {
        sessionStorage.removeItem('kenttalle-telegram-login'); setTelegramLogin(undefined); setMessage(error instanceof Error ? error.message : 'Telegram-kirjautuminen epäonnistui');
      }
    };
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [client, telegramLogin, token]);
  async function api(path = '', method = 'GET', body?: unknown) {
    const r = await fetch(`/api/watches${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await readJson(r); if (!r.ok) throw new Error(data.error || 'Pyyntö epäonnistui'); return data;
  }
  async function refresh() { setNow(Date.now()); const telegram = await api('/telegram','POST'); setLinked(telegram.linked); const watches = await api(); setList(watches.watches); setCoverage(watches.coverage); setStaleAfterSeconds(watches.staleAfterSeconds); const r = await client?.from('notification_events').select('id,state,created_at').order('created_at',{ascending:false}).limit(20); if (r?.data) setEvents(r.data); }
  async function action(fn: () => Promise<void>) { setBusy(true); setMessage(''); try { await fn(); } catch(e) { setMessage(e instanceof Error ? e.message : 'Pyyntö epäonnistui'); } finally { setBusy(false); } }
  async function startTelegramLogin() {
    await action(async () => {
      const r = await fetch('/api/auth/telegram', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
      const data = await readJson(r); if (!r.ok) throw new Error(data.error || 'Telegram-kirjautuminen epäonnistui');
      const login = data as TelegramBotLogin; sessionStorage.setItem('kenttalle-telegram-login', JSON.stringify(login)); setTelegramLogin(login);
      location.assign(login.botUrl);
    });
  }
  useEffect(() => { if (token) void action(refresh); else { setList([]); setEvents([]); } /* session changes reload owner data */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  const update = (patch: Partial<WatchSpec>) => setSpec(s => s && ({ ...s, ...patch }));
  const coverageFor = (watch: Watch) => coverage.filter(item => item.watch_id === watch.id);
  const scopeLabel = (scope: string) => { const [venueId, date] = scope.split(':'); return `${venues.find(v => v.id === venueId)?.name || venueId}, ${date}`; };
  const scopeState = (item?: WatchScopeStatus) => coverageState(item,now,staleAfterSeconds) === 'error' ? `Tarkistusongelma${item!.error_code ? ` (${item!.error_code})` : ''}; viimeisin onnistuminen ${item!.last_success_at ? new Date(item!.last_success_at).toLocaleString('fi-FI',{timeZone:'Europe/Helsinki'}) : 'puuttuu'}` : coverageState(item,now,staleAfterSeconds) === 'stale' ? `Kattavuus vanhentunut; viimeisin onnistuminen ${new Date(item!.last_success_at!).toLocaleString('fi-FI',{timeZone:'Europe/Helsinki'})}` : coverageState(item,now,staleAfterSeconds) === 'waiting' ? 'Odottaa ensimmäistä onnistunutta tarkistusta.' : `Viimeisin onnistunut tarkistus ${new Date(item!.last_success_at!).toLocaleString('fi-FI',{timeZone:'Europe/Helsinki'})}`;
  return <main className="watches-page"><Link href="/">← Takaisin kenttähakuun</Link><h1>Hakuvahdit</h1><p className="watch-lead">Valitse aika kerran. Saat Telegramiin viestin, kun sopiva vuoro löytyy. Hakuvahti ei varaa kenttää puolestasi.</p><ol className="watch-steps"><li>Jatka Telegramilla</li><li>Tallenna hakuvahti</li></ol><p role="status" className="watch-status">{message}</p>
    {!token ? <section><h2>1. Jatka Telegramilla</h2><p>Telegram tunnistaa sinut ja toimittaa ilmoitukset. Sähköpostia, salasanaa tai erillistä vahvistusviestiä ei tarvita.</p>{!botUsername ? <p>Telegram-kirjautumista ei ole vielä määritetty.</p> : telegramLogin ? <><p>Avaa Kentälle-botti Telegramissa ja paina <strong>Start</strong>. Palaa sitten tälle sivulle — kirjautuminen valmistuu automaattisesti.</p><a className="telegram-login" href={telegramLogin.botUrl}>Avaa Kentälle-botti</a><button type="button" disabled={busy} onClick={() => { sessionStorage.removeItem('kenttalle-telegram-login'); setTelegramLogin(undefined); }}>Peruuta</button></> : <><button className="telegram-login" type="button" disabled={busy} onClick={() => void startTelegramLogin()}>Jatka Telegramilla</button><p className="watch-help">Painike avaa @{botUsername}-botin. Paina Telegramissa Start ja palaa selaimeen. Älä anna vahvistuskoodia kenellekään.</p></>}</section> : <><div className="watch-actions"><button disabled={busy} onClick={() => void action(async () => { await client!.auth.signOut(); setLinked(false); })}>Kirjaudu ulos</button><button disabled={busy} onClick={() => void action(refresh)}>Päivitä</button></div>
    <section><h2>Telegram</h2><p>{linked ? 'Telegram on yhdistetty. Ilmoitukset voivat tulla perille.' : 'Telegram-yhteyttä ei voitu vahvistaa. Kirjaudu ulos ja hyväksy botin viestit kirjautuessasi uudelleen.'}</p></section>    {spec && <form onSubmit={e => { e.preventDefault(); void action(async () => { await api('','POST',validateWatch(spec)); await refresh(); setMessage('Hakuvahti on tallennettu. Voit jättää sivun kiinni — tarkistukset jatkuvat automaattisesti.'); }); }}><h2>2. Tallenna hakuvahti</h2>
    <fieldset><legend>Hallit</legend>{venues.map(v => <label className="watch-check" key={v.id}><input type="checkbox" checked={spec.venueIds.includes(v.id)} onChange={e => { update({ venueIds: e.target.checked ? [...spec.venueIds,v.id] : spec.venueIds.filter(id => id !== v.id), courtIds: [] }); setCourts([]); }} />{v.name}</label>)}</fieldset>
    <div className="watch-grid"><label>Ensimmäinen päivä<input type="date" required value={spec.firstDate} onChange={e => update({ firstDate:e.target.value,lastDate:e.target.value,expiresAt: e.target.value ? helsinkiInstant(e.target.value,'24:00') : '' })}/></label><label>Viimeinen päivä (enintään 7 päivää)<input type="date" required value={spec.lastDate} onChange={e => update({lastDate:e.target.value})}/></label>
    <label>Alkaen<input type="time" required value={spec.startTime} onChange={e => update({startTime:e.target.value})}/></label><label>Päättyen (myös 24:00)<input required pattern="([0-1][0-9]|2[0-3]):[0-5][0-9]|24:00" value={spec.endTime} onChange={e => update({endTime:e.target.value})}/></label>
    <label>Yhtäjaksoinen kesto samalla kentällä (min)<input type="number" min="30" max="240" required value={spec.durationMinutes} onChange={e => update({durationMinutes:Number(e.target.value)})}/></label><label>Enimmäishinta yhteensä (€), valinnainen<input type="number" min="0" max="1000" step="0.01" value={spec.maxTotalPrice ?? ''} onChange={e => update({maxTotalPrice:e.target.value === '' ? null : Number(e.target.value)})}/></label>
    <label>Vanhenee (Helsingin aika)<input type="datetime-local" required value={spec.expiresAt ? `${helsinkiDate(new Date(spec.expiresAt))}T${new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Helsinki',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(spec.expiresAt))}` : ''} onChange={e => { try { const [d,t] = e.target.value.split('T'); update({expiresAt:helsinkiInstant(d,t)}); } catch { setMessage('Aika ei ole yksiselitteinen Helsingissä. Valitse toinen aika.'); } }}/></label></div>
    <p>Hinta koskee tarjottua koko vuoroa. Hintaraja sulkee pois vuorot, joiden hintaa ei tunneta. Palveluntarjoaja vahvistaa lopullisen hinnan.</p>
    <fieldset><legend>Kentät (valinnainen, oletuksena kaikki)</legend><button type="button" disabled={busy} onClick={() => void action(async () => { const r = await fetch(`/api/availability?date=${spec.firstDate}&venueIds=${spec.venueIds.join(',')}`); const data = await r.json(); if (!r.ok) throw new Error('Kenttien lataus epäonnistui'); setCourts(Array.from(new Map<string,{id:string;name:string}>(data.slots.map((s: {venueId:string;courtId:string;venueName:string;courtName:string}) => [`${s.venueId}:${s.courtId}`,{id:`${s.venueId}:${s.courtId}`,name:`${s.venueName}: ${s.courtName}`}])).values())); setMessage('Lista sisältää vain tällä hetkellä saatavuushaussa näkyvät kentät. Tyhjä valinta seuraa kaikkia kenttiä.'); })}>Lataa haussa näkyvät kentät</button>{courts.map(c => <label className="watch-check" key={c.id}><input type="checkbox" checked={spec.courtIds.includes(c.id)} onChange={e => update({courtIds:e.target.checked ? [...spec.courtIds,c.id] : spec.courtIds.filter(id => id !== c.id)})}/>{c.name}</label>)}</fieldset>
    <label>Ensimmäinen onnistunut tarkistus<select value={String(spec.notifyExisting)} onChange={e => update({notifyExisting:e.target.value === 'true'})}><option value="false">Vain ensimmäisen tarkistuksen jälkeen havaitut uudet vuorot</option><option value="true">Ilmoita myös jo saatavilla olevista vuoroista</option></select></label><p>Ensimmäinen onnistunut tarkistus muodostaa lähtötilanteen erikseen jokaiselle hallille ja päivälle. Samasta vuorosta ilmoitetaan vain kerran.</p>
    <label className="watch-check"><input type="checkbox" checked={spec.notifications} onChange={e => update({notifications:e.target.checked})}/>Telegram-ilmoitukset käytössä</label><button disabled={busy}>Tallenna hakuvahti</button></form>}
    <section><h2>Hakuvahtisi</h2>{!list.length && <p>Sinulla ei ole vielä hakuvahteja.</p>}{list.map(w => { const status = coverageFor(w), scopes = expectedWatchScopes(w), details = scopes.map(scope => ({scope,item:status.find(item => item.scope === scope)})); return <article key={w.id}><h3>{w.spec.venueIds.map(id => venues.find(v => v.id === id)?.name).join(', ')}</h3><p>{w.spec.firstDate} – {w.spec.lastDate} · {w.spec.startTime}–{w.spec.endTime} · {w.spec.durationMinutes} min</p><p>{w.spec.courtIds.length ? w.spec.courtIds.join(', ') : 'Kaikki kentät'} · {w.spec.maxTotalPrice === null ? 'Ei hintarajaa' : `Enintään ${w.spec.maxTotalPrice} € yhteensä`}</p><p>{Date.parse(w.spec.expiresAt) <= now ? 'Vanhentunut' : w.paused ? 'Tauolla' : 'Aktiivinen'} · Vanhenee {new Date(w.spec.expiresAt).toLocaleString('fi-FI',{timeZone:'Europe/Helsinki'})} · {w.spec.notifications ? linked ? 'Telegram yhdistetty' : 'Telegram ei ole yhdistetty' : 'Ilmoitukset pois'} · {w.spec.notifyExisting ? 'Myös olemassa olevat' : 'Vain uudet'}</p>{!status.length && <p>Odottaa ensimmäistä onnistunutta tarkistusta.</p>}<details open={scopes.length <= 1}><summary>Kattavuus {status.filter(s => coverageState(s,now,staleAfterSeconds) === 'current').length}/{scopes.length} kohdetta ajan tasalla</summary>{details.map(({scope,item}) => <p key={scope}><strong>{scopeLabel(scope)}:</strong> {scopeState(item)}</p>)}</details><p>Samasta kentästä ja ajasta ilmoitetaan enintään kerran tämän hakuvahdin koko elinkaaren aikana, vaikka vuoro katoaisi ja ilmestyisi uudelleen.</p><div className="watch-actions"><button disabled={busy || Date.parse(w.spec.expiresAt) <= now} onClick={() => void action(async () => { await api('','PATCH',{id:w.id,paused:!w.paused}); await refresh(); })}>{w.paused ? 'Jatka' : 'Tauota'}</button><button disabled={busy} onClick={() => void action(async () => { await api('','DELETE',{id:w.id}); await refresh(); })}>Poista</button></div></article>})}</section>
    <section><h2>Viimeisimmät ilmoitukset</h2>{events.map(e => <p key={e.id}>{new Date(e.created_at).toLocaleString('fi-FI',{timeZone:'Europe/Helsinki'})}: {e.state}</p>)}<p>unknown = lähetyksen lopputulos epäselvä; ei automaattista uudelleenlähetystä. failed = lähetys epäonnistui.</p></section></>}
  </main>;
}


