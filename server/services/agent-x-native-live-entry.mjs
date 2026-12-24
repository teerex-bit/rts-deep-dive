import {nativeLiveOffer} from './agent-x-native-live.mjs';
// One short, authenticated operator test: reserve five active minutes at the
// verified $0.05/min rate, while both browser and sideband request closure
// after 60 seconds. The reservation is not a guaranteed provider charge cap.
export const NATIVE_LIVE_PROOF_RESERVATION_MICROUSD=250000;
const response=(kind,status)=>Response.json({kind},{status,headers:{'cache-control':'no-store'}});
async function readBoundedJson(request){
 if(!request.body)throw Error('Missing body');
 const reader=request.body.getReader();let length=0,text='';
 const decode=new TextDecoder('utf-8',{fatal:true});
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   length+=value.byteLength;if(length>131072){await reader.cancel();throw Error('Body too large')}
   text+=decode.decode(value,{stream:true});
  }
  return JSON.parse(text+decode.decode());
 }finally{reader.releaseLock()}
}
export function createNativeLiveEntry({trustedOrigin,authorize,readExcerpt,create}){
 return async request=>{
  if(new URL(request.url).origin!==trustedOrigin||request.headers.get('origin')!==trustedOrigin)return response('forbidden',403);
  try{if(!await authorize())return response('authentication_required',401)}catch{return response('authentication_required',401)}
  let sdp;
  try{
   const body=await readBoundedJson(request);
   if(!body||typeof body!=='object'||Object.keys(body).length!==1)throw Error('Invalid body');
   sdp=nativeLiveOffer(body.sdp);
  }catch{return response('invalid_offer',400)}
  let approvedExcerpt;
  try{approvedExcerpt=await readExcerpt()}catch{return response('source_unavailable',503)}
  try{
   if(!await authorize())return response('authentication_required',401);
   const result=await create({sdp,approvedExcerpt});
   if(!await authorize())return response('authentication_required',401);
   if(typeof result?.sdp!=='string')throw Error('Missing answer');
   return Response.json({sdp:result.sdp},{status:201,headers:{'cache-control':'no-store'}});
  }catch{return response('unavailable',503)}
 };
}
