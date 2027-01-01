-- Local draft for review: Phase 2 security hardening.
-- Do NOT apply to hosted Supabase until reviewed and production consent_version preflight returns 0 rows.
begin;

-- 0. Record the live rls_auto_enable() revoke idempotently so repo history matches production.
do $$
begin
 if to_regprocedure('public.rls_auto_enable()') is not null then
  execute 'revoke all on function public.rls_auto_enable() from public, anon, authenticated';
 end if;
end $$;

-- 1. Enforce allowed consent_version values at the table level.
-- Production preflight required BEFORE applying:
--   select consent_version, count(*) from public.bloodlink_profiles
--   where consent_version is null or consent_version not in ('v4-test','v4-search-test')
--   group by consent_version;
alter table public.bloodlink_profiles
 add constraint bloodlink_profiles_consent_version_allowed_check
 check (consent_version in ('v4-test','v4-search-test')) not valid;
alter table public.bloodlink_profiles
 validate constraint bloodlink_profiles_consent_version_allowed_check;

-- 2. Add opaque public_id for public search, open-donor, report, and moderation APIs.
-- Internal PK/FK (bloodlink_profiles.id -> auth.users.id) stays unchanged.
alter table public.bloodlink_profiles
 add column public_id uuid not null default gen_random_uuid();
alter table public.bloodlink_profiles
 add constraint bloodlink_profiles_public_id_key unique (public_id);
create index bloodlink_profiles_public_id_available_idx
 on public.bloodlink_profiles(public_id)
 where manual_available;

-- 3. Protect public_id and active 90-day post-donation pauses on UPDATE.
-- Historical self-reported dates on INSERT remain supported; once inside an active
-- 90-day pause, UPDATE cannot clear or backdate last_donation_date to bypass the pause.
create or replace function public.bloodlink_validate_profile() returns trigger
language plpgsql set search_path=''
as $$
declare
 yangon_today date := (now() at time zone 'Asia/Yangon')::date;
begin
 if new.last_donation_date > yangon_today then
  raise exception 'Donation date cannot be in the future';
 end if;
 if tg_op='UPDATE' then
  if new.id<>old.id then raise exception 'Profile owner cannot change'; end if;
  if new.public_id<>old.public_id then raise exception 'Public ID cannot change'; end if;
  if old.last_donation_date is not null
     and old.last_donation_date + 90 > yangon_today
     and (new.last_donation_date is null or new.last_donation_date < old.last_donation_date) then
   raise exception using message='DONATION_PAUSE_LOCKED';
  end if;
  new.created_at:=old.created_at;
  new.consented_at:=old.consented_at;
 end if;
 new.updated_at:=now();
 return new;
end; $$;
revoke all on function public.bloodlink_validate_profile() from public, anon, authenticated;

-- 4. Route all profile writes through audited RPCs (no direct client INSERT/UPDATE on bloodlink_profiles).
revoke insert, update on public.bloodlink_profiles from authenticated;

