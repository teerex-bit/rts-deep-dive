type IntroSource=Readonly<{sessionKey:string;scriptVersion:string;paragraphs:readonly string[]}>;
export type PreparedIntroKey=Readonly<{scriptVersion:string;voice:'vesper';model:'gpt-live-1.1';textHash:string}>;
export type PreparedIntroRow=PreparedIntroKey&Readonly<{verified:true;audioHash:string;bytes:Uint8Array}>;
export function introSpokenText(source:IntroSource):string|null;
export function createPreparedIntroductionAudio(source:IntroSource,splitChunks:(text:string)=>readonly string[],readVerified:(key:PreparedIntroKey)=>Promise<PreparedIntroRow|null>):(text:string)=>Promise<{kind:'success';verified:true;transcript:string;bytes:Uint8Array}|null>;
