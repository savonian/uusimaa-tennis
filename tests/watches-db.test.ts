import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { helsinkiDate, helsinkiInstant, addDays } from '../lib/time';

test('real embedded Postgres: migration, RLS, claims, baselines, outbox dedup, Telegram token consumption',async()=>{
 const pg=new PGlite();
 try {
 await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
 grant usage on schema public,auth to anon,authenticated,service_role;
 insert into auth.users values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');`);
 await pg.exec(readFileSync(new URL('../supabase/migrations/202609190001_watches.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('../supabase/migrations/202609190002_pilot_failsafe.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('../supabase/migrations/202609210002_telegram_bot_login.sql',import.meta.url),'utf8'));
 await pg.exec(readFileSync(new URL('../supabase/migrations/20260922150916_add_laajasalo_targa_watches.sql',import.meta.url),'utf8'));
 const date=addDays(helsinkiDate(),1);
 const spec={venueIds:['tennispuisto'],courtIds:[],firstDate:date,lastDate:date,startTime:'17:00',endTime:'21:00',durationMinutes:60,maxTotalPrice:null,expiresAt:helsinkiInstant(date,'24:00'),notifyExisting:false,notifications:true};
 const user=async(id:string)=>{await pg.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${id}';`);};
 const owner='00000000-0000-0000-0000-000000000001';
 await user(owner);
 const w=(await pg.query<{id:string}>('select create_watch($1::jsonb) id',[JSON.stringify(spec)])).rows[0].id;
 const allVenues=['tennispuisto','rosegarden','martinmaki','cherry','smash','olari','esport'];
 const pilot=(await pg.query<{id:string}>('select create_watch($1::jsonb) id',[JSON.stringify({...spec,venueIds:allVenues})])).rows[0].id;
 await assert.rejects(pg.query('select create_watch($1::jsonb)',[JSON.stringify({...spec,venueIds:allVenues,lastDate:addDays(date,1),expiresAt:helsinkiInstant(addDays(date,1),'24:00')})]));
 await pg.query('delete from watches where id=$1',[pilot]);
 assert.equal((await pg.query('select * from watches')).rows.length,1);
 await user('00000000-0000-0000-0000-000000000002');
 assert.equal((await pg.query('select * from watches')).rows.length,0);
 await assert.rejects(pg.query('update watches set paused=true where id=$1 returning id',[w]));
 assert.equal((await pg.query('delete from watches where id=$1 returning id',[w])).rows.length,0);
 await assert.rejects(pg.query('select claim_watch_work()'));
 await assert.rejects(pg.query('select set_watch_worker_paused(false)'));
 assert.equal((await pg.query<{ok:boolean}>('select set_watch_paused($1,false) ok',['00000000-0000-0000-0000-000000000001'])).rows[0].ok,false);
 await assert.rejects(pg.query('select * from telegram_links'));
 await assert.rejects(pg.query('select * from telegram_bot_logins'));
 assert.equal((await pg.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.create_watch(jsonb)','execute') allowed")).rows[0].allowed,true);
 for(const signature of ['public.claim_watch_work()','public.record_watch_matches(uuid,text,uuid,jsonb)','public.record_watch_batch(uuid,text,jsonb,text,text,timestamptz)','public.claim_delivery(uuid,uuid,timestamptz)','public.consume_telegram_link(text,text)','public.complete_telegram_bot_login(text,text)','public.set_watch_worker_paused(boolean)','public.set_watch_worker_stop_at(timestamp with time zone)'])
  assert.equal((await pg.query<{allowed:boolean}>("select has_function_privilege('authenticated',$1,'execute') allowed",[signature])).rows[0].allowed,false);
 await user(owner);
 await assert.rejects(pg.query("update watches set owner_id='00000000-0000-0000-0000-000000000002'"));
 await assert.rejects(pg.query('select create_watch($1::jsonb)',[JSON.stringify({...spec,venueIds:['evil']})]));
 await pg.exec('reset role; set role service_role;');
 assert.equal((await pg.query<{work:{status:string}}>('select claim_watch_work() work')).rows[0].work.status,'paused');
 await pg.query("update watch_control set paused=false,stop_at=now()-interval '1 second'");
 assert.equal((await pg.query<{work:{status:string}}>('select claim_watch_work() work')).rows[0].work.status,'paused');
 assert.equal((await pg.query<{paused:boolean}>('select paused from watch_control')).rows[0].paused,true);
 await pg.query('select set_watch_worker_stop_at(null)');
 await pg.query('select set_watch_worker_paused(false)');
 const a=(await pg.query<{work:{token:string;scope:{key:string}}}>('select claim_watch_work() work')).rows[0].work;
 assert.ok(a.token); assert.equal((await pg.query<{work:unknown}>('select claim_watch_work() work')).rows[0].work,null);
 const slot={provider:'cintoia',venueId:'tennispuisto',venueName:'Tennispuisto',courtId:'one',courtName:'One',start:helsinkiInstant(date,'18:00'),end:helsinkiInstant(date,'19:00'),durationMinutes:60,bookingUrl:'https://tennispuisto.cintoia.com/',fetchedAt:new Date().toISOString()};
 const record=async(key:string)=>pg.query('select record_watch_matches($1,$2,$3,$4::jsonb)',[a.token,a.scope.key,w,JSON.stringify([{key,slot}])]);
 await pg.query('select record_watch_batch($1,$2,$3::jsonb,$4,$5,$6)',[a.token,a.scope.key,JSON.stringify([{watch:w,slots:[]}]),'error','network_error',null]);
 assert.equal((await pg.query<{status:string}>('select status from watch_scope_status where watch_id=$1',[w])).rows[0].status,'error');
 assert.equal((await pg.query('select * from watch_baselines where watch_id=$1',[w])).rows.length,0);
 await pg.query('select record_watch_batch($1,$2,$3::jsonb,$4,$5,$6)',[a.token,a.scope.key,JSON.stringify([{watch:w,slots:[{key:'initial',slot}]}]),'ok',null,slot.fetchedAt]);
 assert.equal((await pg.query<{status:string}>('select status from watch_scope_status where watch_id=$1',[w])).rows[0].status,'ok');
 assert.equal((await pg.query('select * from notification_events')).rows.length,0);
 await record('opening'); await record('opening'); assert.equal((await pg.query('select * from notification_events')).rows.length,1);
 const event=(await pg.query<{id:string}>('select id from notification_events')).rows[0].id;
 await pg.query('insert into telegram_links values($1,$2,now()+interval \'10 minutes\')',[owner,'digest']);
 assert.equal((await pg.query<{ok:boolean}>("select consume_telegram_link('digest','123') ok")).rows[0].ok,true);
 assert.equal((await pg.query<{ok:boolean}>("select consume_telegram_link('digest','123') ok")).rows[0].ok,false);
 await pg.query('insert into telegram_links values($1,$2,now()-interval \'1 minute\')',[owner,'expired']);
 assert.equal((await pg.query<{ok:boolean}>("select consume_telegram_link('expired','123') ok")).rows[0].ok,false);
 await pg.query("insert into telegram_bot_logins(digest,expires_at) values(repeat('a',64),now()+interval '10 minutes')");
 assert.equal((await pg.query<{ok:boolean}>("select complete_telegram_bot_login(repeat('a',64),'123') ok")).rows[0].ok,true);
 assert.equal((await pg.query<{ok:boolean}>("select complete_telegram_bot_login(repeat('a',64),'456') ok")).rows[0].ok,false);
 assert.equal((await pg.query<{chat_id:string}>("select chat_id from telegram_bot_logins where digest=repeat('a',64)")).rows[0].chat_id,'123');
 await pg.query("insert into telegram_bot_logins(digest,expires_at) values(repeat('b',64),now()-interval '1 minute')");
 assert.equal((await pg.query<{ok:boolean}>("select complete_telegram_bot_login(repeat('b',64),'123') ok")).rows[0].ok,false);
 const delivery=(await pg.query<{d:unknown}>('select claim_delivery($1,$2,now()-interval \'3 minutes\') d',[a.token,event])).rows[0].d;
 assert.ok(delivery); assert.equal((await pg.query<{d:unknown}>('select claim_delivery($1,$2,now()-interval \'3 minutes\') d',[a.token,event])).rows[0].d,null);
 assert.equal((await pg.query('select * from delivery_attempts')).rows.length,1);
 await pg.exec("update watch_lease set until_at=now()-interval '1 second';");
 await pg.query('select claim_watch_work()');
 assert.equal((await pg.query<{state:string}>('select state from notification_events')).rows[0].state,'unknown');
 await assert.rejects(record('fenced'));
 await user(owner); assert.equal((await pg.query<{ok:boolean}>('select set_watch_paused($1,true) ok',[w])).rows[0].ok,true); assert.equal((await pg.query<{paused:boolean}>('select paused from watches')).rows[0].paused,true);
 const existing=(await pg.query<{id:string}>('select create_watch($1::jsonb) id',[JSON.stringify({...spec,notifyExisting:true})])).rows[0].id;
 await pg.exec('reset role; set role service_role;');
 const token=(await pg.query<{token:string}>('select token from watch_lease')).rows[0].token;
 await pg.query('select record_watch_matches($1,$2,$3,$4::jsonb)',[token,a.scope.key,existing,JSON.stringify([{key:'already-free',slot}])]);
 const evt=(await pg.query<{id:string}>('select id from notification_events where watch_id=$1',[existing])).rows[0].id;
 await pg.query("update notification_events set slot=jsonb_set(slot,'{fetchedAt}',to_jsonb((now()-interval '4 minutes')::text)) where id=$1",[evt]);
 assert.equal((await pg.query<{d:unknown}>('select claim_delivery($1,$2,now()-interval \'3 minutes\') d',[token,evt])).rows[0].d,null);
 await pg.query("update notification_events set slot=jsonb_set(slot,'{fetchedAt}',to_jsonb(now()::text)) where id=$1",[evt]);
 await pg.query('update watches set paused=true where id=$1',[existing]);
 assert.equal((await pg.query<{d:unknown}>('select claim_delivery($1,$2,now()-interval \'3 minutes\') d',[token,evt])).rows[0].d,null);
 assert.equal((await pg.query<{state:string}>('select state from notification_events where id=$1',[evt])).rows[0].state,'cancelled');
 await pg.query("update watches set paused=false,spec=jsonb_set(spec,'{expiresAt}',to_jsonb((now()-interval '1 second')::text)) where id=$1",[existing]);
 await pg.query('select record_watch_matches($1,$2,$3,$4::jsonb)',[token,a.scope.key,existing,JSON.stringify([{key:'after-expiry',slot}])]);
 assert.equal((await pg.query('select * from notification_events where watch_id=$1',[existing])).rows.length,1);
 await pg.query('delete from watches where id=$1',[existing]);
 await user(owner);
 await pg.query('delete from watches where id=$1',[w]);
 await pg.exec('reset role; set role service_role;'); assert.equal((await pg.query('select * from notification_events')).rows.length,0);
 } finally { await pg.close(); }
});

test('database queue claims exactly one scope and rotates 1, 7 and 49 distinct scopes',async()=>{
 const pg=new PGlite();
 try {
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$; grant usage on schema public,auth to anon,authenticated,service_role; insert into auth.users values('00000000-0000-0000-0000-000000000009');`);
  await pg.exec(readFileSync(new URL('../supabase/migrations/202609190001_watches.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../supabase/migrations/202609190002_pilot_failsafe.sql',import.meta.url),'utf8'));
  await pg.exec('set role service_role;'); await pg.query('select set_watch_worker_paused(false)');
  for(const count of [1,7,49]) {
   await pg.exec('delete from watches; delete from watch_scopes;');
   const first=helsinkiDate(), last=addDays(first,count-1), owner='00000000-0000-0000-0000-000000000009';
   const id=(await pg.query<{id:string}>("insert into watches(owner_id,spec) values($1,$2::jsonb) returning id",[owner,JSON.stringify({venueIds:['tennispuisto'],courtIds:[],firstDate:first,lastDate:last,startTime:'17:00',endTime:'21:00',durationMinutes:60,maxTotalPrice:null,expiresAt:helsinkiInstant(last,'24:00'),notifyExisting:false,notifications:false})])).rows[0].id;
   assert.ok(id);
   for(let i=0;i<count;i++){const day=addDays(first,i); await pg.query('insert into watch_scopes(key,venue,day,due_at) values($1,$2,$3,now()-interval \'1 hour\')',[`tennispuisto:${day}`,'tennispuisto',day]);}
   const claimed:string[]=[];
   for(let i=0;i<count;i++) { const work=(await pg.query<{work:{token:string;scope:{key:string}}}>('select claim_watch_work() work')).rows[0].work; claimed.push(work.scope.key); await pg.query("update watch_lease set until_at=now()-interval '1 second' where token=$1",[work.token]); }
   assert.equal(new Set(claimed).size,count);
  }
 } finally { await pg.close(); }
});

test('new venue migration permits Laajasalo/Targa watches and preserves capacity, ownership and worker controls',async()=>{
 const pg=new PGlite();
 try {
  await pg.exec(`create role anon; create role authenticated; create role service_role bypassrls;
   create schema auth; create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
   grant usage on schema public,auth to anon,authenticated,service_role;
   insert into auth.users values('00000000-0000-0000-0000-000000000001');`);
  for(const file of ['202609190001_watches.sql','202609190002_pilot_failsafe.sql']) await pg.exec(readFileSync(new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8'));
  const before=(await pg.query('select * from watch_control')).rows;
  const migration=readFileSync(new URL('../supabase/migrations/20260922150916_add_laajasalo_targa_watches.sql',import.meta.url),'utf8');
  await pg.exec(migration);
  await pg.exec(migration); // Replacing the function is safe to repeat.
  assert.deepEqual((await pg.query('select * from watch_control')).rows,before);
  for(const role of ['anon','authenticated']) assert.equal((await pg.query<{allowed:boolean}>("select has_function_privilege($1,'public.create_watch(jsonb)','execute') allowed",[role])).rows[0].allowed,role==='authenticated');
  await pg.exec("set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-000000000001';");
  const date=addDays(helsinkiDate(),1);
  const spec={venueIds:['laajasalo','targa'],courtIds:[],firstDate:date,lastDate:date,startTime:'17:00',endTime:'21:00',durationMinutes:60,maxTotalPrice:null,expiresAt:helsinkiInstant(date,'24:00'),notifyExisting:false,notifications:false};
  const id=(await pg.query<{id:string}>('select create_watch($1::jsonb) id',[JSON.stringify(spec)])).rows[0].id;
  assert.ok(id);
  await assert.rejects(pg.query('select create_watch($1::jsonb)',[JSON.stringify({...spec,venueIds:['unknown']})]),/Invalid venue/);
  const all=['tennispuisto','rosegarden','martinmaki','cherry','smash','olari','esport','laajasalo','targa'];
  await assert.rejects(pg.query('select create_watch($1::jsonb)',[JSON.stringify({...spec,venueIds:all})]),/Pilot scope limit reached/);
  await pg.exec('reset role;');
  assert.deepEqual((await pg.query<{venue:string}>('select venue from watch_scopes order by venue')).rows.map(r=>r.venue),['laajasalo','targa']);
  assert.deepEqual((await pg.query('select * from watch_control')).rows,before);
  // An operator-configured capacity can support all nine; migration does not raise it.
  await pg.exec("update watch_control set pilot_scope_limit=9; set role authenticated;");
  assert.ok((await pg.query('select create_watch($1::jsonb)',[JSON.stringify({...spec,venueIds:all})])).rows.length);
  await pg.exec('reset role; set role service_role;');
  assert.equal((await pg.query<{work:{status:string}}>('select claim_watch_work() work')).rows[0].work.status,'paused');
 } finally {await pg.close();}
});
