export function nativeLiveReservationMicrousd(raw:string|undefined):number|null;
export function createNativeLiveEntry(dependencies:{trustedOrigin:string;authorize:()=>Promise<boolean>;readExcerpt:()=>Promise<string>;create:(input:{sdp:string;approvedExcerpt:string})=>Promise<{sdp:string;sessionId:string}>}):(request:Request)=>Promise<Response>;
