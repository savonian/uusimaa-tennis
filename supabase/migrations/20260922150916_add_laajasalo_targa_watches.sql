-- Extend the venue allowlist only. Preserve authentication, locking, grants,
-- the existing pilot scope cap, worker pause, failsafe deadline, and scheduling.
create or replace function public.create_watch(p_spec jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare w uuid; v text; d date; first_day date; last_day date; scope_limit integer; requested_scopes integer; begin
 if auth.uid() is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'Authentication required'; end if;
 if p_spec is null or jsonb_typeof(p_spec) <> 'object' or octet_length(p_spec::text)>16000 then raise exception 'Invalid watch'; end if;
 perform pg_advisory_xact_lock(19092026);
 if (select count(*) from watches where owner_id=auth.uid()) >= 10 or (select count(*) from watches) >= 200 then raise exception 'Watch capacity reached'; end if;
 -- Validate at the database boundary as authenticated callers can invoke this RPC directly.
 first_day := (p_spec->>'firstDate')::date; last_day := (p_spec->>'lastDate')::date;
 if first_day is null or last_day is null or first_day < (now() at time zone 'Europe/Helsinki')::date or last_day < first_day or last_day > first_day+6 or last_day > (now() at time zone 'Europe/Helsinki')::date+30
 or jsonb_typeof(p_spec->'venueIds') is distinct from 'array' or jsonb_array_length(p_spec->'venueIds') not between 1 and 9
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
 if v not in ('tennispuisto','rosegarden','martinmaki','cherry','smash','olari','esport','laajasalo','targa') then raise exception 'Invalid venue'; end if;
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
