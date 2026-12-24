// Explicit participant opt-in; same-tab, owner-scoped, never transmitted automatically.
// The participant chooses when to download or clear this limited test evidence.
export function makeDemoBrowserTrace(storage,owner,now=()=>Date.now()){
  const key='sai-demo-trace-v1:'+owner;
  const read=()=>{try{const data=JSON.parse(storage.getItem(key)??'null');return data?.version===1&&Array.isArray(data.events)?data:null;}catch{return null;}};
  const write=data=>{try{storage.setItem(key,JSON.stringify(data));return true;}catch{return false;}};
  return {
    active(){return read()!==null;},
    start(){return read()!==null||write({version:1,startedAt:now(),events:[]});},
    add(event,details={}){
      const data=read();if(!data)return false;
      if(data.events.length>=3000)return false;
      data.events.push({event,at:now(),details});
      return write(data);
    },
    read,clear(){try{storage.removeItem(key);}catch{}}
  };
}
