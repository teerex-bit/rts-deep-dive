export function scriptureReferenceStats():{books:number;verses:number};
export function lookupKjv(ref:{book:string;chapter:number;first:number;last:number}):{reference:string;text:string;translation:'KJV'}|null;
export function scriptureInstruction(body:unknown):{reference:string|null;kind:string;command:{type:'session.instructions.append';delegation_id:string|null;content:string}}|null;
