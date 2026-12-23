// Each original stereo cue includes the roll, a short silence, and the
// fanfare. The first impact is at suspenseMs[place] in the recording.
import {suspenseMs} from "./live-data.mjs";
const cues=new Map();
let current;

function loadCue(context,place){
  if(!cues.has(place)){
    const track=fetch("/stage-audio/podium-"+place+".mp3")
      .then(response=>{
        if(!response.ok)throw Error("Podium audio unavailable");
        return response.arrayBuffer();
      })
      .then(bytes=>context.decodeAudioData(bytes))
      .catch(()=>{cues.delete(place);return null;});
    cues.set(place,track);
  }
  return cues.get(place);
}

export function preloadPrizeAudio(context){
  if(!context||context.state==="closed")return;
  return Promise.all(Object.keys(suspenseMs).map(place=>loadCue(context,place)));
}

export function stopPrizeAudio(){
  const cue=current;
  current=null; // Also void a pending decode or delayed AudioContext resume.
  if(!cue?.source)return;
  const now=cue.source.context.currentTime;
  cue.level.gain.cancelScheduledValues(now);
  cue.level.gain.setTargetAtTime(0,now,.006);
  cue.source.stop(now+.035);
}

// Elapsed is relative to the server's start, in ms. A negative elapsed
// schedules a future start on the audio clock, even on a busy display.
export async function playPrizeAudio(context,place,elapsedMs=0){
  stopPrizeAudio();
  if(!context||context.state==="closed"||!Object.hasOwn(suspenseMs,place))return;
  const started=performance.now()-elapsedMs;
  const cue=current={};
  try{
    const [buffer]=await Promise.all([loadCue(context,String(place)),
      context.state==="running"?null:context.resume()]);
    if(!buffer||cue!==current||context.state!=="running")return;
    const offset=(performance.now()-started)/1000;
    if(offset>=buffer.duration)return;
    const source=cue.source=context.createBufferSource();
    const level=cue.level=context.createGain();
    source.buffer=buffer;
    source.connect(level).connect(context.destination);
    const when=context.currentTime+Math.max(0,-offset);
    level.gain.setValueAtTime(0,when);
    level.gain.linearRampToValueAtTime([0,.59,.51,.47][place],when+.004);
    source.onended=()=>{
      if(current===cue)current=null;
      source.disconnect();level.disconnect();
    };
    source.start(when,Math.max(0,offset));
  }catch{
    // Reveals remain usable if this browser blocks sound.
    if(current===cue)current=null;
  }
}
