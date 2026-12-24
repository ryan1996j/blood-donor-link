-- Add admin-only reporter and donor profile context to moderation reports.
-- Emails and contact details are intentionally excluded from this response.
create or replace function public.bloodlink_moderation_state()
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
begin
 if not public.bloodlink_verified_owner(auth.uid()) then
  raise exception 'Verified login required';
 end if;

 return jsonb_build_object(
  'admin', public.bloodlink_is_admin(),
  'suspended', coalesce((
   select suspended from public.bloodlink_moderation where donor_id=auth.uid()
  ), false),
  'notices', coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',id,'action',action,'message',message,'created_at',created_at
   ) order by created_at desc)
   from public.bloodlink_decisions where donor_id=auth.uid()
  ), '[]'::jsonb),
  'reviews', coalesce((
   select jsonb_agg(to_jsonb(r) order by created_at desc)
   from public.bloodlink_reviews r
   where donor_id=auth.uid() or public.bloodlink_is_admin()
  ), '[]'::jsonb),
  'reports', case when public.bloodlink_is_admin() then coalesce((
   select jsonb_agg(
    (to_jsonb(r) - 'reporter_id') || jsonb_build_object(
     'nickname', donor.nickname,
     'donor_nickname', donor.nickname,
     'donor_township_code', donor.township_code,
     'donor_region_code', donor.region_code,
     'donor_blood_group', donor.blood_group,
     'reporter_nickname', reporter.nickname,
     'reporter_township_code', reporter.township_code,
     'reporter_region_code', reporter.region_code,
     'reporter_blood_group', reporter.blood_group
    ) order by r.created_at desc
   )
   from public.bloodlink_reports r
   left join public.bloodlink_profiles donor on donor.id=r.donor_id
   left join public.bloodlink_profiles reporter on reporter.id=r.reporter_id
  ), '[]'::jsonb) else '[]'::jsonb end
 );
end;
$$;

revoke all on function public.bloodlink_moderation_state() from public,anon,authenticated;
grant execute on function public.bloodlink_moderation_state() to authenticated;
