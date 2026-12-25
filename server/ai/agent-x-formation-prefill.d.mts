import type {BufferCommand} from './agent-x-native-live-buffer.mjs';
export function formationPrefill(key:string,paragraphs:readonly string[],practiceAfter:string):BufferCommand[];
export function formationRecoveryInstruction(key:string,nextKey:string|null,practiceAfter:string):string;
