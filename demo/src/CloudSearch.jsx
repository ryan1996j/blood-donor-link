import {ReportButton} from './Moderation.jsx';
import React,{useEffect,useRef,useState} from 'react';
import {supabase,moderationEnabled} from './supabase.js';
import {groups} from './data.js';
import {regions,townships,locationName,regionName} from './locations.js';
import {searchPage,openDonor} from './donorSearch.js';

export default function CloudSearch({lang,t,client=supabase,openDonorId=null}){
 const txt=(en,my)=>lang==='my'?my:en;
 const [region,setRegion]=useState(''),[town,setTown]=useState(''),[blood,setBlood]=useState(''),[items,setItems]=useState([]),[more,setMore]=useState(false),[cursor,setCursor]=useState(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[selected,setSelected]=useState(null),[profile,setProfile]=useState(null),[profileLoading,setProfileLoading]=useState(false),[profileError,setProfileError]=useState(''),[retry,setRetry]=useState(0),[viewerId,setViewerId]=useState(null);
 const generation=useRef(0),opening=useRef(0),pending=useRef(false),requestedDonor=useRef(null);
 useEffect(()=>{
  if(!client?.auth)return;
  let active=true;
  client.auth.getSession().then(({data})=>{if(active)setViewerId(data?.session?.user?.id||null);});
  const {data:{subscription}}=client.auth.onAuthStateChange((_event,session)=>{if(active)setViewerId(session?.user?.id||null);});
  return()=>{active=false;subscription.unsubscribe();};
 },[client]);
 useEffect(()=>{
  const ticket=++generation.current;let active=true;pending.current=false;setItems([]);setCursor(null);setMore(false);setLoading(true);setError('');
  searchPage(client,{region,town,blood}).then(page=>{if(active&&ticket===generation.current){setItems(page.items);setMore(page.more);setCursor(page.cursor);}}).catch(()=>{if(active)setError('search');}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[region,town,blood,retry]);
 const loadMore=async()=>{
  if(loading||pending.current||!more)return;pending.current=true;const ticket=generation.current;setLoading(true);setError('');
  try{const page=await searchPage(client,{region,town,blood},cursor);if(ticket!==generation.current)return;setItems(old=>[...old,...page.items.filter(row=>!old.some(item=>item.id===row.id))]);setMore(page.more);setCursor(page.cursor);}catch{if(ticket===generation.current)setError('search');}finally{if(ticket===generation.current){setLoading(false);pending.current=false;}}
 };
 const showProfile=async (id,{silent=false}={})=>{
  const ticket=++opening.current;setSelected(id);if(!silent){setProfile(null);setProfileError('');setProfileLoading(true);}
  try{const row=await openDonor(client,id);if(ticket===opening.current){setProfile(row);setProfileError('');}}catch{if(ticket===opening.current&&!silent)setProfileError('profile');}finally{if(ticket===opening.current&&!silent)setProfileLoading(false);}
 };
 useEffect(()=>{if(openDonorId&&requestedDonor.current!==openDonorId){requestedDonor.current=openDonorId;showProfile(openDonorId);}},[openDonorId]);
 // Recheck availability quietly while an already opened profile is visible.
 useEffect(()=>{if(!selected)return;const refresh=()=>showProfile(selected,{silent:true});window.addEventListener('focus',refresh);const clock=setInterval(refresh,30000);return()=>{window.removeEventListener('focus',refresh);clearInterval(clock);};},[selected]);
 if(selected)return <section className="dashboard-heading"><button className="text-button !ml-0" onClick={()=>{opening.current++;setSelected(null);setProfile(null);setRetry(x=>x+1);}}>← {t.find}</button>{profileLoading?<p role="status">{txt('Loading profile…','Profile ဖွင့်နေသည်…')}</p>:profileError?<div role="alert" className="auth-error"><p>{txt('Could not load this profile. Please try again.','Profile ဖွင့်မရပါ။ ပြန်စမ်းပါ။')}</p><button className="secondary" onClick={()=>showProfile(selected)}>{txt('Retry','ပြန်စမ်းမယ်')}</button></div>:profile?<article className="dashboard-panel max-w-xl"><h1 className="!text-3xl">{profile.nickname}</h1><p>{locationName(profile.township_code,lang)} · {regionName(profile.region_code,lang)}</p><div className="opened-contact"><span>{txt('Phone number','ဖုန်းနံပါတ်')}</span><strong>{profile.phone}</strong></div><button className="call-disabled" disabled>{t.call}</button>{moderationEnabled&&viewerId!==selected&&<ReportButton className="report-button" lang={lang} donorId={selected} donorName={profile.nickname}/>}</article>:<p role="status">{t.profileUnavailable}</p>}</section>;
 return <section><div className="hero"><div><p className="eyebrow">{t.eyebrow}</p><h1>{t.title}</h1><p className="intro">{txt('Find available donors by township and blood group. No account needed to search.','မြို့နယ်နှင့် သွေးအုပ်စုအလိုက် အဆင်သင့်ရှိသော အလှူရှင်ကို ရှာပါ။ ရှာဖွေရန် အကောင့်မလိုပါ။')}</p></div></div><section className="search-panel"><h2>{t.searchTitle}</h2><div className="filter-grid location-filter"><div><label htmlFor="cloud-region">{t.regionLabel}</label><select id="cloud-region" value={region} onChange={e=>{setRegion(e.target.value);setTown('');}}><option value="">{t.allRegions}</option>{regions.map(r=><option key={r.id} value={r.id}>{lang==='my'?r.my:r.en}</option>)}</select></div><div><label htmlFor="cloud-town">{t.townLabel}</label><select id="cloud-town" disabled={!region} aria-describedby={!region?'cloud-town-help':undefined} value={town} onChange={e=>setTown(e.target.value)}><option value="">{t.allTowns}</option>{townships.filter(item=>item.region===region).map(item=><option key={item.id} value={item.id}>{locationName(item.id,lang)}</option>)}</select>{!region&&<p id="cloud-town-help" className="muted township-help">{t.regionFirst}</p>}</div><div><label htmlFor="cloud-blood">{t.bloodLabel}</label><select id="cloud-blood" value={blood} onChange={e=>setBlood(e.target.value)}><option value="">{t.allGroups}</option>{groups.map(group=><option key={group}>{group}</option>)}</select></div><button className="secondary" onClick={()=>{setRegion('');setTown('');setBlood('');setRetry(x=>x+1);}}>{t.clear}</button></div></section>
 <div className="results-heading"><h2>{txt('Available donors','သွေးလှူရန် အဆင်သင့်ရှိသူများ')}</h2><span role="status">{txt(`${items.length} donors shown`, `အလှူရှင် ${items.length} ဦး ဖော်ပြထားသည်`)}</span></div>
 {error&&<div className="auth-error" role="alert"><p>{txt('Search is unavailable. Please try again. No sample results have been substituted.','လက်ရှိ ရှာဖွေ၍မရပါ။ ပြန်စမ်းပါ။ ဒေတာအတုဖြင့် အစားမထိုးထားပါ။')}</p><button className="secondary" onClick={()=>items.length?loadMore():setRetry(x=>x+1)}>{txt('Retry','ပြန်စမ်းမယ်')}</button></div>}
 <div className="donor-grid">{items.map(d=><article className="donor-card" key={d.id}><div className="card-top"><span className="blood-badge">{d.blood_group}</span><span className="available-tag">● {txt('Available','သွေးလှူရန် အဆင်သင့်ရှိသည်')}</span></div><h3>{d.nickname}</h3><p className="donor-town">{locationName(d.township_code,lang)} · {regionName(d.region_code,lang)}</p><button className="secondary full" onClick={()=>showProfile(d.id)}>{t.viewProfile}</button></article>)}</div>
 {loading&&<p role="status">{txt('Loading donors…','အလှူရှင်များ ရှာနေသည်…')}</p>}{!loading&&!error&&!items.length&&<div className="empty"><h3>{txt('No matching donors','ကိုက်ညီသော အလှူရှင် မတွေ့ပါ')}</h3><p>{txt('Try another blood group or a wider location. Only donors who opted in and are available appear here.','အခြားသွေးအုပ်စု သို့မဟုတ် ပိုမိုကျယ်ပြန့်သော နေရာကို ရွေးကြည့်ပါ။ သဘောတူထားပြီး အဆင်သင့်ရှိသူများသာ ပေါ်ပါမည်။')}</p>{town&&<button className="secondary" onClick={()=>setTown('')}>{t.expandTownships}</button>}</div>}{more&&<div className="load-more-panel"><button className="secondary" disabled={loading} onClick={loadMore}>{txt('Load more donors','နောက်ထပ် အလှူရှင်များ ကြည့်မယ်')}</button></div>}<p className="clinical">{t.clinical}</p></section>;
}
