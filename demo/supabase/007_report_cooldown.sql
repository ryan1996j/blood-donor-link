-- Applied to approved BloodLink project nrourasyvlpjlxfophts on 2026-12-19.
-- Adds a per-reporter/per-donor 30-day cooldown. Existing reports are retained.
begin;

create index if not exists bloodlink_reports_reporter_donor_created_idx
 on public.bloodlink_reports(reporter_id,donor_id,created_at desc);

create or replace function public.bloodlink_submit_report(p_donor uuid,p_reason text,p_message text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.bloodlink_verified_owner(auth.uid()) then
  raise exception 'Verified login required';
 end if;
 if not exists(select 1 from public.bloodlink_open_donor(p_donor)) then
  raise exception 'Profile unavailable';
 end if;

 -- Serialize concurrent attempts for this reporter/donor pair before checking.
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

commit;
