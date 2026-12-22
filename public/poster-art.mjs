import {styles} from "./live-data.mjs";

const W=1080,H=1350;
const palettes={
  rock:{ink:"#fbebda",base:"#11121a",accent:"#f94a57",photo:"#4e5264",tone:"grayscale(1) contrast(1.31)",font:'900 126px Arial Black, system-ui',frame:[75,354,930,737]},
  rap:{ink:"#fcf5e5",base:"#181517",accent:"#ffd639",photo:"#4f4037",tone:"grayscale(.88) contrast(1.24)",font:'900 114px Arial Black, system-ui',frame:[67,144,946,824]},
  opera:{ink:"#2a1426",base:"#f3e6d1",accent:"#8f354e",photo:"#472c42",tone:"sepia(.43) saturate(.72)",font:'bold 113px Georgia, serif',frame:[119,369,842,643]},
  chaabi:{ink:"#ffecc2",base:"#160f27",accent:"#f89747",photo:"#203a44",tone:"saturate(1.2) contrast(1.03)",font:'700 108px Bricolage, system-ui',frame:[82,340,916,728]},
  pop:{ink:"#e8fffe",base:"#100937",accent:"#92f8fa",photo:"#3a2654",tone:"saturate(1.3) contrast(1.03)",font:'italic 900 114px Arial, system-ui',frame:[70,328,940,744]},
  disco:{ink:"#fff4ea",base:"#230e31",accent:"#fba6ff",photo:"#3b264f",tone:"saturate(1.2) contrast(1.15)",font:'700 124px Bricolage, system-ui',frame:[85,352,910,729]},
  neutral:{ink:"#f5f3ff",base:"#160d2a",accent:"#a8ffe4",photo:"#4c3056",tone:"saturate(1.12)",font:'700 115px Bricolage, system-ui',frame:[85,340,910,746]},
};

export function decodePhoto(blob){
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(blob);
    const image=new Image();
    image.onload=()=>{URL.revokeObjectURL(url);resolve(image);};
    image.onerror=()=>{URL.revokeObjectURL(url);reject(new Error("Cette image est illisible. Essaie une photo JPEG ou PNG."));};
    image.src=url;
  });
}

export function jpeg(canvas,quality){
  return new Promise((resolve,reject)=>canvas.toBlob(
    blob=>blob?resolve(blob):reject(new Error("Impossible de préparer la photo.")),"image/jpeg",quality));
}

function frameImage(context,image,x,y,w,h,fit,zoom=1){
  const iw=image.naturalWidth||image.videoWidth;
  const ih=image.naturalHeight||image.videoHeight;
  const factor=fit(w/iw,h/ih)*zoom;
  const width=iw*factor,height=ih*factor;
  context.drawImage(image,x+(w-width)/2,y+(h-height)/2,width,height);
}

function lines(context,text,width){
  const words=text.split(/\s+/u);
  if(context.measureText(text).width<=width||words.length===1)return [text];
  let split=1,closest=Infinity;
  for(let i=1;i<words.length;i++){
    const first=words.slice(0,i).join(" ");
    const second=words.slice(i).join(" ");
    const distance=Math.max(context.measureText(first).width,context.measureText(second).width);
    if(distance<closest){closest=distance;split=i;}
  }
  return [words.slice(0,split).join(" "),words.slice(split).join(" ")];
}

function headline(context,text,look,y,limit=910){
  context.fillStyle=look.ink;
  context.font=/\p{Script=Arabic}/u.test(text)?"800 101px Alexandria, sans-serif":look.font;
  context.textAlign="center";
  context.textBaseline="middle";
  context.direction=/\p{Script=Arabic}/u.test(text)?"rtl":"ltr";
  const rows=lines(context,text,limit);
  const step=103;
  const top=y-(rows.length-1)*step/2;
  for(const [index,row] of rows.entries())context.fillText(row,W/2,top+index*step,limit);
}
function imprint(context,text,{x=W/2,y,color,align="center",size=25,font="system-ui",max=930}){
  context.font="750 "+size+"px "+(/\p{Script=Arabic}/u.test(text)?"Alexandria, sans-serif":font);
  context.fillStyle=color;
  context.textAlign=align;
  context.textBaseline="middle";
  context.fillText(text,x,y,max);
}

function frontLight(context,look){
  const light=context.createRadialGradient(890,240,0,750,525,1080);
  light.addColorStop(0,look.accent+"57");
  light.addColorStop(.69,look.accent+"12");
  light.addColorStop(1,look.base+"00");
  context.fillStyle=light;
  context.fillRect(0,0,W,H);
}

