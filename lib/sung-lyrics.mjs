const notation=/\[[^\]]*\]/gu;
function normalize(value){
  return value.replace(notation," ").toLowerCase().normalize("NFKD")
    .replace(/\p{M}|ـ/gu,"").replace(/[’']/gu,"")
    .match(/[\p{L}\p{N}]+/gu)??[];
}

function overlap(expected,actual){
  if(!expected.length)return 0;
  let last=new Uint16Array(actual.length+1);
  for(const token of expected){
    const current=new Uint16Array(actual.length+1);
    for(let i=0;i<actual.length;i++)current[i+1]=token===actual[i]?last[i]+1:Math.max(last[i+1],current[i]);
    last=current;
  }
  return last[actual.length]/expected.length;
}

export function inspectSungLyrics(expected,aligned){
  if(!expected||!Array.isArray(aligned))return "review";
  const transcript=normalize(aligned.map(cue=>cue.text).join(" "));
  if(transcript.length<18||aligned.length<4)return "review";
  const phrase=normalize(expected.phrase).join("");
  let includesPhrase=false;
  for(let i=0;phrase&&i<transcript.length&&!includesPhrase;i++){
    let fragment="";
    for(let j=i;j<transcript.length&&fragment.length<phrase.length;j++)fragment+=transcript[j];
    includesPhrase=fragment===phrase;
  }
  const sections=[expected.verse1,expected.chorus,expected.verse2];
  const coverage=sections.map(section=>overlap(normalize(section.join(" ")),transcript));
  if(!includesPhrase||coverage.some(rate=>rate<.64))return "mismatch";
  return "checked";
}
