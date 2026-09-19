import { test } from 'node:test';
import assert from 'node:assert/strict';
import { coverageState, expectedWatchScopes, matches, validateWatch, type Watch, type WatchScopeStatus, slotKey } from '../lib/watches/model';
import { TelegramAdapter, notificationText } from '../lib/watches/notifications';
import { authorizeDryRun, DisabledBookingAdapter, type BookingIntent, type Quote } from '../lib/watches/booking-adapter';
import { providerBackoffSeconds, simulateCapacity, singleBurstExpires } from '../lib/watches/capacity';
import type { CourtSlot, VenueResult } from '../lib/domain';
const now = Date.parse('2026-09-19T10:00:00Z');
const slot: CourtSlot = { id:'one',provider:'cintoia',venueId:'tennispuisto',venueName:'Tennispuisto',courtId:'court1',courtName:'Court 1',start:'2026-09-19T15:00:00Z',end:'2026-09-19T16:00:00Z',durationMinutes:60,price:36,bookingUrl:'https://tennispuisto.cintoia.com/?_rcat=tennis',fetchedAt:new Date(now).toISOString() };
const watch: Watch = {id:'watch1',owner_id:'user1',paused:false,spec:{venueIds:['tennispuisto'],courtIds:[],firstDate:'2026-09-19',lastDate:'2026-09-19',startTime:'17:00',endTime:'21:00',durationMinutes:60,maxTotalPrice:null,expiresAt:'2026-09-19T20:00:00Z',notifyExisting:false,notifications:true}};
const result: VenueResult = {venueId:'tennispuisto',provider:'cintoia',status:'ok',slots:[slot],fetchedAt:slot.fetchedAt};
test('watch validation bounds dates, expiry, courts, price and Helsinki DST',()=>{
 assert.deepEqual(validateWatch(watch.spec,new Date(now)),{...watch.spec,expiresAt:new Date(watch.spec.expiresAt).toISOString()});
 for(const patch of [{lastDate:'2026-10-01'},{firstDate:'2026-09-18'},{expiresAt:'2026-09-20T10:00:00Z'},{durationMinutes:0},{maxTotalPrice:-1},{venueIds:['other']},{endTime:'16:00'}]) assert.throws(()=>validateWatch({...watch.spec,...patch},new Date(now)));
 for(const date of ['2026-03-29','2026-10-25']) assert.throws(()=>validateWatch({...watch.spec,firstDate:date,lastDate:date,startTime:'03:30'},new Date(`${date}T00:00:00Z`)));
});
test('continuous duration is one explicitly offered same-court interval; total price never hourly',()=>{
 assert.equal(matches(watch,result,'2026-09-19',now).length,1);
 assert.equal(matches({...watch,spec:{...watch.spec,durationMinutes:120}}, {...result,slots:[slot,{...slot,courtId:'court2',start:slot.end,end:'2026-09-19T17:00:00Z'}]},'2026-09-19',now).length,0);
 assert.equal(matches({...watch,spec:{...watch.spec,maxTotalPrice:35}},result,'2026-09-19',now).length,0);
 assert.equal(matches({...watch,spec:{...watch.spec,maxTotalPrice:36}},result,'2026-09-19',now).length,1);
 assert.equal(matches({...watch,spec:{...watch.spec,maxTotalPrice:99}}, {...result,slots:[{...slot,price:undefined}]},'2026-09-19',now).length,0);
 assert.equal(matches({...watch,spec:{...watch.spec,courtIds:['tennispuisto:other']}},result,'2026-09-19',now).length,0);
 assert.equal(slotKey(slot),slotKey({...slot,id:'changed',price:20}));
});
test('expiry, partial data, provider failure, stale snapshot and unsafe link fail closed',()=>{
 for(const r of [{...result,status:'error' as const},{...result,status:'partial' as const},{...result,cache:'stale' as const},{...result,fetchedAt:new Date(now-31000).toISOString()},{...result,slots:[{...slot,bookingUrl:'https://evil.test'}]}]) assert.deepEqual(matches(watch,r,'2026-09-19',now),[]);
 assert.deepEqual(matches({...watch,paused:true},result,'2026-09-19',now),[]);
 assert.deepEqual(matches({...watch,spec:{...watch.spec,expiresAt:new Date(now).toISOString()}},result,'2026-09-19',now),[]);
});
test('continuous duration across spring and autumn DST uses elapsed time, not wall-clock subtraction',()=>{
 for(const [date,start,end,duration] of [['2026-03-29','2026-03-29T00:30:00Z','2026-03-29T01:30:00Z',60],['2026-10-25','2026-10-24T23:30:00Z','2026-10-25T02:30:00Z',180]] as const){
 const checked=Date.parse(`${date}T00:00:00Z`)-3600000;
 const s={...slot,start,end,durationMinutes:duration,fetchedAt:new Date(checked).toISOString()};
 const w={...watch,spec:{...watch.spec,firstDate:date,lastDate:date,startTime:'02:30',endTime:'04:30',durationMinutes:duration,expiresAt:`${date}T20:00:00Z`}};
 assert.equal(matches(w,{...result,slots:[s],fetchedAt:s.fetchedAt},date,checked).length,1);
 assert.equal(matches({...w,spec:{...w.spec,durationMinutes:120}},{...result,slots:[s],fetchedAt:s.fetchedAt},date,checked).length,0);
 }
});
test('notification has observed total, local times, check time, verified link and reservation disclaimer',()=>{
 const text=notificationText(slot); for(const term of ['Court 1','18:00','19:00','60 min','36.00 EUR total','Checked:','not reserved','https://tennispuisto.cintoia.com']) assert.ok(text.includes(term));
 assert.ok(notificationText({...slot,price:undefined}).includes('price unavailable'));
});
test('Telegram retries explicit throttling only; timeouts and ambiguous responses are held',async()=>{
 for(const [response,outcome] of [[Response.json({ok:true,result:{message_id:12}}),'sent'],[Response.json({ok:false,error_code:429,parameters:{retry_after:90}},{status:429}),'retry'],[Response.json({ok:false},{status:403}),'failed'],[Response.json({},{status:500}),'unknown']] as const) {
 const adapter=new TelegramAdapter('mock',async()=>response); assert.equal((await adapter.send('mock-chat',slot)).outcome,outcome);
 }
 assert.equal((await new TelegramAdapter('mock',async()=>{throw new Error('timeout');}).send('mock-chat',slot)).outcome,'unknown');
});
test('dry-run authorization guards price, kill switch, one success, user conflicts and uncertain outcomes',async()=>{
 const i:BookingIntent={authorization:{ownerId:'u',watchId:'w',consentId:'consent',expiresAt:new Date(now+60000).toISOString(),maximumTotalCents:4000,currency:'EUR'},venueId:'tennispuisto',courtId:'1',start:slot.start,end:slot.end,idempotencyKey:'stable'};
 const q:Quote={totalCents:3600,currency:'EUR',mandatoryFeesIncluded:true,expiresAt:new Date(now+30000).toISOString(),personalized:true,requiresPaymentOrApproval:false};
 const c={enabled:true,ownerId:'u',watchAlreadySucceeded:false,conflictingBooking:false,unresolvedAttempt:false};
 authorizeDryRun(i,q,c,now);
 for(const patch of [{enabled:false},{ownerId:'other'},{watchAlreadySucceeded:true},{conflictingBooking:true},{unresolvedAttempt:true}]) assert.throws(()=>authorizeDryRun(i,q,{...c,...patch},now));
 for(const patch of [{totalCents:4001},{mandatoryFeesIncluded:false},{personalized:false},{requiresPaymentOrApproval:true}]) assert.throws(()=>authorizeDryRun(i,{...q,...patch},c,now));
 const adapter=new DisabledBookingAdapter(); await assert.rejects(adapter.quote()); assert.equal((await adapter.reserve()).state,'rejected'); assert.equal((await adapter.reconcile()).state,'uncertain');
});
test('capacity simulation is deterministic for 1, 7 and 49 distinct scopes',()=>{
 assert.deepEqual([1,7,49].map(n=>simulateCapacity(n)).map(s=>({scopes:s.scopes,sweep:s.fullSweepSeconds,oldest:s.oldestSuccessfulObservationAgeSeconds})),[
  {scopes:1,sweep:60,oldest:0},{scopes:7,sweep:420,oldest:360},{scopes:49,sweep:2940,oldest:2880},
 ]);
 assert.equal(simulateCapacity(7).maximumSingleBurstDeliveredBeforeExpiry,80);
 assert.equal(singleBurstExpires(80),false); assert.equal(singleBurstExpires(81),true);
 assert.deepEqual([1,2,3,7,8].map(providerBackoffSeconds),[60,120,240,3600,3600]);
});
test('coverage states distinguish waiting, successful, stale and provider errors',()=>{
 const base:WatchScopeStatus={watch_id:'w',scope:'tennispuisto:2026-09-19',last_attempt_at:new Date(now).toISOString(),last_success_at:new Date(now).toISOString(),status:'ok',error_code:null};
 assert.equal(coverageState(undefined,now,900),'waiting');
 assert.equal(coverageState(base,now,900),'current');
 assert.equal(coverageState({...base,last_success_at:new Date(now-901000).toISOString()},now,900),'stale');
 assert.equal(coverageState({...base,status:'error',error_code:'network_error'},now,900),'error');
 assert.deepEqual(expectedWatchScopes({...watch,spec:{...watch.spec,venueIds:['tennispuisto','smash'],lastDate:'2026-09-20'}}),['tennispuisto:2026-09-19','smash:2026-09-19','tennispuisto:2026-09-20','smash:2026-09-20']);
});

