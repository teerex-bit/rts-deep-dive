import type {SaiHistoryItem} from '../data/history-repository';
export function nativeHistoryContext(items:readonly SaiHistoryItem[]):string;
export function participantTurnCandidates(trace:unknown):string[];
export function exactDiscoveryCandidates(turns:string[],proposed:unknown):string[];
