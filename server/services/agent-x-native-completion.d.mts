export function approvedClosing(source:{sessionKey:string;paragraphs:readonly string[]}):string;
export function recordingReachedClosing(source:{sessionKey:string;paragraphs:readonly string[]},trace:unknown):boolean;
export function approvedClosingText(source:{sessionKey:string;paragraphs:readonly string[]}):string;
export function recordingContextuallyReachedClosing(source:{sessionKey:string;paragraphs:readonly string[]},trace:unknown,judge:(input:{closing:string;delivered:string})=>Promise<unknown>):Promise<boolean>;
