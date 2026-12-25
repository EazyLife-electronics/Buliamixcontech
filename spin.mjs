// 360° product views: builds one .spin.json file from turntable videos, and plays it.
const N=36;
const once=(el,ev)=>new Promise((ok,no)=>{
  el.addEventListener(ev,ok,{once:true});
  el.addEventListener('error',()=>no(new Error('video')),{once:true});
});

async function load(file){
  const v=document.createElement('video');
  v.muted=true;v.playsInline=true;v.preload='auto';
  v.src=URL.createObjectURL(file);
  await once(v,'loadeddata');
  return v;
}
async function seek(v,i){
  const seeked=once(v,'seeked');
  v.currentTime=Math.max(.001,v.duration*i/N);
  await seeked;
}

// Finds one box around the device across the whole turn, plus the backdrop colour
async function scan(v){
  const c=document.createElement('canvas'),w=c.width=240,h=c.height=Math.round(240*v.videoHeight/v.videoWidth);
  const g=c.getContext('2d',{willReadFrequently:true});
  const raw=[];let bg;
  for(let i=0;i<N;i++){
    let x0=w,y0=h,x1=0,y1=0;
    await seek(v,i);
    g.drawImage(v,0,0,w,h);
    const d=g.getImageData(0,0,w,h).data;
    const edge=[[],[],[]],cols=Array(w).fill(0),lines=Array(h).fill(0);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++)
      if(x<4||x>=w-4||y<4)for(let k=0;k<3;k++)edge[k].push(d[(y*w+x)*4+k]);
    const col=edge.map(a=>a.sort((p,q)=>p-q)[a.length>>1]);
    bg=bg||col;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const j=(y*w+x)*4;
      if(Math.abs(d[j]-col[0])+Math.abs(d[j+1]-col[1])+Math.abs(d[j+2]-col[2])>50){cols[x]++;lines[y]++}
    }
    cols.forEach((n,x)=>{if(n>2){x0=Math.min(x0,x);x1=Math.max(x1,x+1)}});
    lines.forEach((n,y)=>{if(n>2){y0=Math.min(y0,y);y1=Math.max(y1,y+1)}});
    if(x1<=x0||y1<=y0){x0=y0=0;x1=w;y1=h}
    raw.push({x:(x0+x1)/2,y:(y0+y1)/2,s:Math.max(x1-x0,y1-y0)});
  }
  const k=v.videoWidth/w;
  // Light smoothing with the neighbouring photos stops small detection jitter
  const mid=(i,p)=>(raw[(i+N-1)%N][p]+2*raw[i][p]+raw[(i+1)%N][p])/4*k;
  return {centres:raw.map((_,i)=>[mid(i,'x'),mid(i,'y')]),size:Math.max(...raw.map(f=>f.s))*k,bg:`rgb(${bg})`};
}

// Square photos with the device centred and filling 85%
async function frames(v,box,size,r,count,say){
  const c=document.createElement('canvas');
  c.width=c.height=1000;
  const g=c.getContext('2d'),k=850/size,out=[];
  for(let i=0;i<N;i++){
    await seek(v,i);
    g.fillStyle=box.bg;g.fillRect(0,0,1000,1000);
    g.drawImage(v,500-box.centres[i][0]*k,500-box.centres[i][1]*k,v.videoWidth*k,v.videoHeight*k);
    let b=await new Promise(ok=>c.toBlob(ok,'image/webp',.85));
    if(!b||b.type!=='image/webp'){
      b=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.85));
    }
    out.push(b);
    say(`Video ${r+1} of ${count}: photo ${i+1} of ${N}`);
  }
  return out;
}

// Same drag code runs in the preview and in the downloaded viewer
function spin(img,set){
  let f=0,r=0,x=null,y=0;
  img.src=set[0][0];
  img.onpointerdown=e=>{x=e.clientX;y=e.clientY;img.setPointerCapture(e.pointerId)};
  img.onpointermove=e=>{
    if(x===null)return;
    const dx=Math.trunc((e.clientX-x)/10),dy=Math.trunc((e.clientY-y)/60);
    if(!dx&&!dy)return;
    if(dx){f=((f+dx)%36+36)%36;x=e.clientX}
    if(dy){r=Math.max(0,Math.min(set.length-1,r+dy));y=e.clientY}
    img.src=set[r][f];
  };
  img.onpointerup=img.onpointercancel=()=>x=null;
}


const dataUrl=b=>new Promise(ok=>{const f=new FileReader();f.onload=()=>ok(f.result);f.readAsDataURL(b)});

export async function makeSpin(files,say){
  const vids=[],boxes=[];
  try{
    for(const f of files){say('Finding the device…');vids.push(await load(f));boxes.push(await scan(vids.at(-1)))}
    const size=Math.max(...boxes.map(b=>b.size)),rows=[];
    for(let r=0;r<vids.length;r++){
      const shots=await frames(vids[r],boxes[r],size,r,vids.length,say);
      rows.push(await Promise.all(shots.map(dataUrl)));
    }
    return new Blob([JSON.stringify({rows})],{type:'application/json'});
  }finally{vids.forEach(v=>URL.revokeObjectURL(v.src))}
}

export async function mountSpin(box,url){
  box.textContent='Loading 360° view…';
  try{
    const res=await fetch(url);if(!res.ok)throw 0;
    const {rows}=await res.json();
    if(!rows?.every(r=>r.length===N&&r.every(u=>u.startsWith('data:image/'))))throw 0;
    const img=new Image();img.alt='360° view. Drag to rotate.';img.draggable=false;
    img.style.cssText='width:100%;aspect-ratio:1;touch-action:none;cursor:grab';
    box.replaceChildren(img);spin(img,rows);
  }catch{box.textContent='The 360° view could not load.'}
}
