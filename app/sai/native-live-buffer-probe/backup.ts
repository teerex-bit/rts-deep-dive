export type TraceEntry={seconds:number;kind:string;detail:unknown};
export type BackupRow={key:string;owner:string;id:string;at:number;seq:number;mime:string;audio?:Blob;trace?:string;complete?:boolean;test?:boolean};
const endpoint='/api/agent-x/private/native-live-buffer-probe/recording';
const DB='sai-awaken-private-backup-v1';
function db():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{const s=r.result.createObjectStore('records',{keyPath:'key'});s.createIndex('owner','owner')};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function store<T>(mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest<T>):Promise<T>{const d=await db();try{return await new Promise((resolve,reject)=>{const tx=d.transaction('records',mode);const r=fn(tx.objectStore('records'));tx.oncomplete=()=>resolve(r.result);tx.onabort=tx.onerror=()=>reject(tx.error??Error('local storage failed'))})}finally{d.close()}}
const put=(r:BackupRow)=>store('readwrite',s=>s.put(r));
// Never materialize every historical audio blob just to resume one recording.
const recordingRows=(owner:string,id:string)=>store('readonly',s=>s.getAll(IDBKeyRange.bound(owner+':'+id+':',owner+':'+id+':\uffff'))) as Promise<BackupRow[]>;
async function recordingHeaders(owner:string):Promise<BackupRow[]>{
 const d=await db();try{return await new Promise((resolve,reject)=>{
  const tx=d.transaction('records','readonly'),s=tx.objectStore('records'),headers:BackupRow[]=[];
  const keys=s.index('owner').getAllKeys(owner);
  keys.onsuccess=()=>{for(const key of keys.result){if(typeof key!=='string'||!key.endsWith(':-1'))continue;const r=s.get(key);r.onsuccess=()=>{if(r.result)headers.push(r.result);};}};
  tx.oncomplete=()=>resolve(headers);tx.onabort=tx.onerror=()=>reject(tx.error??Error('local storage failed'));
 });}finally{d.close()}
}
function safeSetupReason(e:unknown):string{
 const value=e as {name?:string;status?:number;kind?:string};
 if(typeof value?.status==='number')return 'HTTP '+value.status+(value.kind?' ('+value.kind+')':'');
 return typeof value?.name==='string'&&/^[A-Za-z]{3,40}Error$/.test(value.name)?value.name:'operation failed';
}
export function backupSetupMessage(e:unknown):string|null{
 const value=e as {backupStage?:string;backupReason?:string};
 return value?.backupStage&&value.backupReason?value.backupStage+': '+value.backupReason:null;
}
export async function backupRequest(action:string,row:BackupRow,batch=false,guardToken?:string){const f=new FormData();if(guardToken)f.set('guardToken',guardToken);f.set('action',action);if(batch)f.set('batch','true');f.set('id',row.id);f.set('mime',row.mime);f.set('seq',String(Math.max(0,row.seq)));f.set('trace',row.trace??'[]');f.set('complete',String(!!row.complete));f.set('test',String(!!row.test));if(row.audio)f.set('audio',row.audio,'chunk.webm');const r=await fetch(endpoint,{method:'POST',body:f,cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok){const body=await r.json().catch(()=>({}));const kind=typeof body?.kind==='string'&&/^[a-z_]{1,40}$/.test(body.kind)?body.kind:undefined;throw Object.assign(Error('backup HTTP '+r.status),{status:r.status,kind});}return r}
export class RecordingBackup {
 readonly id=crypto.randomUUID();readonly at=Date.now();private seq=0;private local=Promise.resolve();private upload=Promise.resolve();private failed=false;private guardToken?:string;
 setGuardToken(token:string){this.guardToken=token;}
 constructor(readonly owner:string,readonly mime:string,private report:(status:string)=>void,readonly test=false){}
 private row(seq:number,fields:Partial<BackupRow>={}):BackupRow{return {key:this.owner+':'+this.id+':'+seq,owner:this.owner,id:this.id,at:this.at,seq,mime:this.mime,test:this.test,...fields}}
 async begin(){
  const row=this.row(-1);
  try{await put(row);}catch(first){try{await put(row);}catch(e){throw Object.assign(Error('Device backup initialization failed'),{backupStage:'device backup',backupReason:safeSetupReason(e)});}}
  try{await backupRequest('begin',row);}catch(e){throw Object.assign(Error('Server backup initialization failed'),{backupStage:'server backup',backupReason:safeSetupReason(e)});}
  this.report('Automatic backup ready — private server and device');
 }
 private add(row:BackupRow){this.local=this.local.then(async()=>{await put(row);if(!this.failed)this.report('Saved on device — syncing private backup');}).catch(()=>{this.failed=true;this.report('Device backup failed — keep this page open');});const local=this.local;this.upload=this.upload.then(()=>local).then(()=>this.sync())}
 chunk(audio:Blob,entries:TraceEntry[]){this.add(this.row(this.seq++,{audio,trace:JSON.stringify(entries)}))}
 finish(entries:TraceEntry[],complete:boolean){this.add(this.row(this.seq,{trace:JSON.stringify(entries),complete}))}
 async settled(){await this.upload;if(this.failed)throw Error('device backup failed')}
 async sync(){try{const all=await recordingRows(this.owner,this.id);const n=await syncRows(all,this.guardToken);if(!this.failed)this.report(n.finished?'Private server backup confirmed':`Private server backup confirmed through ${n.count} audio chunks`)}catch{this.report('Private backup pending — device copy retained; reopen this page to retry')}}
}
export async function syncRows(all:BackupRow[],guardToken?:string){const first=all.find(r=>r.seq===-1);if(!first)throw Error('no backup');const initial=await (await backupRequest('begin',first)).json();let count=Number(initial.nextSeq);const ordered=all.filter(r=>r.seq>=0).sort((a,b)=>a.seq-b.seq);let finished=false;for(const row of ordered){if(row.audio){if(row.seq<count)continue;if(row.seq!==count)throw Error('missing local chunk');const ack=await (await backupRequest('chunk',row,false,guardToken)).json();count=Number(ack.nextSeq);if(count!==row.seq+1)throw Error('invalid acknowledgement')}else{if(row.seq!==count)throw Error('missing local chunk');await backupRequest('finish',row);finished=true}}return {count,finished}}
export async function recoverLatest(owner:string,test=false,includeAudio=true){
 const headers=(await recordingHeaders(owner)).filter(r=>!!r.test===test).sort((a,b)=>b.at-a.at);
 for(const first of headers){
  const saved=(await recordingRows(owner,first.id)).sort((a,b)=>a.seq-b.seq);
  // A failed initialization can leave a zero-audio header. Preserve it but do not hide the previous recording.
  if(!saved.some(r=>r.audio?.size))continue;
  const audio=includeAudio?saved.filter(r=>r.audio).map(r=>r.audio!):[];
  const trace=saved.filter(r=>r.trace).at(-1)?.trace??'[]';return {id:first.id,audio:new Blob(audio,{type:first.mime}),trace,rows:saved};
 }
 return null;
}

export async function recoverServer(owner:string){const request:BackupRow={key:'',id:'',owner,at:0,seq:0,mime:'audio/webm'};const r=await (await backupRequest('latest',request)).json();const meta=r.recording;const parts:Blob[]=[];let seq=0;while(seq<meta.next_seq){const response=await backupRequest('read',{...request,id:meta.id,seq},true);parts.push(await response.blob());const next=Number(response.headers.get('X-Next-Sequence'));if(!Number.isInteger(next)||next<=seq)throw Error('incomplete backup read');seq=next}return {audio:new Blob(parts,{type:meta.mime}),trace:JSON.stringify(meta.live_trace,null,2),state:meta.state};}

