import EmailCheckNotice from './EmailCheckNotice.jsx';
import {ModerationPanel} from './Moderation.jsx';
import PasswordInput from './PasswordInput.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {supabase,publicSearchEnabled,moderationEnabled} from './supabase.js';
import {groups} from './data.js';
import ProfileSaveSuccess from './ProfileSaveSuccess.jsx';
import ProfileInfo from './ProfileInfo.jsx';
import {saveProfile} from './saveProfile.js';
import AccessibleDialog from './AccessibleDialog.jsx';

const empty={nickname:'',phone:'DEMO-1234',blood_group:'',township_code:'',region_code:'',manual_available:true,last_donation_date:null};
import {yangonToday,returnDate} from './profileDates.js';

export default function LiveAccount({lang,t,LocationFields,DonationHistory,initialMode='login',initialError='',onSession,onRecovered,onHome}){
 const txt=(en,my)=>lang==='my'?my:en;
 const [session,setSession]=useState(null),[loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[exists,setExists]=useState(false),[draft,setDraft]=useState(empty),[mode,setMode]=useState(initialMode),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(initialError),[message,setMessage]=useState(''),[version,setVersion]=useState(0),[saved,setSaved]=useState(null),[editing,setEditing]=useState(false);
 const [emailNotice,setEmailNotice]=useState(null),[donationWarning,setDonationWarning]=useState(false),[deleteWarning,setDeleteWarning]=useState(false),[authFieldErrors,setAuthFieldErrors]=useState({});
 const owner=useRef(null),request=useRef(0);
 useEffect(()=>{
  const {data:{subscription}}=supabase.auth.onAuthStateChange((event,next)=>{
   owner.current=next?.user.id||null;setSession(next);onSession(Boolean(next));setLoading(false);
   if(event==='PASSWORD_RECOVERY')setMode('reset');
   if(!next){setSaved(null);setDraft(empty);setExists(false);setLoaded(false);}
  });
  return()=>subscription.unsubscribe();
 },[]);
 const id=session?.user.id;
 useEffect(()=>{
  if(!id)return;
  const ticket=++request.current;let active=true;setLoaded(false);setError('');
  (async()=>{try{
   const [profile,contact]=await Promise.all([supabase.from('bloodlink_profiles').select('*').eq('id',id).maybeSingle(),supabase.from('bloodlink_contacts').select('phone').eq('profile_id',id).maybeSingle()]);
   if(profile.error)throw profile.error;if(contact.error)throw contact.error;
   if(active&&ticket===request.current){setExists(Boolean(profile.data));setDraft({...empty,...profile.data,phone:contact.data?.phone||'DEMO-1234'});setLoaded(true);}
  }catch(e){if(active)setError(e.message);}})();
  return()=>{active=false;};
 },[id,version]);
 const run=async work=>{if(busy)return;setBusy(true);setError('');setMessage('');setEmailNotice(null);try{await work();}catch(e){setError(e.message||txt('Could not connect. Try again.','ချိတ်ဆက်မရပါ။ ပြန်စမ်းပါ။'));}finally{setBusy(false);}};
 const redirect=window.location.origin+'/';
 const change=next=>{setEmailNotice(null);setAuthFieldErrors({});setMode(next);setError('');setMessage('');setPassword('');setConfirm('');};
 const auth=e=>{e.preventDefault();if(mode==='login'||mode==='signup'){const next={};if(!email.trim())next.email=txt('Enter your email address.','အီးမေးလ်လိပ်စာ ဖြည့်ပါ။');else if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))next.email=txt('Enter a valid email address.','မှန်ကန်သော အီးမေးလ်လိပ်စာ ဖြည့်ပါ။');if(!password)next.password=txt('Enter your password.','စကားဝှက် ဖြည့်ပါ။');else if(mode==='signup'&&password.length<8)next.password=txt('Use at least 8 characters.','အနည်းဆုံး ၈ လုံး သုံးပါ။');if(mode==='signup'&&!confirm)next.confirm=txt('Confirm your password.','စကားဝှက် ပြန်ဖြည့်ပါ။');if(Object.keys(next).length){setAuthFieldErrors(next);return;}}setAuthFieldErrors({});run(async()=>{
  const address=email.trim();let result;
  if(mode==='forgot'){
   result=await supabase.auth.resetPasswordForEmail(address,{redirectTo:redirect});
  }else{
   if((mode==='signup'||mode==='reset')&&password!==confirm)throw Error(txt('Passwords do not match.','စကားဝှက်နှစ်ခု မတူပါ။'));
   if(mode==='signup')result=await supabase.auth.signUp({email:address,password,options:{emailRedirectTo:redirect}});
   else if(mode==='reset')result=await supabase.auth.updateUser({password});
   else result=await supabase.auth.signInWithPassword({email:address,password});
  }
  if(result.error)throw result.error;
  setPassword('');setConfirm('');
  if(mode==='reset'){onRecovered();setMode('login');setMessage(txt('Password updated.','စကားဝှက် ပြောင်းပြီးပါပြီ။'));}
  else if(mode==='signup')setEmailNotice({kind:'signup',email:address});
  else if(mode==='forgot')setEmailNotice({kind:'forgot',email:address});
 });};
 const save=e=>{e.preventDefault();const form=new FormData(e.currentTarget);run(async()=>{
  if(!id||owner.current!==id)throw Error('Please log in again.');
  const last=form.get('donatedBefore')==='yes'?String(form.get('donationDate')||''):null;
  if(last&&last>yangonToday())throw Error(txt('Donation date cannot be in the future.','အနာဂတ်ရက်ကို မရွေးပါနှင့်။'));
  const payload={id,nickname:draft.nickname.trim(),township_code:String(form.get('town')),region_code:String(form.get('region')),blood_group:draft.blood_group,manual_available:draft.manual_available,last_donation_date:last,consent_version:publicSearchEnabled?'v4-search-test':'v4-test'};
  const savedProfile=await saveProfile(supabase,payload,draft.phone);
  if(owner.current!==id)return;
  setDraft({...empty,...savedProfile});setExists(true);setLoaded(true);
  setEditing(false);setSaved({created:!exists,nickname:savedProfile.nickname});
 });};
 const logout=()=>run(async()=>{const {error}=await supabase.auth.signOut();if(error)throw error;change('login');});
 const remove=()=>setDeleteWarning(true);
 const confirmRemove=()=>{setDeleteWarning(false);run(async()=>{const result=await supabase.from('bloodlink_profiles').delete().eq('id',id).select('id');if(result.error)throw result.error;if(!result.data.length)throw Error('Profile was not deleted. Reload and try again.');setVersion(v=>v+1);setMessage(txt('Profile deleted. Your login account remains.','Profile ဖျက်ပြီးပါပြီ။ Login အကောင့် ကျန်ရှိပါသည်။'));});};
 const donate=()=>setDonationWarning(true);
 const confirmDonation=()=>{setDonationWarning(false);run(async()=>{const result=await supabase.from('bloodlink_profiles').update({last_donation_date:yangonToday()}).eq('id',id).select().single();if(result.error)throw result.error;setVersion(v=>v+1);setMessage(txt('Donation recorded. Your profile will be hidden from donor search for 90 days. Your profile and login remain saved.','သွေးလှူရက်ကို မှတ်တမ်းတင်ပြီးပါပြီ။ သင့် profile ကို ရက် ၉၀ အလှူရှင်ရှာဖွေမှုမှ ဖျောက်ထားမည်။ Profile နှင့် login ကို ဆက်လက်သိမ်းထားပါမည်။'));});};
 const resume=returnDate(draft.last_donation_date),paused=resume&&resume.getTime()>Date.now();
 const title=mode==='signup'?txt('Create an account','အကောင့်ဖွင့်မယ်'):mode==='forgot'?txt('Reset password by email','အီးမေးလ်ဖြင့် စကားဝှက် ပြန်သတ်မှတ်မယ်'):mode==='reset'?txt('Set a new password','စကားဝှက်အသစ် သတ်မှတ်မယ်'):txt('Log in','Login ဝင်မယ်');
 return <section className="dashboard-heading"><h1>{session&&mode!=='reset'?t.myProfile:title}</h1><p className="intro">{publicSearchEnabled?txt('Use a nickname and a DEMO phone number. When you opt in and are available, your profile can appear in search. Email is never displayed.','နာမည်ပြောင်နှင့် DEMO ဖုန်းနံပါတ်သာ သုံးပါ။ သဘောတူထားပြီး အဆင်သင့်ရှိပါက ရှာဖွေမှုတွင် ပါဝင်နိုင်ပါသည်။ အီးမေးလ်ကို မပြပါ။'):txt('Test stage: real email login and private cloud profile saving. Use a nickname and a DEMO phone number. Search results are still fictional.','စမ်းသပ်အဆင့် — အီးမေးလ်အစစ်ဖြင့် Login ဝင်ပြီး profile ကို သိမ်းနိုင်ပါပြီ။ နာမည်ပြောင်နှင့် DEMO ဖုန်းနံပါတ်သာ သုံးပါ။ ရှာဖွေရလဒ်များက အတုများသာ ဖြစ်သည်။')}</p>
 {error&&<p role="alert" className="auth-error">{error}</p>}{message&&<p role="status" className="auth-message">{message}</p>}
 {emailNotice&&<EmailCheckNotice {...emailNotice} lang={lang}/>}
 {loading?<p role="status">{txt('Loading account…','အကောင့် ဖွင့်နေသည်…')}</p>:!session||mode==='reset'?<form className="dashboard-panel max-w-xl create-form" onSubmit={auth} noValidate={mode==='login'||mode==='signup'}><fieldset disabled={busy} className="border-0 p-0 m-0 min-w-0">
  {mode!=='reset'&&<><label htmlFor="live-email">Email</label><input id="live-email" type="email" required autoComplete="email" value={email} aria-invalid={Boolean(authFieldErrors.email)} aria-describedby={authFieldErrors.email?'live-email-error':undefined} onChange={e=>{setEmail(e.target.value);if(authFieldErrors.email)setAuthFieldErrors(old=>({...old,email:''}));}}/>{authFieldErrors.email&&<p className="auth-field-error" id="live-email-error" role="alert">{authFieldErrors.email}</p>}</>}
  {mode!=='forgot'&&<><label htmlFor="live-password">{txt('Password','စကားဝှက်')}</label><PasswordInput lang={lang} id="live-password" required minLength={8} autoComplete={mode==='login'?'current-password':'new-password'} value={password} aria-invalid={Boolean(authFieldErrors.password)} aria-describedby={authFieldErrors.password?'live-password-error':undefined} onChange={e=>{setPassword(e.target.value);if(authFieldErrors.password)setAuthFieldErrors(old=>({...old,password:''}));}}/>{authFieldErrors.password&&<p className="auth-field-error" id="live-password-error" role="alert">{authFieldErrors.password}</p>}<p className="muted">{txt('Use at least 8 characters. Do not use the old demo password.','အနည်းဆုံး ၈ လုံး သုံးပါ။ Demo စကားဝှက်ဟောင်းကို မသုံးပါနှင့်။')}</p>{mode!=='login'&&<><label htmlFor="live-confirm">{txt('Confirm password','စကားဝှက် ပြန်ဖြည့်ပါ')}</label><PasswordInput lang={lang} id="live-confirm" required minLength={8} autoComplete="new-password" value={confirm} aria-invalid={Boolean(authFieldErrors.confirm)} aria-describedby={authFieldErrors.confirm?'live-confirm-error':undefined} onChange={e=>{setConfirm(e.target.value);if(authFieldErrors.confirm)setAuthFieldErrors(old=>({...old,confirm:''}));}}/>{authFieldErrors.confirm&&<p className="auth-field-error" id="live-confirm-error" role="alert">{authFieldErrors.confirm}</p>}</>}</>}
 {mode==='signup'&&<p className="auth-form-guide">{txt('Use an email you can open. After signing up, check your inbox to confirm your account.','သင်ဖွင့်ကြည့်နိုင်သော အီးမေးလ်ကို သုံးပါ။ အကောင့်ဖွင့်ပြီးပါက Inbox ထဲက လင့်ခ်ဖြင့် အတည်ပြုပါ။')}</p>}{mode==='forgot'&&<p className="auth-form-guide">{txt('Enter the email you used to sign up. Then check your inbox for the next steps.','အကောင့်ဖွင့်စဉ် သုံးခဲ့သော အီးမေးလ်ကို ဖြည့်ပါ။ ထို့နောက် ဆက်လုပ်ရန် အဆင့်များကို Inbox တွင် စစ်ပါ။')}</p>}
 <button className="primary full">{busy?txt('Please wait…','ခဏစောင့်ပါ…'):title}</button><div className="auth-links">{mode==='login'?<><button type="button" className="text-button" onClick={()=>change('signup')}>{txt('Create account','အကောင့်ဖွင့်မယ်')}</button><button type="button" className="text-button" onClick={()=>change('forgot')}>{txt('Forgot password?','စကားဝှက်မေ့နေသလား')}</button></>:<button type="button" className="text-button" onClick={()=>session?logout():change('login')}>{txt('Back to login','Login သို့ပြန်မယ်')}</button>}</div></fieldset></form>:<>
 <button className="secondary" disabled={busy} onClick={logout}>{t.logout}</button>{moderationEnabled&&<ModerationPanel key={id} lang={lang}/>}
 {!loaded?<><p>{txt('Loading your saved profile…','Profile ဖွင့်နေသည်…')}</p><button className="secondary" onClick={()=>setVersion(v=>v+1)}>{txt('Retry','ပြန်စမ်းမယ်')}</button></>:<form className="dashboard-panel max-w-xl create-form" onSubmit={save}><fieldset disabled={busy} className="border-0 p-0 m-0 min-w-0"><h2>{exists?t.myProfile:t.createNav}</h2>
{exists&&!editing?<ProfileInfo lang={lang} nickname={draft.nickname} phone={draft.phone} blood={draft.blood_group} town={draft.township_code} lastDonation={draft.last_donation_date} visible={draft.manual_available} onEdit={()=>setEditing(true)}/>:<>
 <label htmlFor="live-nickname">{t.aliasLabel}</label><input id="live-nickname" required maxLength={50} value={draft.nickname} onChange={e=>setDraft({...draft,nickname:e.target.value})}/>
 <label htmlFor="live-phone">{t.phoneLabel}</label><input id="live-phone" required pattern="DEMO-[0-9]{4,8}" maxLength={13} value={draft.phone} onChange={e=>setDraft({...draft,phone:e.target.value})}/><p className="muted">{t.phoneHelp}</p>
 <LocationFields key={`${id}-${version}`} t={t} lang={lang} prefix="live" initialTown={draft.township_code}/>
 <label htmlFor="live-blood">{t.bloodLabel}</label><select id="live-blood" required value={draft.blood_group} onChange={e=>setDraft({...draft,blood_group:e.target.value})}><option value="">{t.chooseBlood}</option>{groups.map(group=><option key={group}>{group}</option>)}</select>
 <DonationHistory key={`${id}-${version}`} t={t} lang={lang} prefix="live" initial={draft.last_donation_date?draft.last_donation_date+'T12:00:00+06:30':null} now={Date.now()}/>
 <section className="availability-section" aria-labelledby="live-availability-title"><div className="availability-heading"><div><h2 id="live-availability-title">{t.visibilityTitle}</h2><p>{t.visibilityHelp}</p></div></div><div className="visibility-control"><span id="live-availability">{t.searchVisibility}</span><button type="button" role="switch" aria-labelledby="live-availability" aria-checked={draft.manual_available} className="visibility-switch" data-on={draft.manual_available} onClick={()=>setDraft({...draft,manual_available:!draft.manual_available})}><span/></button></div><div className="availability-confirmation" role="note"><strong>{txt('Before saving','မသိမ်းမီ သိထားရန်')}</strong><p>{txt('Press “Save changes” below to save this availability choice. If your last donation was less than 90 days ago, your profile will remain hidden from search during that rest period.','အဆင်သင့်ရှိမှု ရွေးချယ်ချက်ကို သိမ်းရန် အောက်ပါ “ပြင်ဆင်ချက်များ သိမ်းမယ်” ကို နှိပ်ပါ။ နောက်ဆုံးသွေးလှူခဲ့သည်မှာ ရက် ၉၀ မပြည့်သေးပါက အနားယူကာလအတွင်း profile ကို ရှာဖွေမှုမှ ဖျောက်ထားမည်။')}</p></div></section>
 {paused&&<p className="pause-notice">{t.pauseAccountSafe} {t.returnDate}: {new Intl.DateTimeFormat(lang==='my'?'my-MM':'en-GB',{dateStyle:'medium',timeZone:'Asia/Yangon'}).format(resume)}</p>}
 {(!exists||(publicSearchEnabled&&draft.consent_version!=='v4-search-test'))&&<div className="profile-consent"><div className="profile-consent-heading"><h3>{txt('Before you save','မသိမ်းမီ အတည်ပြုပါ')}</h3><span>{txt('Required','ဖြည့်ရန်လိုအပ်သည်')}</span></div><label className="profile-consent-option" htmlFor="profile-consent"><input id="profile-consent" name="profileConsent" type="checkbox" required aria-describedby="profile-consent-help"/><span className="profile-consent-copy"><strong>{publicSearchEnabled?txt('I agree to appear in donor search when available','အဆင်သင့်ဖြစ်ချိန်တွင် အလှူရှင်ရှာဖွေမှု၌ ပါဝင်ရန် သဘောတူပါသည်'):txt('I agree to save my test profile','စမ်းသပ် profile ကို သိမ်းရန် သဘောတူပါသည်')}</strong><span id="profile-consent-help">{publicSearchEnabled?txt('Search shows your nickname, township and blood group. Opening your profile reveals your DEMO phone number. Your email is never shown.','ရှာဖွေမှုတွင် နာမည်ပြောင်၊ မြို့နယ်နှင့် သွေးအုပ်စုကို ပြမည်။ Profile ဖွင့်မှ DEMO ဖုန်းနံပါတ်ပြမည်။ အီးမေးလ်ကို မပြပါ။'):txt('BloodLink will store your donor profile and demo contact. Use a nickname and a DEMO phone number.','BloodLink တွင် သင့်အလှူရှင် profile နှင့် ဖုန်းအတုကို သိမ်းမည်။ နာမည်ပြောင်နှင့် DEMO ဖုန်းနံပါတ်ကိုသာ သုံးပါ။')}</span></span></label></div>}
 <button className="primary full">{busy?txt('Saving…','သိမ်းနေသည်…'):exists?txt('Save changes','ပြင်ဆင်ချက်များ သိမ်းမယ်'):txt('Save profile','Profile သိမ်းမယ်')}</button>
 </>}{exists&&<><button type="button" className="secondary full mt-3" disabled={Boolean(paused)} onClick={donate}>{t.donated}</button><button type="button" className="danger full mt-3" onClick={remove}>{t.deleteButton}</button><p className="muted">{txt('Deletes your donor profile and contact, not your email login account.','Donor profile နှင့် contact ကိုသာ ဖျက်မည်။ Email login အကောင့် မဖျက်ပါ။')}</p></>}
 </fieldset></form>}</>}
  <ProfileSaveSuccess saved={saved} lang={lang} publicSearch={publicSearchEnabled} onDone={()=>{setSaved(null);onHome();}} onClose={()=>setSaved(null)} onView={()=>{setSaved(null);setEditing(false);}}/>
  <AccessibleDialog open={donationWarning} onClose={()=>setDonationWarning(false)} className="donation-warning-toast" role="alertdialog" labelledBy="donation-warning-title" describedBy="donation-warning-body"><span className="donation-warning-icon" aria-hidden="true">!</span><div className="donation-warning-content"><strong id="donation-warning-title">{txt('90-day rest period','ရက် ၉၀ အနားယူကာလ')}</strong><p id="donation-warning-body">{txt('Confirming records today as your donation date. Your profile will be hidden from donor search for 90 days, but your profile and login will remain saved.','အတည်ပြုပါက ယနေ့ကို သွေးလှူသည့်ရက်အဖြစ် မှတ်တမ်းတင်မည်။ သင့် profile ကို ရက် ၉၀ အလှူရှင်ရှာဖွေမှုမှ ဖျောက်ထားမည်ဖြစ်ပြီး profile နှင့် login ကို ဆက်လက်သိမ်းထားမည်။')}</p><div className="donation-warning-actions"><button type="button" className="secondary" autoFocus onClick={()=>setDonationWarning(false)}>{txt('Cancel','မလုပ်တော့ပါ')}</button><button type="button" className="primary" disabled={busy} onClick={confirmDonation}>{busy?txt('Please wait…','ခဏစောင့်ပါ…'):txt('Confirm donation','သွေးလှူမှု အတည်ပြုမယ်')}</button></div></div></AccessibleDialog>
  <AccessibleDialog open={deleteWarning} onClose={()=>setDeleteWarning(false)} className="delete-warning-toast" role="alertdialog" labelledBy="delete-warning-title" describedBy="delete-warning-body"><span className="donation-warning-icon" aria-hidden="true">!</span><div className="donation-warning-content"><strong id="delete-warning-title">{txt('Delete donor profile?','အလှူရှင် profile ကို ဖျက်မလား။')}</strong><p id="delete-warning-body">{txt('This will permanently delete your donor profile and contact details. Your email login account will remain.','သင့်အလှူရှင် profile နှင့် ဆက်သွယ်ရန်အချက်အလက်များကို အပြီးဖျက်မည်။ Email login အကောင့်ကို ဆက်ထားမည်။')}</p><div className="donation-warning-actions"><button type="button" className="secondary" autoFocus onClick={()=>setDeleteWarning(false)}>{txt('Cancel','မလုပ်တော့ပါ')}</button><button type="button" className="danger" disabled={busy} onClick={confirmRemove}>{txt('Delete profile','Profile ဖျက်မယ်')}</button></div></div></AccessibleDialog>
 </section>;
}