create or replace function public.bloodlink_save_profile(
 p_nickname text,p_township text,p_region text,p_blood text,
 p_available boolean,p_last_donation date,p_consent_version text,p_phone text
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 owner_id uuid := auth.uid();
 saved public.bloodlink_profiles;
begin
 if owner_id is null or public.bloodlink_verified_owner(owner_id) is not true then
  raise exception 'A verified account is required' using errcode='42501';
 end if;
 if p_consent_version is null or p_consent_version not in ('v4-test','v4-search-test') then
  raise exception 'Invalid consent version' using errcode='22023';
 end if;
 insert into public.bloodlink_profiles as p
  (id,nickname,township_code,region_code,blood_group,manual_available,last_donation_date,consent_version)
 values(owner_id,trim(p_nickname),p_township,p_region,p_blood,p_available,p_last_donation,p_consent_version)
 on conflict(id) do update set
  nickname=excluded.nickname,township_code=excluded.township_code,
  region_code=excluded.region_code,blood_group=excluded.blood_group,
  manual_available=excluded.manual_available,last_donation_date=excluded.last_donation_date,
  consent_version=excluded.consent_version
 returning p.* into saved;

 insert into public.bloodlink_contacts(profile_id,phone) values(owner_id,p_phone)
 on conflict(profile_id) do update set phone=excluded.phone;

 return to_jsonb(saved)||jsonb_build_object('phone',p_phone);
end;
$$;
revoke all on function public.bloodlink_save_profile(text,text,text,text,boolean,date,text,text) from public,anon,authenticated;
grant execute on function public.bloodlink_save_profile(text,text,text,text,boolean,date,text,text) to authenticated;

-- 5. Server-controlled donation confirmation RPC using Yangon server date.
create or replace function public.bloodlink_record_donation()
returns date
language plpgsql security definer set search_path=''
as $$
declare
 owner_id uuid := auth.uid();
 yangon_today date := (now() at time zone 'Asia/Yangon')::date;
 current_last date;
begin
 if owner_id is null or public.bloodlink_verified_owner(owner_id) is not true then
  raise exception 'A verified account is required' using errcode='42501';
 end if;
 select last_donation_date into current_last
 from public.bloodlink_profiles
 where id=owner_id
 for update;
 if not found then
  raise exception 'Profile not found';
 end if;
 if current_last is not null and current_last + 90 > yangon_today then
  raise exception using message='DONATION_PAUSE_LOCKED';
 end if;
 update public.bloodlink_profiles
 set last_donation_date=yangon_today
 where id=owner_id;
 return yangon_today;
end;
$$;
revoke all on function public.bloodlink_record_donation() from public,anon,authenticated;
grant execute on function public.bloodlink_record_donation() to authenticated;

-- 6. Public donor search returns opaque public_id (as id) and paginates on public_id.
create or replace function public.bloodlink_search_donors(
 p_region text default null, p_township text default null,
 p_blood text default null, p_after uuid default null
) returns table(id uuid,nickname text,township_code text,region_code text,blood_group text)
language sql stable security definer set search_path=''
as $$
 select p.public_id as id,p.nickname,p.township_code,p.region_code,p.blood_group
 from public.bloodlink_profiles p
 join public.bloodlink_contacts c on c.profile_id=p.id
 join auth.users u on u.id=p.id
 where not exists(select 1 from public.bloodlink_moderation m where m.donor_id=p.id and m.suspended)
 and p.manual_available and p.consent_version='v4-search-test'
 and u.email_confirmed_at is not null and c.phone ~ '^DEMO-[0-9]{4,8}$'
 and (p.last_donation_date is null or p.last_donation_date+90 <= (now() at time zone 'Asia/Yangon')::date)
 and (p_region is null or p.region_code=p_region)
 and (p_township is null or p.township_code=p_township)
 and (p_blood is null or p.blood_group=p_blood)
 and (p_after is null or p.public_id>p_after)
 order by p.public_id limit 11;
$$;
revoke all on function public.bloodlink_search_donors(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.bloodlink_search_donors(text,text,text,uuid) to anon,authenticated;

-- 7. Replace obsolete raw-ID open_donor and submit_report signatures with p_public_id versions.
drop function if exists public.bloodlink_open_donor(uuid);
create function public.bloodlink_open_donor(p_public_id uuid)
returns table(nickname text,township_code text,region_code text,phone text,is_owner boolean)
language sql stable security definer set search_path=''
as $$
 select p.nickname,p.township_code,p.region_code,c.phone,coalesce(p.id=auth.uid(),false) as is_owner
 from public.bloodlink_profiles p
 join public.bloodlink_contacts c on c.profile_id=p.id
 join auth.users u on u.id=p.id
 where not exists(select 1 from public.bloodlink_moderation m where m.donor_id=p.id and m.suspended)
 and p.public_id=p_public_id and p.manual_available and p.consent_version='v4-search-test'
 and u.email_confirmed_at is not null and c.phone ~ '^DEMO-[0-9]{4,8}$'
 and (p.last_donation_date is null or p.last_donation_date+90 <= (now() at time zone 'Asia/Yangon')::date);
$$;
revoke all on function public.bloodlink_open_donor(uuid) from public,anon,authenticated;
grant execute on function public.bloodlink_open_donor(uuid) to anon,authenticated;

drop function if exists public.bloodlink_submit_report(uuid,text,text);
create function public.bloodlink_submit_report(p_public_id uuid,p_reason text,p_message text)
returns void language plpgsql security definer set search_path='' as $$
declare
 target_id uuid;
begin
 if auth.uid() is null or public.bloodlink_verified_owner(auth.uid()) is not true then
  raise exception 'Verified login required';
 end if;
 if p_public_id is null then
  raise exception 'Profile unavailable';
 end if;
 select p.id into target_id
 from public.bloodlink_profiles p
 where p.public_id=p_public_id;
 if target_id is null then
  raise exception 'Profile unavailable';
 end if;
 if auth.uid()=target_id then
  raise exception using message='SELF_REPORT';
 end if;
 if not exists(select 1 from public.bloodlink_open_donor(p_public_id)) then
  raise exception 'Profile unavailable';
 end if;

 -- Serialize reports from this reporter before counting the rolling 24-hour window.
 perform pg_advisory_xact_lock(hashtextextended('bloodlink_reporter:'||auth.uid()::text,0));
 if (select count(*) from public.bloodlink_reports r
     where r.reporter_id=auth.uid()
       and r.created_at>now()-interval '24 hours') >= 5 then
  raise exception using message='REPORT_RATE_LIMIT';
 end if;

 -- Preserve the existing per-donor 30-day cooldown keyed on internal donor_id.
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||target_id::text,0));
 if exists(
  select 1 from public.bloodlink_reports r
  where r.reporter_id=auth.uid()
   and r.donor_id=target_id
   and r.created_at>now()-interval '30 days'
 ) then
  raise exception using message='REPORT_COOLDOWN';
 end if;

 insert into public.bloodlink_reports(donor_id,reporter_id,reason,message)
 values(target_id,auth.uid(),p_reason,trim(p_message));
