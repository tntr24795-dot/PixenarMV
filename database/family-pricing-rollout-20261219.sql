-- PIXENAR STUDIO only. Apply before deploying the new catalogue.
-- Existing quote branches, ownership checks, credit wallet reservation logic and grants are intentionally preserved.
BEGIN;
-- Keep the existing 2–30 second scene limit except for HappyWan / Prime / HDR.
ALTER TABLE public.scenes DROP CONSTRAINT scenes_duration_seconds_check;
ALTER TABLE public.scenes ADD CONSTRAINT scenes_duration_seconds_check
  CHECK (duration_seconds BETWEEN 2 AND 30 OR
    (duration_seconds BETWEEN 31 AND 45 AND coalesce(model, '') IN ('happywan','happywan-prime','happywan-prime-hdr')));
-- Permit the single start-frame image kind required by the new family models.
-- No unrelated reference kinds, RLS, owner or grants are changed.
ALTER TABLE public.project_assets DROP CONSTRAINT project_assets_kind_check;
ALTER TABLE public.project_assets ADD CONSTRAINT project_assets_kind_check
  CHECK (kind IN ('audio','image','video','reference','output','reference_image'));

CREATE OR REPLACE FUNCTION private.video_price_quote(p_model text, p_duration integer, p_resolution text, p_image_count integer, p_audio_count integer, p_video_seconds numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_rate numeric;
  v_api numeric;
  v_budget numeric;
  v_credits integer;
  v_net numeric := (79.99*.92-.30)/3500;
  v_revenue numeric;
begin
  -- New/updated family model rates use the lowest paid-credit yield across current plans.
  if p_model in ('minimax-h3-max','minimax-h3','minimax-h3-lite','minimax-h3-highspeed','happywan','happywan-prime','happywan-prime-hdr') then
    if p_duration is null or coalesce(p_image_count,0)<0 or coalesce(p_image_count,0)>1 or coalesce(p_audio_count,0)<>0 or coalesce(p_video_seconds,0)<>0 then
      raise exception 'unsupported family reference usage or duration';
    end if;
    if p_model='minimax-h3-max' and p_duration between 5 and 15 then
      v_rate:=case p_resolution when '480p' then 0.05 when '768p' then 0.08 end;
    elsif p_model='minimax-h3' and p_duration between 5 and 15 then
      v_rate:=case p_resolution when '768p' then 0.1 when '2k' then 0.15 end;
    elsif p_model='minimax-h3-lite' and p_duration between 5 and 15 then
      v_rate:=case p_resolution when '480p' then 0.03 when '768p' then 0.04 end;
    elsif p_model='minimax-h3-highspeed' and p_duration between 5 and 15 then
      v_rate:=case p_resolution when '480p' then 0.04 when '768p' then 0.06 end;
    elsif p_model='happywan' and p_duration between 2 and 45 then
      v_rate:=case p_resolution when '480p' then 0.05 when '720p' then 0.1 when '1080p' then 0.2 end;
    elsif p_model='happywan-prime' and p_duration between 2 and 45 then
      v_rate:=case p_resolution when '480p' then 0.068 when '720p' then 0.14 when '1080p' then 0.28 when '4k' then 0.51 end;
    elsif p_model='happywan-prime-hdr' and p_duration between 2 and 45 then
      v_rate:=case p_resolution when '4k' then 0.59 end;
    end if;
    if v_rate is null then raise exception 'unsupported model, duration or resolution'; end if;
    v_api := v_rate*p_duration + case when p_model in ('minimax-h3','minimax-h3-lite','minimax-h3-highspeed') then .02*coalesce(p_image_count,0) else 0 end;
    v_net := least(
      (49*.92-.30)/2000, (79*.92-.30)/4000, (119*.92-.30)/6000,
      (399*.92-.30)/24300, (799*.92-.30)/48600, (1299*.92-.30)/72900,
      (12.99*.92-.30)/500, (24.99*.92-.30)/1000, (59.99*.92-.30)/2500, (79.99*.92-.30)/3500
    );
    v_budget := v_api*1.20+.02;
    v_credits := ceil(v_budget/(v_net*.375)-.000000001);
    v_revenue := v_credits*v_net;
    if 1-v_budget/v_revenue<.60 then raise exception 'minimum margin not met'; end if;
    return jsonb_build_object('credits',v_credits,'creditsPerSecond',v_credits::numeric/p_duration,
      'provider','runway','apiCost',v_api,'costBudget',v_budget,'netRevenue',v_revenue,
      'contributionMargin',1-v_budget/v_revenue,'grossMargin',1-v_budget/v_revenue,'pricingVersion','2026-12-19-family1',
      'references',jsonb_build_object('imageCount',coalesce(p_image_count,0),'audioCount',0,'videoSeconds',0));
  end if;

  if p_model in ('veo-3-1-fast','gemini-omni-flash') then
    if p_model='veo-3-1-fast' and p_duration not in (4,6,8) then
      raise exception 'unsupported model, duration or resolution';
    end if;
    if p_model='gemini-omni-flash' and not (p_duration between 3 and 10) then
      raise exception 'unsupported model, duration or resolution';
    end if;
    if p_resolution<>'720p' then raise exception 'unsupported model, duration or resolution'; end if;
    if greatest(coalesce(p_image_count,0),0)>0
       or greatest(coalesce(p_audio_count,0),0)>0
       or greatest(coalesce(p_video_seconds,0),0)>0 then
      raise exception 'references are not enabled for this model';
    end if;

    v_api := .10 * p_duration;
    v_budget := v_api*1.20 + .02;
    v_credits := ceil(v_budget/(v_net*.375)-.000000001);
    v_revenue := v_credits*v_net;

    return jsonb_build_object(
      'credits',v_credits,
      'creditsPerSecond',v_credits::numeric/p_duration,
      'provider','gateway',
      'apiCost',v_api,
      'costBudget',v_budget,
      'netRevenue',v_revenue,
      'contributionMargin',1-v_budget/v_revenue,
      'grossMargin',1-v_budget/v_revenue,
      'pricingVersion','2026-10-09-ref4',
      'references',jsonb_build_object('imageCount',0,'audioCount',0,'videoSeconds',0)
    );
  end if;

  return private.video_price_quote_legacy(
    p_model,p_duration,p_resolution,p_image_count,p_audio_count,p_video_seconds
  );
end;
$function$;
CREATE OR REPLACE FUNCTION private.video_price_quote(p_model text, p_duration integer, p_resolution text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_cost numeric;
  v_api numeric;
  v_budget numeric;
  v_credits integer;
  v_net numeric := (79.99*.92-.30)/3500;
  v_revenue numeric;
begin
  if p_model in ('minimax-h3-max','minimax-h3','minimax-h3-lite','minimax-h3-highspeed','happywan','happywan-prime','happywan-prime-hdr') then
    return private.video_price_quote(p_model,p_duration,p_resolution,0,0,0::numeric);
  end if;
  if p_duration is null then raise exception 'unsupported duration'; end if;

  if p_model='wan-3-0' and p_duration between 2 and 30 then
    v_cost:=case p_resolution when '480p' then .05 when '720p' then .10 when '1080p' then .20 end;
  elsif p_model='wan-3-0-prime' and p_duration between 2 and 30 then
    v_cost:=case p_resolution when '480p' then .068 when '720p' then .14 when '1080p' then .28 end;
  elsif p_model='runway-4-5' and p_duration in (6,8,10) and p_resolution='720p' then
    v_cost:=.12;
  elsif p_model='grok-imagine-1-5' and p_duration between 1 and 15 then
    v_cost:=case p_resolution when '480p' then .10 when '720p' then .16 when '1080p' then .29 end;
  elsif p_model='seedance-2-0' and p_duration between 4 and 15 then
    v_cost:=case p_resolution when '480p' then .36 when '720p' then .36 when '1080p' then .40 end;
  elsif p_model='seedance-2-5' and p_duration between 4 and 30 then
    v_cost:=case p_resolution when '480p' then .20 when '720p' then .30 when '1080p' then .68 end;
  end if;

  if v_cost is null then raise exception 'unsupported model, duration or resolution'; end if;
  v_api:=v_cost*p_duration;
  v_budget:=v_api*1.20+.02;
  v_credits:=ceil(v_budget/(v_net*.375)-.000000001);
  v_revenue:=v_credits*v_net;
  if 1-v_budget/v_revenue<.60 then raise exception 'minimum margin not met'; end if;

  return jsonb_build_object(
    'credits',v_credits,
    'creditsPerSecond',v_credits::numeric/p_duration,
    'provider','runway',
    'apiCost',v_api,
    'costBudget',v_budget,
    'netRevenue',v_revenue,
    'contributionMargin',1-v_budget/v_revenue,
    'grossMargin',1-v_budget/v_revenue,
    'pricingVersion','2026-10-08'
  );
end; $function$;
CREATE OR REPLACE FUNCTION private.enqueue_generation(p_project_id uuid, p_scene_id uuid, p_model text, p_duration integer, p_prompt text, p_request_id uuid, p_resolution text, p_reference_asset_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_quote jsonb;
  v_resolution text;
  v_ratio text;
  v_provider text;
  v_generation_id uuid;
  v_ref_count integer := cardinality(coalesce(p_reference_asset_ids,'{}'::uuid[]));
  v_found_count integer := 0;
  v_image_count integer := 0;
  v_video_count integer := 0;
  v_audio_count integer := 0;
  v_video_seconds numeric := 0;
  v_audio_seconds numeric := 0;
  v_audio_min numeric := null;
  v_audio_max numeric := null;
begin
  if v_user is null then raise exception using errcode='28000',message='authentication required'; end if;
  if p_prompt is null or char_length(btrim(p_prompt))<3 or char_length(p_prompt)>4000 then
    raise exception using errcode='22023',message='invalid prompt';
  end if;
  if v_ref_count>40 then raise exception 'too many reference assets'; end if;

  select coalesce(p_resolution,resolution),aspect_ratio
    into v_resolution,v_ratio
  from public.projects
  where id=p_project_id and user_id=v_user;
  if not found then raise exception using errcode='42501',message='project not found'; end if;

  if not exists(select 1 from public.scenes where id=p_scene_id and project_id=p_project_id and user_id=v_user) then
    raise exception using errcode='42501',message='scene not found';
  end if;

  if v_ref_count>0 then
    select
      count(*),
      count(*) filter(where kind='reference_image'),
      count(*) filter(where kind='reference_video'),
      count(*) filter(where kind='reference_audio'),
      coalesce(sum(duration_seconds) filter(where kind='reference_video'),0),
      coalesce(sum(duration_seconds) filter(where kind='reference_audio'),0),
      min(duration_seconds) filter(where kind='reference_audio'),
      max(duration_seconds) filter(where kind='reference_audio')
    into
      v_found_count,v_image_count,v_video_count,v_audio_count,
      v_video_seconds,v_audio_seconds,v_audio_min,v_audio_max
    from public.project_assets
    where id=any(p_reference_asset_ids)
      and project_id=p_project_id
      and user_id=v_user
      and scene_id=p_scene_id
      and kind in('reference_image','reference_video','reference_audio');

    if v_found_count<>v_ref_count then
      raise exception using errcode='42501',message='invalid reference asset';
    end if;
  end if;

  if p_model='grok-imagine-1-5' then
    if v_image_count>7 or v_audio_count>3 or v_video_count>0 then
      raise exception 'unsupported Grok reference usage';
    end if;
    if v_audio_count>0 and v_image_count=0 then raise exception 'Grok audio references require an image reference'; end if;
    if v_audio_count>0 and (coalesce(v_audio_min,0)<3 or coalesce(v_audio_max,0)>15) then
      raise exception 'Grok audio references must be 3 to 15 seconds';
    end if;
  elsif p_model='seedance-2-5' then
    if v_image_count>30 or v_video_count>10 or v_audio_count>10 or (v_video_seconds+v_audio_seconds)>=30 then
      raise exception 'Seedance 2.5 reference limit exceeded';
    end if;
  elsif p_model in ('minimax-h3-max','minimax-h3','minimax-h3-lite','minimax-h3-highspeed','happywan','happywan-prime','happywan-prime-hdr') then
    if v_image_count>1 or v_video_count>0 or v_audio_count>0 then
      raise exception 'only one start-frame image is supported';
    end if;
  elsif v_ref_count>0 then
    raise exception 'references are not enabled for this model';
  end if;

  v_quote:=private.video_price_quote(p_model,p_duration,v_resolution,v_image_count,v_audio_count,v_video_seconds);
  v_cost:=(v_quote->>'credits')::integer;
  v_provider:=v_quote->>'provider';

  if not exists(select 1 from private.video_provider_readiness where provider=v_provider and enabled) then
    raise exception 'provider not configured';
  end if;

  select id into v_generation_id from public.generations
  where user_id=v_user and client_request_id=p_request_id;
  if v_generation_id is not null then return v_generation_id; end if;

  v_generation_id:=gen_random_uuid();

  insert into public.generations(
    id,scene_id,project_id,user_id,provider,model,request_payload,status,credits_reserved,client_request_id
  ) values(
    v_generation_id,p_scene_id,p_project_id,v_user,v_provider,p_model,
    jsonb_build_object(
      'prompt',btrim(p_prompt),
      'duration',p_duration,
      'resolution',v_resolution,
      'aspectRatio',v_ratio,
      'referenceAssetIds',coalesce(to_jsonb(p_reference_asset_ids),'[]'::jsonb),
      'referenceUsage',jsonb_build_object(
        'imageCount',v_image_count,
        'videoCount',v_video_count,
        'audioCount',v_audio_count,
        'videoSeconds',v_video_seconds,
        'audioSeconds',v_audio_seconds
      ),
      'pricing',v_quote
    ),
    'queued',v_cost,p_request_id
  );

  perform private.reserve_generation_credits(v_user,v_generation_id,v_cost);
  insert into public.credit_ledger(user_id,amount,kind,reference_id,description)
  values(v_user,-v_cost,'reservation',v_generation_id::text,'Generation credits reserved');

  update public.scenes set prompt=btrim(p_prompt),model=p_model,status='queued',updated_at=now()
  where id=p_scene_id and user_id=v_user;

  update public.projects set status='generating',updated_at=now()
  where id=p_project_id and user_id=v_user;

  return v_generation_id;
end;
$function$;
COMMIT;
