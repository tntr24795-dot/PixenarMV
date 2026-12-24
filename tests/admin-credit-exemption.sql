-- Transactional regression: no provider request is made and all temporary rows/role changes roll back.
do $test$
declare
  u uuid;
  other_u uuid;
  p uuid;
  s uuid;
  j uuid;
  bal integer;
  reserved_before integer;
  rejected boolean;
begin
  select pr.user_id,w.balance,w.reserved into u,bal,reserved_before
  from public.profiles pr join public.credit_wallets w on w.user_id=pr.user_id
  where pr.role='admin' and w.balance between 40 and 159 and w.reserved=0
  order by w.balance desc limit 1;
  if u is null then raise exception 'No suitable existing Studio admin for transactional test'; end if;
  select user_id into other_u from public.profiles where role='admin' and user_id<>u limit 1;
  begin
    perform set_config('request.jwt.claim.sub',u::text,true);
    perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
    insert into public.projects(user_id,kind,title,aspect_ratio,resolution)
      values(u,'music_video','Transactional admin credit test','9:16','720p') returning id into p;
    insert into public.scenes(project_id,user_id,position,duration_seconds,prompt,model,resolution)
      values(p,u,0,8,'Test scene only','happywan','720p') returning id into s;

    -- Admin can queue a scene exceeding their wallet; no allocations or deductions.
    j:=public.enqueue_generation_priced(p,s,'happywan',8,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
    if not exists(select 1 from public.generations where id=j and credits_reserved=0 and (request_payload->>'adminCreditExempt')::boolean and request_payload->'pricing'->>'credits'='160') then
      raise exception 'Admin reservation assertion failed';
    end if;
    if exists(select 1 from private.credit_allocations where generation_id=j) then raise exception 'Admin allocated wallet credits'; end if;
    if not private.complete_generation(j,u::text||'/test-rolled-back.mp4','video/mp4') then raise exception 'Admin completion failed'; end if;
    if not exists(select 1 from public.generations where id=j and status='succeeded' and credits_charged=0) then raise exception 'Admin charged on completion'; end if;

    j:=public.enqueue_generation_priced(p,s,'happywan',8,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
    if not private.cancel_generation(j) then raise exception 'Admin cancellation failed'; end if;
    if not exists(select 1 from public.generations where id=j and status='cancelled' and credits_reserved=0 and credits_charged=0) then raise exception 'Admin cancellation credit failure'; end if;
    j:=public.enqueue_generation_priced(p,s,'happywan',8,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
    if not private.fail_generation(j,'Transactional test only','billed_failure') then raise exception 'Admin failure settlement failed'; end if;
    if not exists(select 1 from public.generations where id=j and status='failed' and credits_charged=0) then raise exception 'Admin billed failure charged credits'; end if;
    if not exists(select 1 from public.credit_wallets where user_id=u and balance=bal and reserved=reserved_before) then raise exception 'Admin wallet mutated'; end if;

    -- Another Admin cannot enqueue a job into someone else's project.
    if other_u is not null then
      perform set_config('request.jwt.claim.sub',other_u::text,true);
      perform set_config('request.jwt.claims',json_build_object('sub',other_u,'role','authenticated')::text,true);
      rejected:=false;
      begin
        perform public.enqueue_generation_priced(p,s,'happywan',8,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
      exception when insufficient_privilege then
        rejected:=sqlerrm='project not found';
      end;
      if not rejected then raise exception 'Cross-owner render was not rejected'; end if;
    end if;

    -- Temporarily simulate member entitlement in rollback-only subtransaction.
    perform set_config('request.jwt.claim.sub',u::text,true);
    perform set_config('request.jwt.claims',json_build_object('sub',u,'role','authenticated')::text,true);
    update public.profiles set role='user' where user_id=u;
    rejected:=false;
    begin
      perform public.enqueue_generation_priced(p,s,'happywan',8,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
    exception when raise_exception then
      rejected:=sqlerrm='insufficient credits';
    end;
    if not rejected then raise exception 'Member insufficient credit enforcement failed'; end if;
    j:=public.enqueue_generation_priced(p,s,'happywan',2,'Test scene only',gen_random_uuid(),'720p','{}'::uuid[],'2026-12-21-studio-fixed1');
    if not exists(select 1 from public.generations where id=j and credits_reserved=40 and not (request_payload->>'adminCreditExempt')::boolean) then raise exception 'Member reservation incorrect'; end if;
    if not exists(select 1 from public.credit_wallets where user_id=u and balance=bal and reserved=reserved_before+40) then raise exception 'Member wallet reserve incorrect'; end if;
    if not private.cancel_generation(j) then raise exception 'Member cancel failed'; end if;
    if not exists(select 1 from public.credit_wallets where user_id=u and balance=bal and reserved=reserved_before) then raise exception 'Member refund failed'; end if;
    raise exception using errcode='ZX001',message='Rollback successful tests';
  exception when sqlstate 'ZX001' then
    raise notice 'PASS: admin enqueue/complete/cancel/billed failure, ownership and member reserve/refund; rolled back';
  end;
  if not exists(select 1 from public.profiles where user_id=u and role='admin') then raise exception 'Test did not restore admin'; end if;
  if exists(select 1 from public.projects where id=p) then raise exception 'Test project persisted'; end if;
end $test$;
