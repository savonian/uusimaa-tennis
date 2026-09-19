-- A bounded pilot must stop itself even if the scheduler remains configured.
alter table public.watch_control add column if not exists stop_at timestamptz;

create or replace function public.claim_watch_work() returns jsonb language plpgsql security definer set search_path=public as $$
declare
 t uuid := gen_random_uuid();
 s watch_scopes;
 control_paused boolean;
 control_stop_at timestamptz;
begin
 select paused,stop_at into control_paused,control_stop_at from watch_control where id;
 if control_paused or (control_stop_at is not null and control_stop_at<=now()) then
   if not control_paused then update watch_control set paused=true,updated_at=now() where id; end if;
   return jsonb_build_object('status','paused');
 end if;
 update watch_lease set token=t,until_at=now()+interval '180 seconds' where id and until_at<now();
 if not found then return null; end if;
 update notification_events set state='unknown' where state='sending';
 update notification_events set state='failed' where state='pending' and attempts>=5;
 update notification_events e set state='cancelled' from watches w where e.watch_id=w.id and e.state='pending' and ((w.spec->>'expiresAt')::timestamptz<=now() or (e.slot->>'start')::timestamptz<=now());
 select q.* into s from watch_scopes q where q.due_at<=now() and q.day >= (now() at time zone 'Europe/Helsinki')::date and exists(
   select 1 from watches w where not w.paused and (w.spec->>'expiresAt')::timestamptz>now() and w.spec->'venueIds' ? q.venue and q.day between (w.spec->>'firstDate')::date and (w.spec->>'lastDate')::date)
 order by q.due_at,q.key limit 1;
 if s.key is not null then update watch_scopes set due_at=now()+interval '60 seconds' where key=s.key; end if;
 return jsonb_build_object('token',t,'scope',to_jsonb(s));
end $$;

create function public.set_watch_worker_stop_at(p_stop_at timestamptz) returns void language plpgsql security definer set search_path=public as $$
begin
 if p_stop_at is not null and (p_stop_at<=now() or p_stop_at>now()+interval '7 days') then
   raise exception 'Pilot stop time must be within the next seven days';
 end if;
 update watch_control set stop_at=p_stop_at,updated_at=now() where id;
end $$;

revoke all on function public.set_watch_worker_stop_at(timestamptz) from public,anon,authenticated;
grant execute on function public.set_watch_worker_stop_at(timestamptz) to service_role;
