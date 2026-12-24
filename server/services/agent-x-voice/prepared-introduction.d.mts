type IntroSource=Readonly<{sessionKey:string;scriptVersion:string;paragraphs:readonly string[]}>;
export type PreparedIntroKey=Readonly<{scriptVersion:string;voice:'vesper';model:'gpt-live-1.1';textHash:string}>;
export type PreparedIntroRow=PreparedIntroKey&Readonly<{verified:true;audioHash:string;bytes:Uint8Array}>;
export function introSpokenText(source:IntroSource):string|null;
export function createPreparedIntroductionAudio(source:IntroSource,splitChunks:(text:string)=>readonly string[],readVerified:(key:PreparedIntroKey)=>Promise<PreparedIntroRow|null>):(text:string)=>Promise<{kind:'success';verified:true;transcript:string;bytes:Uint8Array}|null>;
export function preparedIntroductionCatalog(source:IntroSource,splitChunks:(text:string)=>readonly string[]):Array<PreparedIntroKey&{text:string}>;
export function preparedIntroductionOpening(source:IntroSource,splitChunks:(text:string)=>readonly string[],mode:string,listHashes:()=>Promise<readonly string[]>):Promise<string|null>;
type PreparationResult={kind:'ready'|'prepared';total:number;remaining:number}|{kind:'unavailable'|'authentication_required'|'budget_blocked'|'accounting_error'|'voice_unavailable'};
type Usage=Readonly<Record<string,number>>;
export function prepareNextIntroductionClip(options:{source:IntroSource;splitChunks:(text:string)=>readonly string[];listHashes:()=>Promise<readonly string[]>;authorize:()=>Promise<boolean>;reserve:(text:string)=>Promise<{settle(result:{kind:string;usage:Usage|null}):Promise<void>}|null>;render:(text:string)=>Promise<{kind:'success';verified:boolean;diagnostic?:boolean;transcript:string;bytes:Uint8Array;usage?:Usage|null}|{kind:'provider_error';usage?:Usage|null;retryable?:boolean;splitWavRetry?:boolean}>;store:(row:PreparedIntroRow)=>Promise<void>}):Promise<PreparationResult>;
export type FixedVerificationEvidence=Readonly<{transcript:string;bytes:Uint8Array;matches:boolean}>;
export function diagnoseNextIntroductionClip(options:{
 source:IntroSource;splitChunks:(text:string)=>readonly string[];listHashes:()=>Promise<readonly string[]>;
 authorize:()=>Promise<boolean>;reserve:(text:string)=>Promise<{settle(result:{kind:string;usage:Usage|null}):Promise<void>}|null>;
 render:(text:string)=>Promise<{kind:'success'|'provider_error';usage?:Usage|null}>;
 readEvidence:()=>FixedVerificationEvidence|undefined;
}):Promise<PreparationResult|{kind:'diagnostic';expected:string;transcribed:string;matched:boolean;audioBase64:string}>;
