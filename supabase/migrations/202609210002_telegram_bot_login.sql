create table public.telegram_bot_logins (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  chat_id text check (chat_id is null or chat_id ~ '^[0-9]{1,20}$'),
  expires_at timestamptz not null,
  completed_at timestamptz,
  consumed_at timestamptz,
  check (completed_at is null or chat_id is not null),
  check (consumed_at is null or completed_at is not null)
);

alter table public.telegram_bot_logins enable row level security;
revoke all on public.telegram_bot_logins from public, anon, authenticated;
grant all on public.telegram_bot_logins to service_role;
create index telegram_bot_logins_expiry_idx on public.telegram_bot_logins(expires_at);

create function public.complete_telegram_bot_login(p_digest text,p_chat text) returns boolean
language plpgsql security definer set search_path=public as $$
begin
  if p_digest !~ '^[a-f0-9]{64}$' or p_chat !~ '^[0-9]{1,20}$' then return false; end if;
  update telegram_bot_logins
  set chat_id=p_chat,completed_at=now()
  where digest=p_digest and expires_at>now() and completed_at is null and consumed_at is null;
  return found;
end $$;

revoke all on function public.complete_telegram_bot_login(text,text) from public, anon, authenticated;
grant execute on function public.complete_telegram_bot_login(text,text) to service_role;
