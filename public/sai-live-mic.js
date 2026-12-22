/* Browser-only microphone PCM processor. No API keys or remote calls. */
class SaiLiveMic extends AudioWorkletProcessor {
  constructor(){super();this.phase=0;this.frame=new Int16Array(960);this.position=0;}
  process(inputs,outputs){
    const input=inputs[0]?.[0];if(!input)return true;
    for(const sample of input){
      this.phase+=24000;
      while(this.phase>=sampleRate){
        this.phase-=sampleRate;
        const v=Math.max(-1,Math.min(1,sample));
        this.frame[this.position++]=v<0?Math.round(v*32768):Math.round(v*32767);
        if(this.position===this.frame.length){
          this.port.postMessage(this.frame.buffer,[this.frame.buffer]);
          this.frame=new Int16Array(960);this.position=0;
        }
      }
    }
    return true;
  }
}
registerProcessor('sai-live-mic',SaiLiveMic);
