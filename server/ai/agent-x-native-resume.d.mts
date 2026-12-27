export function recoverResumeParagraph(paragraphs:readonly string[],lesson:string,traces:unknown[]):{index:number;paragraph:string}|null;
export function resumeInstruction(anchor:{index:number;paragraph:string}|null,returning:boolean):string;

export type CurriculumCursor={kind:'curriculum_cursor';detail:{lesson:string;scriptVersion:string;index:number}};
export function currentCurriculumCursor(paragraphs:readonly string[],lesson:string,scriptVersion:string,trace:unknown):CurriculumCursor|null;
export function storedCurriculumAnchor(paragraphs:readonly string[],lesson:string,scriptVersion:string,traces:unknown[]):{index:number;paragraph:string}|null;
export function releaseCurriculumInstruction(base:string,anchor:{index:number;number?:number;paragraph:string}|null,returning:boolean):string;
