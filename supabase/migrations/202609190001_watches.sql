-- No scheduler is activated by this migration.
create table public.watches (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade,
 spec jsonb not null, paused boolean not null default false, created_at timestamptz not null default now()
);
create index watches_owner on public.watches(owner_id);
create table public.watch_scopes (key text primary key, venue text not null, day date not null, due_at timestamptz not null default now());
create table public.watch_lease (id boolean primary key default true check(id), token uuid, until_at timestamptz not null default '-infinity');
insert into public.watch_lease(id) values(true);
create table public.watch_control (id boolean primary key default true check(id), paused boolean not null default true, pilot_scope_limit integer not null default 7 check(pilot_scope_limit between 1 and 49), updated_at timestamptz not null default now());
insert into public.watch_control(id) values(true);
create table public.watch_health (provider text primary key, failures integer not null default 0, retry_at timestamptz not null default now(), checked_at timestamptz not null default now(), status text not null);
create table public.watch_snapshots (scope text primary key references public.watch_scopes on delete cascade, result jsonb not null, checked_at timestamptz not null);
create table public.watch_baselines (watch_id uuid references public.watches on delete cascade, scope text references public.watch_scopes on delete cascade, primary key(watch_id,scope));
create table public.watch_scope_status (watch_id uuid references public.watches on delete cascade, scope text references public.watch_scopes on delete cascade, last_attempt_at timestamptz not null, last_success_at timestamptz, status text not null check(status in ('ok','error','partial','stale')), error_code text, primary key(watch_id,scope));
create table public.watch_seen (watch_id uuid references public.watches on delete cascade, slot_key text, primary key(watch_id,slot_key));
create table public.notification_events (
 id uuid primary key default gen_random_uuid(), watch_id uuid not null references public.watches on delete cascade,
 slot_key text not null, slot jsonb not null, state text not null default 'pending' check(state in ('pending','sending','sent','unknown','failed','cancelled')),
 attempts integer not null default 0, retry_at timestamptz not null default now(), created_at timestamptz not null default now(), unique(watch_id,slot_key)
);
create table public.delivery_attempts (id uuid primary key default gen_random_uuid(), event_id uuid not null references public.notification_events on delete cascade, started_at timestamptz not null default now(), outcome text not null default 'unknown', message_id text);
create table public.telegram_accounts (owner_id uuid primary key references auth.users on delete cascade, chat_id text not null unique);
create table public.telegram_links (owner_id uuid primary key references auth.users on delete cascade, digest text not null unique, expires_at timestamptz not null);

