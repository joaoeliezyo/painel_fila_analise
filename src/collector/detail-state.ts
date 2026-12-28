import {partialDetail,type Detail,type DetailPart,type SectionState} from '../shared/domain.js';
export interface PreviousRead {detail:Detail;readAt:string|null;historyReadAt:string|null}
const parts:DetailPart[]=['process','company','requirements','history','assignments','linked'];
function copyPart(target:Detail,previous:Detail,part:DetailPart){
  if(part==='history')target.lastMovement=previous.lastMovement;
  else if(part==='assignments')target.lastAssignment=previous.lastAssignment;
  else if(part==='linked')target.linkedProtocols=previous.linkedProtocols;
  else if(part==='company')target.company=previous.company;
  else if(part==='requirements')target.requirements=previous.requirements;
}
export function fixedCacheValid(previous:PreviousRead|null,requiresVerification=false){
 return !!previous?.readAt&&previous.detail.company.state!=='unavailable'&&previous.detail.sectionStates?.company?.state!=='failed'&&(!requiresVerification||previous.detail.fixedVerified===true);
}
export function mergeRead(current:Detail,previous:PreviousRead|null,now:string,updates:boolean,requiresVerification:boolean){
 const detail={...current};const incoming=current.sectionStates;
 const trustedFixed=!requiresVerification||previous?.detail.fixedVerified===true;
 if(incoming){
  const states:Partial<Record<DetailPart,SectionState>>={...previous?.detail.sectionStates};
  if(!incoming.requirements && current.requirements.state==='unavailable')delete states.requirements;
  for(const part of parts){
   const state=incoming[part];if(!state)continue;
   if(state.state!=='failed'){states[part]={...state,readAt:now,reused:false};continue;}
   const old=previous?.detail.sectionStates?.[part];
   const fallbackAllowed=!!previous&&(part!=='company'||trustedFixed);
   if(fallbackAllowed)copyPart(detail,previous!.detail,part);
   const oldAt=old?.readAt??(part==='process'||part==='company'?previous?.readAt:previous?.historyReadAt)??null;
   states[part]={...state,readAt:fallbackAllowed?oldAt:null,reused:fallbackAllowed&&oldAt!==null};
  }
  detail.sectionStates=states;
 }
 const fixedRead=detail.company.state!=='unavailable'&&incoming?.company?.state!=='failed'&&(!requiresVerification||current.fixedVerified===true);
 const readAt=updates?previous?.readAt??null:fixedRead?now:trustedFixed?previous?.readAt??null:null;
 const historyReadAt=incoming?.history?.state==='failed'?previous?.historyReadAt??null:now;
 return {detail,readAt,historyReadAt};
}
export function failedParts(detail:Detail){return Object.entries(detail.sectionStates||{}).filter(([,state])=>state?.state==='failed') as [DetailPart,SectionState][];}
export {partialDetail};
