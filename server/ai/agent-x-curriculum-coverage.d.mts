export type CoverageSource={sessionKey:string;scriptVersion:string;paragraphs:readonly string[]};
export type CoverageResult={kind:'unavailable'}|{kind:'missing';confirmed:number;total:number;anchor:{index:number;paragraph:string};id:string;gap?:{laterIndex:number}}|{kind:'complete';confirmed:number;total:number};
export function requiredParagraphs(source:CoverageSource):{index:number;paragraph:string;id:string}[]|null;
export function orderedCoverage(source:CoverageSource,traces:unknown[]):CoverageResult;
