export type DemoDetails = Record<string,string|number|boolean|null|undefined>;
export function makeDemoBrowserTrace(storage:Pick<Storage,'getItem'|'setItem'|'removeItem'>,owner:string,now?:()=>number):{
 active():boolean;start():boolean;add(event:string,details?:DemoDetails):boolean;read():{version:number;startedAt:number;events:unknown[]}|null;clear():void;
};