end; $$;
revoke all on function public.bloodlink_submit_report(uuid,text,text) from public,anon,authenticated;
grant execute on function public.bloodlink_submit_report(uuid,text,text) to authenticated;

-- 8. Preserve admin report context while replacing raw donor_id with donor_public_id in moderation JSON.
create or replace function public.bloodlink_moderation_state() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 is_admin boolean := public.bloodlink_is_admin();
begin
 if auth.uid() is null or public.bloodlink_verified_owner(auth.uid()) is not true then
  raise exception 'Verified login required';
 end if;
 return jsonb_build_object(
  'admin', is_admin,
  'suspended', coalesce((select suspended from public.bloodlink_moderation where donor_id=auth.uid()),false),
  'notices', coalesce((
   select jsonb_agg(jsonb_build_object('id',id,'action',action,'message',message,'created_at',created_at) order by created_at desc)
   from public.bloodlink_decisions where donor_id=auth.uid()
  ),'[]'::jsonb),
  'reviews', coalesce((
   select jsonb_agg(
    (to_jsonb(r)-'donor_id') || jsonb_build_object('donor_public_id',p.public_id)
    order by r.created_at desc
   )
   from public.bloodlink_reviews r
   left join public.bloodlink_profiles p on p.id=r.donor_id
   where r.donor_id=auth.uid() or is_admin
  ),'[]'::jsonb),
  'reports', case when is_admin then coalesce((
   select jsonb_agg(
    (to_jsonb(r)-'reporter_id'-'donor_id') || jsonb_build_object(
     'donor_public_id',donor.public_id,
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
  ),'[]'::jsonb) else '[]'::jsonb end
 );
end; $$;
revoke all on function public.bloodlink_moderation_state() from public,anon,authenticated;
grant execute on function public.bloodlink_moderation_state() to authenticated;

-- 9. Preserve report records when a reporter auth account is deleted.
-- Note: bloodlink_decisions.actor_id is intentionally left unchanged pending audit-retention review.
do $$
declare
 fk_name text;
begin
 select con.conname into fk_name
 from pg_constraint con
 join pg_attribute att on att.attrelid=con.conrelid and att.attnum=any(con.conkey)
 where con.conrelid='public.bloodlink_reports'::regclass
   and con.contype='f'
   and att.attname='reporter_id';
 if fk_name is not null then
  execute format('alter table public.bloodlink_reports drop constraint %I', fk_name);
 end if;
end $$;
alter table public.bloodlink_reports
 alter column reporter_id drop not null;
alter table public.bloodlink_reports
 add constraint bloodlink_reports_reporter_id_fkey
 foreign key (reporter_id) references auth.users(id) on delete set null;

commit;