do $$ declare t text; begin
 foreach t in array array['watches','watch_scopes','watch_lease','watch_control','watch_health','watch_snapshots','watch_baselines','watch_scope_status','watch_seen','notification_events','delivery_attempts','telegram_accounts','telegram_links'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from anon, authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
grant select, delete on public.watches to authenticated;
create policy watch_owner_read on public.watches for select to authenticated using(owner_id=auth.uid());
create policy watch_owner_delete on public.watches for delete to authenticated using(owner_id=auth.uid());
grant select on public.notification_events to authenticated;
create policy event_owner on public.notification_events for select to authenticated using(exists(select 1 from public.watches w where w.id=watch_id and w.owner_id=auth.uid()));

create function public.create_watch(p_spec jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare w uuid; v text; d date; first_day date; last_day date; scope_limit integer; requested_scopes integer; begin
 if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Authentication required'; end if;
 if p_spec is null or jsonb_typeof(p_spec) <> 'object' or octet_length(p_spec::text)>16000 then raise exception 'Invalid watch'; end if;
 perform pg_advisory_xact_lock(19092026);
 if (select count(*) from watches where owner_id=auth.uid()) >= 10 or (select count(*) from watches) >= 200 then raise exception 'Watch capacity reached'; end if;
 -- Validate at the database boundary as authenticated callers can invoke this RPC directly.
 first_day := (p_spec->>'firstDate')::date; last_day := (p_spec->>'lastDate')::date;
 if first_day is null or last_day is null or first_day < (now() at time zone 'Europe/Helsinki')::date or last_day < first_day or last_day > first_day+6 or last_day > (now() at time zone 'Europe/Helsinki')::date+30
 or jsonb_typeof(p_spec->'venueIds') is distinct from 'array' or jsonb_array_length(p_spec->'venueIds') not between 1 and 7
 or jsonb_typeof(p_spec->'courtIds') is distinct from 'array' or jsonb_array_length(p_spec->'courtIds') > 100
 or coalesce(p_spec->>'startTime','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
 or coalesce(p_spec->>'endTime','') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
 or (p_spec->>'startTime')::time >= (p_spec->>'endTime')::time
 or coalesce((p_spec->>'durationMinutes')::numeric,0) not between 30 and 240
 or (p_spec->>'durationMinutes')::numeric <> trunc((p_spec->>'durationMinutes')::numeric)
 or not(p_spec ? 'maxTotalPrice') or (p_spec->>'maxTotalPrice')::numeric < 0 or (p_spec->>'maxTotalPrice')::numeric > 1000
 or jsonb_typeof(p_spec->'notifyExisting') is distinct from 'boolean' or jsonb_typeof(p_spec->'notifications') is distinct from 'boolean'
 or coalesce((p_spec->>'expiresAt')::timestamptz,'-infinity') <= now()
 or (p_spec->>'expiresAt')::timestamptz > ((last_day+1)::timestamp at time zone 'Europe/Helsinki') then raise exception 'Invalid watch'; end if;
 for v in select jsonb_array_elements_text(p_spec->'venueIds') loop
 if v not in ('tennispuisto','rosegarden','martinmaki','cherry','smash','olari','esport') then raise exception 'Invalid venue'; end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_spec->'courtIds') c where jsonb_typeof(c)<>'string' or length(c#>>'{}')>150) then raise exception 'Invalid courts'; end if;
 select pilot_scope_limit into scope_limit from watch_control where id for share;
 select count(*) into requested_scopes from (
   select distinct value venue, day::date from watches existing
   cross join lateral jsonb_array_elements_text(existing.spec->'venueIds')
   cross join lateral generate_series((existing.spec->>'firstDate')::date,(existing.spec->>'lastDate')::date,'1 day') day
   where not existing.paused and (existing.spec->>'expiresAt')::timestamptz>now()
   union
   select value, day::date from jsonb_array_elements_text(p_spec->'venueIds')
   cross join lateral generate_series(first_day,last_day,'1 day') day
 ) scopes;
 if requested_scopes>scope_limit then raise exception 'Pilot scope limit reached'; end if;
 insert into watches(owner_id,spec) values(auth.uid(),p_spec) returning id into w;
 for v in select jsonb_array_elements_text(p_spec->'venueIds') loop
 for d in select generate_series(first_day,last_day,'1 day')::date loop
 insert into watch_scopes(key,venue,day) values(v||':'||d,v,d) on conflict do nothing;
 end loop; end loop;
 return w;
end $$;
revoke all on function public.create_watch(jsonb) from public, anon;
grant execute on function public.create_watch(jsonb) to authenticated;

create function public.set_watch_paused(p_watch uuid,p_paused boolean) returns boolean language plpgsql security definer set search_path=public as $$
declare scope_limit integer; requested_scopes integer; begin
 if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Authentication required'; end if;
 perform pg_advisory_xact_lock(19092026);
 perform 1 from watches where id=p_watch and owner_id=auth.uid() for update; if not found then return false; end if;
 if not p_paused then
   select pilot_scope_limit into scope_limit from watch_control where id for share;
   select count(*) into requested_scopes from (
     select distinct value venue, day::date from watches existing
     cross join lateral jsonb_array_elements_text(existing.spec->'venueIds')
     cross join lateral generate_series((existing.spec->>'firstDate')::date,(existing.spec->>'lastDate')::date,'1 day') day
     where (not existing.paused or existing.id=p_watch) and (existing.spec->>'expiresAt')::timestamptz>now()
   ) scopes;
   if requested_scopes>scope_limit then raise exception 'Pilot scope limit reached'; end if;
 end if;
 update watches set paused=p_paused where id=p_watch; return true;
end $$;
revoke all on function public.set_watch_paused(uuid,boolean) from public, anon;
grant execute on function public.set_watch_paused(uuid,boolean) to authenticated;

create function public.claim_watch_work() returns jsonb language plpgsql security definer set search_path=public as $$
declare t uuid := gen_random_uuid(); s watch_scopes; is_paused boolean; begin
 select paused into is_paused from watch_control where id;
 if is_paused then return jsonb_build_object('status','paused'); end if;
 update watch_lease set token=t,until_at=now()+interval '180 seconds' where id and until_at<now();
 if not found then return null; end if;
 -- A crashed sender is ambiguous. Never automatically resend it.
 update notification_events set state='unknown' where state='sending';
 update notification_events set state='failed' where state='pending' and attempts>=5;
 update notification_events e set state='cancelled' from watches w where e.watch_id=w.id and e.state='pending' and ((w.spec->>'expiresAt')::timestamptz<=now() or (e.slot->>'start')::timestamptz<=now());
 select q.* into s from watch_scopes q where q.due_at<=now() and q.day >= (now() at time zone 'Europe/Helsinki')::date and exists(
 select 1 from watches w where not w.paused and (w.spec->>'expiresAt')::timestamptz>now() and w.spec->'venueIds' ? q.venue and q.day between (w.spec->>'firstDate')::date and (w.spec->>'lastDate')::date)
 order by q.due_at,q.key limit 1;
 if s.key is not null then update watch_scopes set due_at=now()+interval '60 seconds' where key=s.key; end if;
 return jsonb_build_object('token',t,'scope',to_jsonb(s));
end $$;

create function public.record_watch_matches(p_token uuid,p_scope text,p_watch uuid,p_slots jsonb) returns void language plpgsql security definer set search_path=public as $$
declare w watches; baseline boolean; item jsonb; begin
 perform 1 from watch_lease where token=p_token and until_at>now() for update; if not found then raise exception 'Lease lost'; end if;
 select * into w from watches where id=p_watch for update;
 if not found or w.paused or (w.spec->>'expiresAt')::timestamptz<=now() then return; end if;
 baseline := exists(select 1 from watch_baselines where watch_id=p_watch and scope=p_scope);
 for item in select jsonb_array_elements(p_slots) loop
 insert into watch_seen values(p_watch,item->>'key') on conflict do nothing;
 if found and (baseline or (w.spec->>'notifyExisting')::boolean) and (w.spec->>'notifications')::boolean then
 insert into notification_events(watch_id,slot_key,slot) values(p_watch,item->>'key',item->'slot') on conflict do nothing;
 end if;
 -- Refresh pending event evidence only when still matching a fresh successful snapshot.
 update notification_events set slot=item->'slot' where watch_id=p_watch and slot_key=item->>'key' and state='pending';
 end loop;
 insert into watch_baselines values(p_watch,p_scope) on conflict do nothing;
end $$;

create function public.claim_delivery(p_token uuid,p_event uuid,p_fresh_after timestamptz) returns jsonb language plpgsql security definer set search_path=public as $$
declare e notification_events; w watches; chat text; attempt uuid; begin
 perform 1 from watch_lease where token=p_token and until_at>now()+interval '15 seconds' for update; if not found then return null; end if;
 select * into e from notification_events where id=p_event and state='pending' and retry_at<=now() and attempts<5 for update;
 if not found then return null; end if;
 select * into w from watches where id=e.watch_id for update;
 if not found or w.paused or not(w.spec->>'notifications')::boolean or (w.spec->>'expiresAt')::timestamptz<=now() or (e.slot->>'start')::timestamptz<=now() then
 update notification_events set state='cancelled' where id=p_event; return null; end if;
 if (e.slot->>'fetchedAt')::timestamptz < p_fresh_after then update notification_events set state='cancelled' where id=p_event; return null; end if;
 select chat_id into chat from telegram_accounts where owner_id=w.owner_id;
 if chat is null then return null; end if;
 update notification_events set state='sending',attempts=attempts+1 where id=p_event;
 insert into delivery_attempts(event_id) values(p_event) returning id into attempt;
 return jsonb_build_object('slot',e.slot,'chat',chat,'attempt',attempt);
end $$;

create function public.record_watch_batch(p_token uuid,p_scope text,p_matches jsonb,p_status text,p_error text,p_observed_at timestamptz) returns void language plpgsql security definer set search_path=public as $$
declare item jsonb; begin
 perform 1 from watch_lease where token=p_token and until_at>now() for update; if not found then raise exception 'Lease lost'; end if;
 if p_status not in ('ok','error','partial','stale') then raise exception 'Invalid status'; end if;
 for item in select jsonb_array_elements(p_matches) loop
 insert into watch_scope_status(watch_id,scope,last_attempt_at,last_success_at,status,error_code)
 values((item->>'watch')::uuid,p_scope,now(),case when p_status='ok' then p_observed_at else null end,p_status,p_error)
 on conflict(watch_id,scope) do update set last_attempt_at=excluded.last_attempt_at,
 last_success_at=coalesce(excluded.last_success_at,watch_scope_status.last_success_at),status=excluded.status,error_code=excluded.error_code;
 if p_status='ok' then perform record_watch_matches(p_token,p_scope,(item->>'watch')::uuid,item->'slots'); end if;
 end loop;
end $$;

create function public.set_watch_worker_paused(p_paused boolean) returns void language sql security definer set search_path=public as $$
 update watch_control set paused=p_paused,updated_at=now() where id;
$$;

create function public.consume_telegram_link(p_digest text,p_chat text) returns boolean language plpgsql security definer set search_path=public as $$
declare u uuid; begin
 delete from telegram_links where digest=p_digest and expires_at>now() returning owner_id into u;
 if u is null then return false; end if;
 insert into telegram_accounts(owner_id,chat_id) values(u,p_chat) on conflict(owner_id) do update set chat_id=excluded.chat_id;
 return true;
end $$;
do $$ declare f text; begin
 foreach f in array array['claim_watch_work()','record_watch_matches(uuid,text,uuid,jsonb)','record_watch_batch(uuid,text,jsonb,text,text,timestamptz)','claim_delivery(uuid,uuid,timestamptz)','consume_telegram_link(text,text)','set_watch_worker_paused(boolean)'] loop
 execute 'revoke all on function public.'||f||' from public, anon, authenticated';
 execute 'grant execute on function public.'||f||' to service_role';
 end loop;
end $$;
