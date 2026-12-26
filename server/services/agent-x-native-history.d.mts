import type {SaiHistoryItem} from '../data/history-repository';
export function nativeHistoryContext(items:readonly SaiHistoryItem[]):string;
export function participantTurnCandidates(trace:unknown):string[];
export function exactDiscoveryCandidates(turns:string[],proposed:unknown):string[];

export const HISTORY_BOUNDARY:string;
export function historyReleaseReady(trace:unknown,lesson:string):boolean;
export function historyPackets(items:readonly SaiHistoryItem[]):{type:'session.thinking.append';delegation_id:null;content:string}[];
export function createHistoryRelease():{observe(e:unknown):void;markReady():void;take():boolean;settle(result:string):void};
