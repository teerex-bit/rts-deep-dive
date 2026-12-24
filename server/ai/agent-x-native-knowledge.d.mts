type Source={paragraphs:readonly string[]};
type Section=Source&{sessionKey:string};
type Index={opening:string[];entries:{label:string;text:string;words:Set<string>}[]};
export function nativeKnowledgeIndex(input:{governance:Record<'standard'|'knowledge'|'alignment',Source>;sections:readonly Section[];introduction:readonly {text:string}[]}):Index;
export function retrieveNativeKnowledge(index:Index,query:string):{label:string;text:string}[];
export function createNativeKnowledgeConversation(index:Index,options:{send:(event:object)=>void}):(event:object)=>void;