function setDressing(context,style,look){
  context.fillStyle=look.base;
  context.fillRect(0,0,W,H);
  context.save();
  if(style==="disco"){
    frontLight(context,look);
    context.translate(W/2,H*.5);
    for(let i=0;i<28;i++){
      context.rotate(Math.PI/14);
      context.fillStyle=i%3===0?"#ffc5ff22":"#fc9fe717";
      context.beginPath();
      context.moveTo(-44,0);
      context.lineTo(-102,1000);
      context.lineTo(82,1000);
      context.lineTo(44,0);
      context.closePath();
      context.fill();
    }
  }else if(style==="opera"){
    context.strokeStyle="#441a3155";
    context.lineWidth=1.5;
    context.strokeRect(30,30,W-60,H-60);
    context.strokeRect(41,41,W-82,H-82);
    context.strokeStyle=look.accent;
    context.lineWidth=2;
    context.strokeRect(64,66,W-128,H-132);
  }else if(style==="rap"){
    context.translate(-W/3,H*.25);
    context.rotate(-.2);
    context.fillStyle="#ffd639";
    context.fillRect(0,H*.52,W*1.7,H*.15);
    context.fillStyle="#ffffff12";
    context.fillRect(0,0,W*1.7,H*.035);
  }else if(style==="rock"){
    frontLight(context,look);
    context.fillStyle="#d8204662";
    context.translate(W/2,H*.52);
    context.rotate(-.1);
    context.fillRect(-W,207,W*2,24);
    context.fillRect(-W,241,W*2,3);
  }else{
    frontLight(context,look);
    context.strokeStyle=(style==="chaabi"?"#ffc96c":"#9dfdff")+"35";
    context.lineWidth=2;
    const jump=style==="chaabi"?61:82;
    for(let x=-3*jump;x<W+3*jump;x+=jump){
      context.beginPath();
      context.moveTo(x,H);
      context.lineTo(W/2+(x-W/2)*.57,555);
      context.stroke();
    }
    for(let y=814;y<H;y+=37+(y-814)*.2){
      context.beginPath();context.moveTo(0,y);context.lineTo(W,y);context.stroke();
    }
  }
  context.restore();
}

export function drawPoster(canvas,image,{name,title,style}){
  const look=palettes[style]||palettes.neutral;
  const genre=styles.find(item=>item.id===style)?.label??"Session studio";
  const context=canvas.getContext("2d");
  canvas.width=W;
  canvas.height=H;
  setDressing(context,style,look);
  const [x,y,w,h]=look.frame;
  context.save();
  context.fillStyle=look.photo;
  context.fillRect(x,y,w,h);
  context.beginPath();context.rect(x,y,w,h);context.clip();
  context.filter="blur(26px) saturate(1.15)";
  frameImage(context,image,x,y,w,h,Math.max,1.14);
  context.filter="none";
  context.fillStyle=look.base+"8c";
  context.fillRect(x,y,w,h);
  context.filter=look.tone;
  frameImage(context,image,x+2,y+2,w-4,h-4,Math.min);
  context.restore();
  context.strokeStyle=look.accent;
  context.lineWidth=style==="rock"?9:3;
  context.strokeRect(x,y,w,h);
  if(style==="chaabi"){
    context.strokeStyle="#6de4dd";
    context.lineWidth=2;
    context.strokeRect(x-18,y-18,w+36,h+36);
  }
  const titleY=style==="rap"?1068:205;
  const nameText=(name?.trim()||"Votre groupe").toLocaleUpperCase("fr");
  headline(context,nameText,look,titleY);
  imprint(context,"UNISSON", {x:85,y:64,color:look.accent,align:"left",font:"Bricolage, system-ui",size:26});
  imprint(context,genre.toLocaleUpperCase("fr"),{x:995,y:64,color:look.ink,align:"right",size:21,max:520});
  if(title&&title!==name)imprint(context,title,{y:style==="rap"?1191:1173,color:look.ink,size:36,font:"Bricolage, system-ui"});
  context.strokeStyle=look.accent;
  context.lineWidth=2;
  context.beginPath();context.moveTo(85,1258);context.lineTo(995,1258);context.stroke();
  imprint(context,"LA FABRIQUE À TUBES",{y:1297,color:look.accent,size:23,font:"Bricolage, system-ui"});
}
