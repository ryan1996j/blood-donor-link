-- Local draft for review: report abuse limits and moderation input hardening.
-- Do not apply to hosted Supabase until this migration has been reviewed.
begin;

alter table public.bloodlink_reports
 add constraint bloodlink_reports_status_check
 check (status in ('open','accept','reject')) not valid;
alter table public.bloodlink_reports
 validate constraint bloodlink_reports_status_check;

alter table public.bloodlink_reviews
 add constraint bloodlink_reviews_status_check
 check (status in ('pending','restore','suspend')) not valid;
alter table public.bloodlink_reviews
 validate constraint bloodlink_reviews_status_check;

-- Supports the reporter-wide rolling-window count below.
create index bloodlink_reports_reporter_created_idx
 on public.bloodlink_reports(reporter_id,created_at desc);

create or replace function public.bloodlink_submit_report(p_donor uuid,p_reason text,p_message text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.bloodlink_verified_owner(auth.uid()) is not true then
  raise exception 'Verified login required';
 end if;
 if auth.uid()=p_donor then
  raise exception using message='SELF_REPORT';
 end if;
 if not exists(select 1 from public.bloodlink_open_donor(p_donor)) then
  raise exception 'Profile unavailable';
 end if;

 -- Serialize reports from this reporter before counting the rolling 24-hour window.
 perform pg_advisory_xact_lock(hashtextextended('bloodlink_reporter:'||auth.uid()::text,0));
 if (select count(*) from public.bloodlink_reports r
     where r.reporter_id=auth.uid()
       and r.created_at>now()-interval '24 hours') >= 5 then
  raise exception using message='REPORT_RATE_LIMIT';
 end if;

 -- Preserve the existing per-donor 30-day cooldown.
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_donor::text,0));
 if exists(
  select 1 from public.bloodlink_reports r
  where r.reporter_id=auth.uid()
   and r.donor_id=p_donor
   and r.created_at>now()-interval '30 days'
 ) then
  raise exception using message='REPORT_COOLDOWN';
 end if;

 insert into public.bloodlink_reports(donor_id,reporter_id,reason,message)
 values(p_donor,auth.uid(),p_reason,trim(p_message));
end; $$;
revoke all on function public.bloodlink_submit_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bloodlink_submit_report(uuid,text,text) to authenticated;

create or replace function public.bloodlink_request_review(p_message text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.bloodlink_verified_owner(auth.uid()) is not true then
  raise exception 'Verified login required';
 end if;
 perform 1 from public.bloodlink_moderation where donor_id=auth.uid() and suspended for update;
 if not found then raise exception 'Profile is not suspended'; end if;
 insert into public.bloodlink_reviews(donor_id,message) values(auth.uid(),trim(p_message));
end; $$;
revoke all on function public.bloodlink_request_review(text) from public,anon,authenticated;
grant execute on function public.bloodlink_request_review(text) to authenticated;

create or replace function public.bloodlink_moderation_state() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.bloodlink_verified_owner(auth.uid()) is not true then
  raise exception 'Verified login required';
 end if;
 return jsonb_build_object('admin',public.bloodlink_is_admin(),
  'suspended',coalesce((select suspended from public.bloodlink_moderation where donor_id=auth.uid()),false),
  'notices',coalesce((select jsonb_agg(jsonb_build_object('id',id,'action',action,'message',message,'created_at',created_at) order by created_at desc) from public.bloodlink_decisions where donor_id=auth.uid()),'[]'::jsonb),
  'reviews',coalesce((select jsonb_agg(to_jsonb(r) order by created_at desc) from public.bloodlink_reviews r where donor_id=auth.uid() or public.bloodlink_is_admin()),'[]'::jsonb),
  'reports',case when public.bloodlink_is_admin() then coalesce((
  select jsonb_agg(
   (to_jsonb(r)-'reporter_id') || jsonb_build_object(
    'nickname',donor.nickname,
    'donor_nickname',donor.nickname,
    'donor_township_code',donor.township_code,
    'donor_region_code',donor.region_code,
    'donor_blood_group',donor.blood_group,
    'reporter_nickname',reporter.nickname,
    'reporter_township_code',reporter.township_code,
    'reporter_region_code',reporter.region_code,
    'reporter_blood_group',reporter.blood_group
   ) order by r.created_at desc
  )
  from public.bloodlink_reports r
  left join public.bloodlink_profiles donor on donor.id=r.donor_id
  left join public.bloodlink_profiles reporter on reporter.id=r.reporter_id
 ),'[]'::jsonb) else '[]'::jsonb end);
end; $$;
revoke all on function public.bloodlink_moderation_state() from public,anon,authenticated;
grant execute on function public.bloodlink_moderation_state() to authenticated;

commit;
