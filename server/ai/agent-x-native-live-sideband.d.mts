type Outcome={kind:'closed';seconds:number|null}|{kind:'unconfirmed'};
export function armNativeLiveSideband(sessionId:string,dependencies:{connect:(sessionId:string)=>unknown;hold:(promise:Promise<Outcome>)=>void;report?:(outcome:Outcome)=>void;deadlineMs?:number;knowledgeFactory?:(send:(event:object)=>void)=>(event:object)=>void}):Promise<boolean>;
export function nativeLiveSidebandTransport(sessionId:string,apiKey:string,Socket:unknown):unknown;
