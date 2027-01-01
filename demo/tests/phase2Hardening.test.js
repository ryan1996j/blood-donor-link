import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {resolveTown} from '../src/locations.js';

const migrations=[
 '001_donor_foundation.sql',
 '002_locations.sql',
 '004_public_search.sql',
 '005_atomic_profile_save.sql',
 '006_moderation_draft.sql',
 '007_report_cooldown.sql',
 '20261224151607_add_admin_report_context.sql',
 '20261227000000_report_abuse_hardening.sql',
 '20261231000000_phase2_hardening.sql'
];

test('Phase 2 hardening: consent, public_id, donation RPC, direct-update denial, and account deletion',async t=>{
 const db=new PGlite();
 const a='00000000-0000-0000-0000-000000000001';
 const b='00000000-0000-0000-0000-000000000002';
 const admin='00000000-0000-0000-0000-000000000003';
 const town=resolveTown('Insein');
 const login=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;
   create table auth.users(id uuid primary key,email_confirmed_at timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;
   create function public.rls_auto_enable() returns void language sql security definer set search_path=pg_catalog as $$ select 1 $$;
   grant execute on function public.rls_auto_enable() to public, anon, authenticated;`);
  for(const file of migrations)await db.exec(await readFile(new URL('../supabase/'+file,import.meta.url),'utf8'));
  await db.query('insert into auth.users values($1,now()),($2,now()),($3,now())',[a,b,admin]);
  await db.query('insert into public.bloodlink_admins values($1)',[admin]);

  await t.test('rls_auto_enable revoke is recorded idempotently',async()=>{
   const row=(await db.query(`select has_function_privilege('public','public.rls_auto_enable()','EXECUTE') as pub,
    has_function_privilege('anon','public.rls_auto_enable()','EXECUTE') as anon,
    has_function_privilege('authenticated','public.rls_auto_enable()','EXECUTE') as auth`)).rows[0];
   assert.deepEqual(row,{pub:false,anon:false,auth:false});
  });

  await login(a);
  const savedA=(await db.query("select public.bloodlink_save_profile('Donor A',$1,$2,'O+',true,null,'v4-search-test','DEMO-1111') as s",[town.id,town.region])).rows[0].s;
  const pubA=savedA.public_id;
  assert.ok(pubA && pubA!==a,'public_id must differ from auth.users.id');

  await t.test('consent_version CHECK and direct-update denial prevent bypassing RPC',async()=>{
   await assert.rejects(db.query("update public.bloodlink_profiles set consent_version='v4-test' where id=$1",[a]),/permission denied/);
   await assert.rejects(db.query("insert into public.bloodlink_profiles(id,nickname,township_code,region_code,blood_group,consent_version) values($1,'Bad',$2,$3,'O+','v4-search-test')",[b,town.id,town.region]),/permission denied/);
   await assert.rejects(db.query("select public.bloodlink_save_profile('Donor A',$1,$2,'O+',true,null,'arbitrary-consent','DEMO-1111')",[town.id,town.region]),/Invalid consent version/);
   await db.exec('reset role');
   await assert.rejects(db.query("update public.bloodlink_profiles set consent_version='arbitrary' where id=$1",[a]),/check constraint/);
   await login(a);
  });

  await t.test('anonymous search and open use opaque public_id and reject raw auth UUIDs',async()=>{
   await db.exec("reset role;select set_config('request.jwt.claim.sub','',false);set role anon");
   const found=(await db.query('select * from public.bloodlink_search_donors()')).rows;
   assert.equal(found.length,1);
   assert.equal(found[0].id,pubA);
   assert.notEqual(found[0].id,a);
   assert.deepEqual(Object.keys(found[0]).sort(),['blood_group','id','nickname','region_code','township_code']);

   const opened=(await db.query('select * from public.bloodlink_open_donor($1)',[pubA])).rows[0];
   assert.deepEqual(Object.keys(opened).sort(),['is_owner','nickname','phone','region_code','township_code']);
   assert.equal(opened.phone,'DEMO-1111');
   assert.equal(opened.is_owner,false);

   assert.equal((await db.query('select * from public.bloodlink_open_donor($1)',[a])).rows.length,0);
   await assert.rejects(db.query('select public.bloodlink_record_donation()'),/permission denied/);
   await assert.rejects(db.query("select * from public.bloodlink_open_donor(p_id := $1)",[pubA]),/does not exist/);
   await assert.rejects(db.query("select public.bloodlink_submit_report(p_donor := $1, p_reason := 'other', p_message := 'old sig')",[pubA]),/does not exist/);

   await login(a);
   assert.equal((await db.query('select * from public.bloodlink_open_donor($1)',[pubA])).rows[0].is_owner,true);
   await login(b);
   assert.equal((await db.query('select * from public.bloodlink_open_donor($1)',[pubA])).rows[0].is_owner,false);
  });

  await t.test('server-controlled bloodlink_record_donation enforces Yangon date and locks active 90-day pause',async()=>{
   await login(b);
   await assert.rejects(db.query('select public.bloodlink_record_donation()'),/Profile not found/);

   await login(a);
   const recorded=(await db.query('select public.bloodlink_record_donation() as d')).rows[0].d;
   const serverToday=(await db.query("select (now() at time zone 'Asia/Yangon')::date as d")).rows[0].d;
   assert.equal(String(recorded),String(serverToday));
   assert.equal((await db.query('select * from public.bloodlink_search_donors()')).rows.length,0);
   assert.equal((await db.query('select * from public.bloodlink_open_donor($1)',[pubA])).rows.length,0);

   await assert.rejects(db.query('select public.bloodlink_record_donation()'),/DONATION_PAUSE_LOCKED/);
   await assert.rejects(db.query("select public.bloodlink_save_profile('Donor A',$1,$2,'O+',true,null,'v4-search-test','DEMO-1111')",[town.id,town.region]),/DONATION_PAUSE_LOCKED/);
   const older=(await db.query("select (now() at time zone 'Asia/Yangon')::date - 95 as d")).rows[0].d;
   await assert.rejects(db.query("select public.bloodlink_save_profile('Donor A',$1,$2,'O+',true,$3,'v4-search-test','DEMO-1111')",[town.id,town.region,older]),/DONATION_PAUSE_LOCKED/);

   // Editing other fields while keeping the same donation date still succeeds.
   const edited=(await db.query("select public.bloodlink_save_profile('Donor A Updated',$1,$2,'O+',true,$3,'v4-search-test','DEMO-2222') as s",[town.id,town.region,serverToday])).rows[0].s;
   assert.equal(edited.nickname,'Donor A Updated');
   assert.equal(edited.public_id,pubA);
   assert.equal((await db.query('select * from public.bloodlink_search_donors()')).rows.length,0);

   // After 90 days pass (simulated via trigger bypass as superuser), donor returns automatically.
   await db.exec('reset role');
   await db.exec('alter table public.bloodlink_profiles disable trigger bloodlink_profile_validation');
   await db.query("update public.bloodlink_profiles set last_donation_date=(now() at time zone 'Asia/Yangon')::date-90 where id=$1",[a]);
   await db.exec('alter table public.bloodlink_profiles enable trigger bloodlink_profile_validation');
   await login(a);
   assert.equal((await db.query('select * from public.bloodlink_search_donors()')).rows.length,1);
   await db.query('select public.bloodlink_record_donation()');
   await db.exec('reset role');
   await db.exec('alter table public.bloodlink_profiles disable trigger bloodlink_profile_validation');
   await db.query("update public.bloodlink_profiles set last_donation_date=null where id=$1",[a]);
   await db.exec('alter table public.bloodlink_profiles enable trigger bloodlink_profile_validation');
  });

  await t.test('deleting reporter preserves report with NULL reporter_id; admin actor_id stays NO ACTION',async()=>{
   await login(b);
   await db.query("select public.bloodlink_save_profile('Reporter B',$1,$2,'A+',true,null,'v4-search-test','DEMO-3333')",[town.id,town.region]);
   await db.query("select public.bloodlink_submit_report($1,'incorrect','Needs checking')",[pubA]);

   await login(admin);
   const reportId=(await db.query('select public.bloodlink_moderation_state() as s')).rows[0].s.reports[0].id;
   await db.query("select public.bloodlink_decide($1,'report','reject','Reviewed')",[reportId]);

   // Reporter deletion succeeds and preserves report record.
   await db.exec('reset role');
   await db.query('delete from auth.users where id=$1',[b]);
   const preserved=(await db.query('select reporter_id, status from public.bloodlink_reports where id=$1',[reportId])).rows[0];
   assert.equal(preserved.reporter_id,null);
   assert.equal(preserved.status,'reject');

   await login(admin);
   const afterState=(await db.query('select public.bloodlink_moderation_state() as s')).rows[0].s;
   assert.equal(afterState.reports[0].reporter_nickname,null);
   assert.equal(afterState.reports[0].donor_public_id,pubA);

   // Admin actor_id FK intentionally remains NO ACTION pending audit-retention decision.
   await db.exec('reset role');
   await assert.rejects(db.query('delete from auth.users where id=$1',[admin]),/foreign key constraint/);
  });
 }finally{await db.close();}
});
