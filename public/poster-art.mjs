import {styles} from "./live-data.mjs";

const W=1080,H=1440;
const palettes={
  rock:{base:"#280c16",ink:"#fff1d9",accent:"#ff9679",font:"italic 800"},
  rap:{base:"#120f1d",ink:"#fffaf0",accent:"#f9dd61",font:"800"},
  opera:{base:"#280f23",ink:"#fef5db",accent:"#f3cd8f",font:"bold",serif:true},
  chaabi:{base:"#0a2833",ink:"#fff9ed",accent:"#ffcb6c",font:"800"},
  pop:{base:"#170f49",ink:"#fffafd",accent:"#ff99cd",font:"italic 800"},
  disco:{base:"#351233",ink:"#fff3fc",accent:"#ffbcec",font:"800"},
  neutral:{base:"#1d1134",ink:"#fff9ff",accent:"#95f5e0",font:"800"},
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

function headline(ctx,name,look){
  const arabic=/\p{Script=Arabic}/u.test(name);
  const type=arabic?"Alexandria, sans-serif":look.serif?"Georgia, serif":"Bricolage, system-ui";
  ctx.direction=arabic?"rtl":"ltr";
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  const font=size=>{ctx.font=(arabic?"800":look.font)+" "+size+"px "+type;};
  const limit=W-128;
  font(112);
  const rows=lines(ctx,name,limit);
  const max=Math.max(...rows.map(row=>ctx.measureText(row).width));
  const size=Math.min(rows.length===1?183:arabic?105:116,Math.floor(112*limit/max));
  font(size);
  const gap=size*(arabic?1.35:1.01);
  const y=1175-(rows.length-1)*gap/2;
  const foil=ctx.createLinearGradient(0,1050,0,1310);
  foil.addColorStop(0,"#fff");
  foil.addColorStop(.53,look.ink);
  foil.addColorStop(1,look.accent);
  ctx.fillStyle=foil;
  ctx.shadowColor="#080617bc";
  ctx.shadowBlur=18;
  ctx.shadowOffsetY=5;
  rows.forEach((row,i)=>ctx.fillText(row,W/2,y+i*gap));
}

function fullBleed(ctx,image,look,avatar){
  // Never crop anyone out of a landscape group shot. Extend the colours
  // of the photo to the edges behind it. The AI portrait fills a 3:4 sheet.
  ctx.fillStyle=look.base;
  ctx.fillRect(0,0,W,H);
  if(!image)return;
  const iw=image.naturalWidth||image.width, ih=image.naturalHeight||image.height;
  const width=Math.min(W,iw*H/ih);
  const height=width*ih/iw;
  const y=avatar?0:Math.max(0,(H-height)*.35);
  if(!avatar&&(width<W-2||height<H-2)){
    // Blur on a reduced intermediate surface to keep a redraw inexpensive.
    const bleed=document.createElement("canvas");
    bleed.width=108;bleed.height=144;
    const mini=bleed.getContext("2d");
    mini.filter="blur(7px)";
    const zoom=Math.max(bleed.width/iw,bleed.height/ih)*1.5;
    mini.drawImage(image,(108-iw*zoom)/2,(144-ih*zoom)/2,iw*zoom,ih*zoom);
    ctx.globalAlpha=.68;
    ctx.drawImage(bleed,0,0,W,H);
    ctx.globalAlpha=1;
  }
  ctx.drawImage(image,(W-width)/2,y,width,height);
}

export function drawPoster(canvas,image,{name,style,avatarFallback}){
  const look=palettes[style]||palettes.neutral;
  const genre=styles.find(item=>item.id===style)?.label??"Session studio";
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext("2d");
  ctx.imageSmoothingQuality="high";
  fullBleed(ctx,image,look,avatarFallback);
  const shadow=ctx.createLinearGradient(0,0,0,H);
  shadow.addColorStop(0,look.base+"17");
  shadow.addColorStop(.5,look.base+"00");
  shadow.addColorStop(.64,look.base+"37");
  shadow.addColorStop(.75,look.base+(avatarFallback?"ff":"d9"));
  shadow.addColorStop(1,look.base);
  ctx.fillStyle=shadow;
  ctx.fillRect(0,0,W,H);
  ctx.textAlign="center";
  ctx.textBaseline="middle";
  ctx.fillStyle=look.accent;
  ctx.font="750 28px Bricolage,system-ui";
  ctx.letterSpacing="5px";
  ctx.fillText("UNISSON   /   "+genre.toLocaleUpperCase("fr"),W/2,1350);
  ctx.letterSpacing="0px";
  headline(ctx,name?.trim()||"Votre groupe",look);
}
