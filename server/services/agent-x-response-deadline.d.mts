export const RESPONSE_TIMEOUT_MS:number;
export const RECOVERY_MESSAGE:string;
export const RECOVERY_INSTRUCTION:string;
export function createResponseDeadline():{input(delta:string,now:number):void;output(delta:string):boolean;check(now:number):boolean;retry(now:number):void;reset():void};
