export const NATIVE_LIVE_PROOF_RESERVATION_MICROUSD:250000;
export function createNativeLiveEntry(dependencies:{trustedOrigin:string;authorize:()=>Promise<boolean>;readExcerpt:()=>Promise<string>;create:(input:{sdp:string;approvedExcerpt:string})=>Promise<{sdp:string;sessionId:string}>}):(request:Request)=>Promise<Response>;
