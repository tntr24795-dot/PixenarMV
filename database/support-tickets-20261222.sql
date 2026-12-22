-- Isolated support inbox; no access to credits, payments or generation tables.
create table public.support_tickets (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  reply_email text not null check (char_length(reply_email) between 3 and 320),
  topic text not null check (char_length(topic) between 1 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_tickets_user_created_idx on public.support_tickets (user_id, created_at desc);
create index support_tickets_created_idx on public.support_tickets (created_at desc);
alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from public, anon, authenticated;
grant select, insert on public.support_tickets to service_role;

-- Only trusted API routes can submit tickets. Serialize each user's submissions
-- to enforce the rate limit even for concurrent requests; repeated IDs are safe.
create function public.submit_support_ticket(p_id uuid, p_user_id uuid, p_email text, p_topic text, p_message text)
returns uuid language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 74639011));
  if exists (select 1 from public.support_tickets where id=p_id and user_id=p_user_id) then return p_id; end if;
  if (select count(*) from public.support_tickets where user_id=p_user_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'SUPPORT_RATE_LIMIT' using errcode = 'P0001';
  end if;
  insert into public.support_tickets (id,user_id,reply_email,topic,message)
  values (p_id,p_user_id,p_email,p_topic,p_message);
  return p_id;
end;
$$;
revoke all on function public.submit_support_ticket(uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.submit_support_ticket(uuid,uuid,text,text,text) to service_role;
