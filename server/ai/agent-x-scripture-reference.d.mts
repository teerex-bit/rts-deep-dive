type Translation='BSB'|'KJV';
type Reference={book:string;chapter:number;first:number;last:number};
type Command={type:'session.instructions.append'|'session.thinking.append';delegation_id:string|null;content:string};
export function scriptureReferenceStats(translation?:Translation):{books:number;verses:number;blank:number}|null;
export function lookupScripture(ref:Reference,translation?:Translation):{reference:string;text:string;translation:Translation}|null;
export function lookupKjv(ref:Reference):{reference:string;text:string;translation:Translation}|null;
export function lookupStory(input:string,guide:string,approved:string,translation?:Translation):{reference:string;fullReference:string;translation:Translation;rows:{c:number;v:number;text:string}[];partial:boolean}|null;
export function scriptureInstruction(body:unknown,approved?:string):{reference:string|null;translation:Translation|null;kind:string;command:Command;commands:Command[]}|null;
