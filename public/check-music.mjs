// The stage recording is a 32-second 120 BPM loop. Use its own bass and
// harmony, so moving from the sound check to the lobby never changes key
// or restarts a bar. Only the two-bar percussion intro is synthesized.
const bar=2;
const kitBuffers=new WeakMap();
function drumLoop(context){
  if(kitBuffers.has(context))return kitBuffers.get(context);
  const rate=24000, length=2*bar*rate, tau=Math.PI*2;
  const kit=context.createBuffer(2,length,rate);
  let seed=153;
  const noise=()=>((seed=(1664525*seed+1013904223)>>>0)/2147483648)-1;
  for(let channel=0;channel<2;channel++){
    const samples=kit.getChannelData(channel);
    function strike(at,seconds,play){
      const start=Math.round(at*rate),size=Math.round(seconds*rate);
      for(let j=0;j<size;j++){
        const envelope=Math.min(1,j/15,(size-j)/170);
        samples[(start+j)%length]+=play(j/rate)*envelope;
      }
    }
    for(let beat=0;beat<8;beat++){
      const at=beat*.5;
      // Pitch falls into the key of the bass line. The downbeat has a
      // slightly firmer attack than the remaining three quarter notes.
      strike(at,.34,t=>{
        const phase=tau*(55*t+1.78*(1-Math.exp(-67*t)));
        return (beat%4 ? .50 : .56)*Math.sin(phase)*Math.exp(-12*t)+.12*noise()*Math.exp(-300*t);
      });
      if(beat%2){
        strike(at,.15,t=>.16*Math.sin(tau*182*t)*Math.exp(-27*t));
        // A short stereo flam, then the room tail of the clap.
        for(const delay of [0,.009,.021])strike(at+delay+.002*channel,.19,t=>
          noise()*(.23*Math.exp(-150*t)+.055*Math.exp(-19*t)));
      }
      let prev=0;
      function hat(t){
        const sample=noise(),bright=sample-prev;
        prev=sample;
        return bright;
      }
      strike(at,.045,t=>.047*hat(t)*Math.exp(-83*t));
      strike(at+.25,.21,t=>.12*hat(t)*Math.exp(-(beat%2?16:28)*t));
      strike(at+.386,.055,t=>.048*hat(t)*Math.exp(-67*t));
      if(beat===7)strike(at+.125,.075,t=>.08*noise()*Math.exp(-29*t));
    }
  }
  kitBuffers.set(context,kit);
  return kit;
}

// Each milestone opens a wider band of the recording. Index 4 is the
// original full mix. The last channel is ducked during the award excerpts.
const levels=[
  {drums:.65,record:0,hz:120},
  {drums:.61,record:.65,hz:166},
  {drums:.47,record:.82,hz:950},
  {drums:.28,record:.95,hz:4200},
  {drums:0,record:1},
  {drums:0,record:.12},
];

export function mixLevel(state){
  if(state?.phase==="awards")return 5;
  if(state?.phase!=="soundcheck")return 4;
  return Math.min(4,Math.max(0,Math.floor((Number(state.check?.percent)||0)/25)));
}

export function stageMix(context,source,output,offset,initial){
  const filter=context.createBiquadFilter(),record=context.createGain();
  filter.type="lowpass";
  filter.Q.value=-3;
  source.connect(filter).connect(record).connect(output);
  let drums,level;
  // Render the kit before scheduling the downbeat so its attack is intact.
  if(levels[initial].drums)drumLoop(context);
  const at=context.currentTime+(levels[initial].drums ? .012 : 0);
  function stopDrums(when){
    if(!drums)return;
    drums.source.stop(when);
    drums=null;
  }
  function update(index){
    if(index===level)return;
    const step=levels[index],first=level===undefined;
    level=index;
    if(step.drums&&!drums){
      const kit=context.createBufferSource(),gain=context.createGain();
      kit.buffer=drumLoop(context);
      kit.loop=true;
      gain.gain.value=0;
      kit.connect(gain).connect(output);
      kit.onended=()=>{kit.disconnect();gain.disconnect();};
      const when=first?at:context.currentTime+.012;
      kit.start(when,(offset+when-at)%kit.buffer.duration);
      drums={source:kit,gain};
    }
    const now=context.currentTime,fade=index===5 ? .028 : .084;
    function change(param,value){
      if(first)param.value=value;
      else param.setTargetAtTime(value,now,fade);
    }
    change(filter.frequency,step.hz??context.sampleRate/2);
    change(record.gain,step.record);
    if(drums)change(drums.gain.gain,step.drums);
    if(!step.drums)stopDrums(now+.55);
  }
  source.start(at,offset);
  update(initial);
  return {at,update,stop(when){stopDrums(when);source.stop(when);}};
}
