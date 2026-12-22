-- Extend only the existing support subsystem; retain all existing tickets.
alter table public.support_tickets add column last_reply_at timestamptz;
grant update (last_reply_at) on public.support_tickets to service_role;
create table public.support_replies (
  id uuid primary key,
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  message text not null check (char_length(btrim(message)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index support_replies_ticket_created_idx on public.support_replies(ticket_id,created_at,id);
create index support_replies_author_created_idx on public.support_replies(author_id,created_at);
alter table public.support_replies enable row level security;
revoke all on public.support_replies from public, anon, authenticated;
grant select, insert on public.support_replies to service_role;
create table public.support_mail_outbox (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  reply_id uuid references public.support_replies(id) on delete cascade,
  kind text not null check (kind in ('notification','reply')),
  status text not null default 'queued' check (status in ('queued','sending','accepted','failed','uncertain')),
  created_at timestamptz not null default now(),
  first_attempt_at timestamptz,
  lease_until timestamptz,
  claim_token uuid,
  provider_id text,
  last_error text check (char_length(last_error) <= 120),
  accepted_at timestamptz,
  check ((kind='notification' and reply_id is null) or (kind='reply' and reply_id is not null))
);
create unique index support_mail_notification_uidx on public.support_mail_outbox(ticket_id) where kind='notification';
create unique index support_mail_reply_uidx on public.support_mail_outbox(reply_id) where kind='reply';
create index support_mail_ticket_idx on public.support_mail_outbox(ticket_id,created_at);
alter table public.support_mail_outbox enable row level security;
revoke all on public.support_mail_outbox from public, anon, authenticated;
grant select, insert, update on public.support_mail_outbox to service_role;
create function public.enqueue_support_notification() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.support_mail_outbox(ticket_id,kind) values(new.id,'notification');
  return new;
end; $$;
revoke all on function public.enqueue_support_notification() from public, anon, authenticated;
grant execute on function public.enqueue_support_notification() to service_role;
create trigger support_ticket_enqueue after insert on public.support_tickets
for each row execute function public.enqueue_support_notification();
create function public.enqueue_support_reply() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  insert into public.support_mail_outbox(ticket_id,reply_id,kind) values(new.ticket_id,new.id,'reply');
  update public.support_tickets set last_reply_at=greatest(last_reply_at,new.created_at) where id=new.ticket_id;
  return new;
end; $$;
revoke all on function public.enqueue_support_reply() from public, anon, authenticated;
grant execute on function public.enqueue_support_reply() to service_role;
create trigger support_reply_enqueue after insert on public.support_replies
for each row execute function public.enqueue_support_reply();
create function public.add_support_reply(p_id uuid,p_ticket_id uuid,p_author_id uuid,p_message text)
returns uuid language plpgsql security invoker set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_author_id::text,74639012));
  if exists(select 1 from public.support_replies where id=p_id) then
    if exists(select 1 from public.support_replies where id=p_id and ticket_id=p_ticket_id and author_id=p_author_id and message=p_message) then return p_id; end if;
    raise exception 'SUPPORT_REPLY_CONFLICT';
  end if;
  if (select count(*) from public.support_replies where author_id=p_author_id and created_at>now()-interval '10 minutes')>=30 then
    raise exception 'SUPPORT_REPLY_RATE_LIMIT';
  end if;
  insert into public.support_replies(id,ticket_id,author_id,message) values(p_id,p_ticket_id,p_author_id,p_message);
  return p_id;
end; $$;
revoke all on function public.add_support_reply(uuid,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.add_support_reply(uuid,uuid,uuid,text) to service_role;
-- A Gmail send has no guaranteed idempotency key. Never automatically repeat
-- an ambiguous send; show it to the administrator for review in Gmail Sent.
create function public.claim_support_mail(p_id uuid,p_token uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare claimed uuid;
begin
  update public.support_mail_outbox set status='uncertain', claim_token=null, lease_until=null,
    last_error='Review Gmail Sent before resending'
    where id=p_id and status='sending' and lease_until<now();
  update public.support_mail_outbox set status='sending',claim_token=p_token,lease_until=now()+interval '90 seconds',
    first_attempt_at=coalesce(first_attempt_at,now()),last_error=null
    where id=p_id and status in ('queued','failed') returning id into claimed;
  return claimed is not null;
end; $$;
revoke all on function public.claim_support_mail(uuid,uuid) from public, anon, authenticated;
grant execute on function public.claim_support_mail(uuid,uuid) to service_role;
