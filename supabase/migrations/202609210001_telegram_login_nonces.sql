create table public.telegram_login_nonces (
  digest text primary key,
  expires_at timestamptz not null
);

alter table public.telegram_login_nonces enable row level security;
revoke all on public.telegram_login_nonces from public, anon, authenticated;
grant all on public.telegram_login_nonces to service_role;

create index telegram_login_nonces_expiry_idx on public.telegram_login_nonces(expires_at);
