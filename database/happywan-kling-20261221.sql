-- PIXENAR STUDIO only. Extend the existing private quote function without changing any existing model prices.
-- HappyWan 720p/1080p: 2-45s, $0.10/$0.20 per output second.
-- Kling 3.0 Pro 1080p: 3-15s, $0.17 per output second with native audio.
CREATE OR REPLACE FUNCTION private.video_price_quote(p_model text, p_duration integer, p_resolution text, p_image_count integer, p_audio_count integer, p_video_seconds numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_api numeric;
  v_budget numeric;
  v_credits integer;
  v_net numeric := (79.99*.92-.30)/3500;
  v_revenue numeric;
begin
  -- HappyWan and Kling 3.0 Pro are priced only for the supported text-to-video modes.
  if p_model in ('happywan','kling-3-0-pro') then
    if p_duration is null or p_resolution is null
       or (p_model='happywan' and (p_duration not between 2 and 45 or p_resolution not in ('720p','1080p')))
       or (p_model='kling-3-0-pro' and (p_duration not between 3 and 15 or p_resolution<>'1080p')) then
      raise exception 'unsupported model, duration or resolution';
    end if;
    if greatest(coalesce(p_image_count,0),0)>0
       or greatest(coalesce(p_audio_count,0),0)>0
       or greatest(coalesce(p_video_seconds,0),0)>0 then
      raise exception 'references are not enabled for this model';
    end if;
    v_api := (case when p_model='kling-3-0-pro' then .17 when p_resolution='1080p' then .20 else .10 end) * p_duration;
    v_budget := v_api*1.20 + .02;
    v_credits := ceil(v_budget/(v_net*.375)-.000000001);
    v_revenue := v_credits*v_net;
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
      'pricingVersion','2026-10-09-ref4',
      'references',jsonb_build_object('imageCount',0,'audioCount',0,'videoSeconds',0)
    );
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

-- Validate all rows while atomically extending only HappyWan's allowed scene length.
alter table public.scenes
  drop constraint scenes_duration_seconds_check,
  add constraint scenes_duration_seconds_check
    check (duration_seconds >= 2 and duration_seconds <= (case when model='happywan' then 45 else 30 end));

