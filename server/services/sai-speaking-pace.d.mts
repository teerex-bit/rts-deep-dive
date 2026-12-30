import type {Pool} from 'pg';
export function validateSpeakingPace(value:unknown):number;
export function speakingPaceInstruction(value:unknown):string;
export function readSpeakingPace(database:Pool,actor:string):Promise<number>;
export function saveSpeakingPace(database:Pool,actor:string,value:unknown):Promise<number>;
