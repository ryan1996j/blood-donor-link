import {seed,available} from './data.js';
import {migrateLocations} from './locations.js';
export const previewAccounts=[
 {id:'preview-admin',email:'admin@example.test',role:'admin'},
 {id:'demo-01',email:'donor@example.test',role:'donor'},
 {id:'demo-02',email:'donor2@example.test',role:'donor'}
];
export function adminFlowSeed(){const donors=migrateLocations(seed()).map((d,i)=>({...d,phone:`DEMO-${String(i+1).padStart(4,'0')}`,suspended:i===0}));const reportedAt=Date.now()-2*86400000;return {donors,reports:[{id:'demo-report-001',reporterId:'demo-02',donorId:'demo-01',reason:'incorrect',message:'Township may be out of date. Please verify this listing.',status:'reviewed',decision:'suspend',decisionMessage:'The listed township could not be verified, so the profile was temporarily removed while the donor reviews the information.',at:reportedAt},{id:'demo-report-002',reporterId:'demo-03',donorId:'demo-04',reason:'unreachable',message:'The demo contact did not work when I checked.',status:'open',at:Date.now()-86400000}],history:[],notices:[],reviews:[{id:'demo-review-001',donorId:'demo-01',message:'I have updated my township details. Please review my profile and restore it.',status:'pending',at:Date.now()-3600000}]};}
export const listedDonor=(d,now=Date.now())=>Boolean(d&&!d.suspended&&available(d,now));
export function reportInPreview(state,{id,reporterId=null,donorId,reason,message},now=Date.now()){
 if(!listedDonor(state.donors.find(d=>d.id===donorId),now))throw Error('Profile unavailable');
 if(!['incorrect','unreachable','abuse','other'].includes(reason)||typeof message!=='string'||message.trim().length<3||message.trim().length>500)throw Error('Enter a reason and a message (3–500 characters).');
 return {...state,reports:[{id,reporterId,donorId,reason,message:message.trim(),status:'open',at:now},...state.reports]};
}
export function decideInPreview(state,actor,{id,reportId,action,message},now=Date.now()){
 if(actor?.role!=='admin')throw Error('Admin access required');
 if(!['keep','suspend','restore'].includes(action)||typeof message!=='string'||message.trim().length<3||message.trim().length>300)throw Error('Explain the decision (3–300 characters).');
 const report=state.reports.find(r=>r.id===reportId);
 if(!report)throw Error('Report not found');
 if(report.status!=='open'&&action!=='restore')throw Error('This report has already been reviewed');
 const donor=state.donors.find(d=>d.id===report.donorId);if(!donor)throw Error('Profile unavailable');
 if(action==='restore'&&!donor.suspended)throw Error('Profile is not suspended');
 const notice={id,donorId:donor.id,action,message:message.trim(),at:now};
 return {...state,donors:state.donors.map(d=>d.id===donor.id&&action!=='keep'?{...d,suspended:action==='suspend'}:d),reports:state.reports.map(r=>r.id===reportId?{...r,status:action==='restore'?'restored':'reviewed',decision:action,decisionMessage:message.trim()}:r),history:[{...notice,actor:actor.id,reportId},...state.history],notices:[notice,...state.notices]};
}

export function requestReviewInPreview(state,actor,{id,message},now=Date.now()){
 const donor=state.donors.find(d=>d.id===actor?.id);
 if(!donor?.suspended)throw Error('Only the suspended profile owner can request review');
 if(typeof message!=='string'||message.trim().length<3||message.trim().length>500)throw Error('Explain your request (3–500 characters).');
 if(state.reviews.some(r=>r.donorId===donor.id&&r.status==='pending'))throw Error('A review request is already pending');
 return {...state,reviews:[{id,donorId:donor.id,message:message.trim(),status:'pending',at:now},...state.reviews]};
}
export function reviewInPreview(state,actor,{id,reviewId,action,message},now=Date.now()){
 if(actor?.role!=='admin')throw Error('Admin access required');
 const review=state.reviews.find(r=>r.id===reviewId);
 if(!review||review.status!=='pending')throw Error('Pending review not found');
 if(!['restore','suspend'].includes(action)||typeof message!=='string'||message.trim().length<3||message.trim().length>300)throw Error('Explain the decision (3–300 characters).');
 const notice={id,donorId:review.donorId,action,message:message.trim(),at:now};
 return {...state,donors:state.donors.map(d=>d.id===review.donorId?{...d,suspended:action==='suspend'}:d),reviews:state.reviews.map(r=>r.id===reviewId?{...r,status:'reviewed',decision:action,decisionMessage:message.trim()}:r),history:[{...notice,actor:actor.id,reviewId},...state.history],notices:[notice,...state.notices]};
}
