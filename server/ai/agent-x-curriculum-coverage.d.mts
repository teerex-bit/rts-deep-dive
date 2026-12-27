export type CoverageSource={sessionKey:string;scriptVersion:string;paragraphs:readonly string[]};
export type CoverageResult={kind:'unavailable'}|{kind:'missing';confirmed:number;total:number;anchor:{index:number;number:number;paragraph:string};id:string;gap?:{laterIndex:number;laterNumber:number}}|{kind:'complete';confirmed:number;total:number};
export function requiredParagraphs(source:CoverageSource):{index:number;number:number;paragraph:string;id:string}[]|null;
export function orderedCoverage(source:CoverageSource,traces:unknown[]):CoverageResult;
export function formationParagraphNumber(sessionKey:string,index:number):number|null;
export function numberedSessionParagraphs(source:CoverageSource):string[]|null;
export function trackedResumeAnchor(source:CoverageSource,traces:unknown[]):{index:number;number:number;paragraph:string}|null;
