type ProbePassage={index:number;expected:string;transcript:string;captionMatched:boolean;firstAudioMs:number;lastAudioMs:number};
export function probePersistentLive(texts:readonly string[],options:{
voice:'vesper';connect:()=>unknown;match:(a:string,b:string)=>boolean;tailMs?:number;mismatchTailMs?:number;timeoutMs?:number;now?:()=>number;
}):Promise<{passages:ProbePassage[];connectToSessionMs:number;boundaryGapMs:number;bytes:Uint8Array}>;
