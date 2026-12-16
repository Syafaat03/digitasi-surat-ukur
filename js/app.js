
(function(){
"use strict";
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
const DPI=150, MIN_COMP=70; let EPS=2.0, SPUR=14, SNAP=6, MINL=20, VWA=100, ROADMIN=7, ROADMAX=47;
const $=id=>document.getElementById(id);
let OUTNAME='su_digitasi_underlay', NIBASLI={}; // NIBASLI: NIB persis seperti tertulis di Excel (kunci = NIB ternormalisasi)
const logEl=$('log');
const log=(s,rep)=>{ if(rep) logEl.textContent=s; else logEl.textContent+= (logEl.textContent?'\n':'')+s; logEl.scrollTop=1e9; };
const tick=()=>new Promise(r=>setTimeout(r,0));
let pdf=null, result=null;

$('pdf').addEventListener('change',async e=>{
  window.SEQMODE=false;
  const f=e.target.files[0]; if(!f) return;
  try{
    const buf=await f.arrayBuffer(); ARR=false;
    pdf=await pdfjsLib.getDocument({data:buf}).promise;
    log(`PDF dimuat: ${pdf.numPages} halaman.`,true);
    if(FILEROWS) setCSV(FILEROWS); else $('csv').value=CSVHEAD+'\n'; $('run').disabled=false; $('loadsu').disabled=false; $('seq').disabled=false;
  }catch(err){ log('Gagal membuka PDF: '+err.message,true); }
});

function parseCSV(t){
  const lines=t.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(!lines.length) return [];
  const first=lines[0].toLowerCase();
  let head=['halaman_sketsa','nib','no_su','kotak','luas','pemohon','putar','no_hak'];
  if(first.startsWith('halaman')){ head=lines.shift().split(',').map(s=>s.trim().toLowerCase()); }
  return lines.map(l=>{ const c=l.split(','); const o={}; head.forEach((h,i)=>o[h]=(c[i]||'').trim()); return o; });
}

let THR=150;
async function renderPage(idx){
  const page=await pdf.getPage(idx+1);
  const vp=page.getViewport({scale:DPI/72});
  const c=document.createElement('canvas'); c.width=Math.round(vp.width); c.height=Math.round(vp.height);
  const ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.fillStyle='#fff'; ctx.fillRect(0,0,c.width,c.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;
  const d=ctx.getImageData(0,0,c.width,c.height).data, W=c.width,H=c.height;
  const bw=new Uint8Array(W*H), g=new Uint8Array(W*H);
  for(let i=0,j=0;i<bw.length;i++,j+=4){ const l=0.299*d[j]+0.587*d[j+1]+0.114*d[j+2]; g[i]=l; bw[i]=l<THR?1:0; }
  return {bw,g,W,H,canvas:c};
}

function stripExtent(bw,W,H,a,b){
  let mn=W,mx=-1;
  for(let y=Math.floor(H*a);y<Math.floor(H*b);y++){ const o=y*W; for(let x=0;x<W;x++) if(bw[o+x]){ if(x<mn)mn=x; if(x>mx)mx=x; } }
  return mx<0?0:mx-mn;
}
function flip180(bw){ bw.reverse(); }

function components(bw,W,H){
  const lab=new Int32Array(W*H), stack=new Int32Array(W*H);
  const st=[null]; let n=0;
  for(let s=0;s<bw.length;s++){
    if(!bw[s]||lab[s]) continue;
    n++; let sp=0; stack[sp++]=s; lab[s]=n;
    let minx=W,maxx=0,miny=H,maxy=0,cnt=0;
    while(sp){
      const p=stack[--sp]; const x=p%W,y=(p-x)/W; cnt++;
      if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y;
      for(let dy=-1;dy<=1;dy++){ const yy=y+dy; if(yy<0||yy>=H) continue;
        for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx<0||xx>=W||(!dx&&!dy)) continue;
          const q=yy*W+xx; if(bw[q]&&!lab[q]){ lab[q]=n; stack[sp++]=q; } } }
    }
    st.push({minx,maxx,miny,maxy,cnt,w:maxx-minx+1,h:maxy-miny+1});
  }
  return {lab,st,n};
}

function arrowAngle(lab,id,b,W){
  // garis tengah panah: per baris yang sempit, ambil rata-rata x; fit x = a*y + c
  const rows=[];
  for(let y=b.miny;y<=b.maxy;y++){
    let mn=W,mx=-1,sum=0,c=0;
    for(let x=b.minx;x<=b.maxx;x++) if(lab[y*W+x]===id){ if(x<mn)mn=x; if(x>mx)mx=x; sum+=x; c++; }
    if(c&&mx-mn<60) rows.push([y,sum/c]);
  }
  if(rows.length<20) return 90;
  let sy=0,sx=0,syy=0,sxy=0; const m=rows.length;
  for(const [y,x] of rows){ sy+=y; sx+=x; syy+=y*y; sxy+=x*y; }
  const a=(m*sxy-sy*sx)/(m*syy-sy*sy);
  return Math.atan2(1,-a)*180/Math.PI;
}

function thin(img,W,H){
  const del=[]; let changed=true;
  while(changed){
    changed=false;
    for(let pass=0;pass<2;pass++){
      del.length=0;
      for(let y=1;y<H-1;y++){ for(let x=1;x<W-1;x++){
        const i=y*W+x; if(!img[i]) continue;
        const p2=img[i-W],p3=img[i-W+1],p4=img[i+1],p5=img[i+W+1],p6=img[i+W],p7=img[i+W-1],p8=img[i-1],p9=img[i-W-1];
        const B=p2+p3+p4+p5+p6+p7+p8+p9; if(B<2||B>6) continue;
        const A=(!p2&&p3)+(!p3&&p4)+(!p4&&p5)+(!p5&&p6)+(!p6&&p7)+(!p7&&p8)+(!p8&&p9)+(!p9&&p2);
        if(A!==1) continue;
        if(pass===0){ if(p2*p4*p6) continue; if(p4*p6*p8) continue; }
        else { if(p2*p4*p8) continue; if(p2*p6*p8) continue; }
        del.push(i);
      } }
      if(del.length){ changed=true; for(const i of del) img[i]=0; }
    }
  }
}

function tracePaths(sk,W,H){
  const N=W*H, nbo=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  const deg=new Uint8Array(N);
  const nbrs=p=>{ const x=p%W,y=(p-x)/W,o=[]; for(const [dx,dy] of nbo){ const xx=x+dx,yy=y+dy; if(xx<0||yy<0||xx>=W||yy>=H) continue; const q=yy*W+xx; if(sk[q]) o.push(q);} return o; };
  const pts=[];
  for(let p=0;p<N;p++) if(sk[p]){ deg[p]=nbrs(p).length; pts.push(p); }
  const visited=new Uint8Array(N), used=new Set(), paths=[];
  const isNode=p=>deg[p]!==2;
  const xy=p=>{ const x=p%W; return [x,(p-x)/W]; };
  for(const n of pts){
    if(!isNode(n)) continue;
    for(const q of nbrs(n)){
      if(isNode(q)){
        const k=n*N+q; if(used.has(k)) continue; used.add(k); used.add(q*N+n);
        paths.push({pts:[xy(n),xy(q)],a:deg[n],b:deg[q]}); continue;
      }
      if(visited[q]) continue;
      const path=[xy(n)]; let prev=n,cur=q,endDeg=0;
      while(true){
        visited[cur]=1; path.push(xy(cur));
        const nx=nbrs(cur).filter(v=>v!==prev);
        if(!nx.length){ endDeg=1; break; }
        const nxt=nx[0];
        if(isNode(nxt)){ path.push(xy(nxt)); endDeg=deg[nxt]; break; }
        if(visited[nxt]) break;
        prev=cur; cur=nxt;
      }
      paths.push({pts:path,a:deg[n],b:endDeg});
    }
  }
  for(const p0 of pts){ // loop murni
    if(isNode(p0)||visited[p0]) continue;
    const path=[]; let prev=-1,cur=p0;
    while(cur!==-1&&!visited[cur]){
      visited[cur]=1; path.push(xy(cur));
      const nx=nbrs(cur).filter(v=>v!==prev&&!visited[v]);
      prev=cur; cur=nx.length?nx[0]:-1;
    }
    if(path.length>3){ path.push(path[0]); paths.push({pts:path,a:2,b:2}); }
  }
  return paths;
}


function cleanCorners(img,W,H){
  const nb=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]];
  for(let y=1;y<H-1;y++) for(let x=1;x<W-1;x++){
    const i=y*W+x; if(!img[i]) continue;
    const L=[]; for(const [dx,dy] of nb) if(img[i+dy*W+dx]) L.push([dx,dy]);
    if(L.length<2||L.length>3) continue;
    const adj=(a,b)=>Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1]))===1;
    let e=0; for(let a=0;a<L.length;a++) for(let b=a+1;b<L.length;b++) if(adj(L[a],L[b])) e++;
    if(e>=L.length-1) img[i]=0;
  }
}
function mergeChains(paths){
  const ps=paths.map(p=>({pts:p.pts.slice(),da:p.a,db:p.b,alive:true}));
  let changed=true;
  while(changed){
    changed=false; const map=new Map();
    ps.forEach((p,i)=>{ if(!p.alive) return;
      for(const e of [0,1]){ const k=e?p.pts[p.pts.length-1]:p.pts[0]; const key=k[0]+','+k[1];
        if(!map.has(key)) map.set(key,[]); map.get(key).push([i,e]); } });
    for(const l of map.values()){
      if(l.length!==2) continue; const [i,ei]=l[0],[j,ej]=l[1]; if(i===j) continue;
      let A=ps[i].pts,B=ps[j].pts,adA=ps[i].da,bdA=ps[i].db,adB=ps[j].da,bdB=ps[j].db;
      if(ei===0){ A=A.slice().reverse(); [adA,bdA]=[bdA,adA]; }
      if(ej===1){ B=B.slice().reverse(); [adB,bdB]=[bdB,adB]; }
      ps[i]={pts:A.concat(B.slice(1)),da:adA,db:bdB,alive:true}; ps[j].alive=false; changed=true; break;
    }
  }
  return ps.filter(p=>p.alive);
}

function rdp(P,eps){
  if(P.length>3&&P[0][0]===P[P.length-1][0]&&P[0][1]===P[P.length-1][1]){
    let mi=0,md=-1; for(let i=1;i<P.length-1;i++){ const d=Math.hypot(P[i][0]-P[0][0],P[i][1]-P[0][1]); if(d>md){md=d;mi=i;} }
    return rdp(P.slice(0,mi+1),eps).concat(rdp(P.slice(mi),eps).slice(1));
  }
  if(P.length<3) return P;
  const keep=new Uint8Array(P.length); keep[0]=keep[P.length-1]=1;
  const st=[[0,P.length-1]];
  while(st.length){
    const [s,e]=st.pop(); let md=0,mi=-1;
    const [x1,y1]=P[s],[x2,y2]=P[e]; const dx=x2-x1,dy=y2-y1,L=Math.hypot(dx,dy)||1e-9;
    for(let i=s+1;i<e;i++){ const d=Math.abs(dy*P[i][0]-dx*P[i][1]+x2*y1-y2*x1)/L; if(d>md){md=d;mi=i;} }
    if(md>eps){ keep[mi]=1; st.push([s,mi],[mi,e]); }
  }
  return P.filter((_,i)=>keep[i]);
}

function hullArea(pts){
  const p=pts.slice().sort((a,b)=>a[0]-b[0]||a[1]-b[1]); if(p.length<3) return 0;
  const cr=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]);
  const lo=[],up=[];
  for(const q of p){ while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],q)<=0) lo.pop(); lo.push(q); }
  for(let i=p.length-1;i>=0;i--){ const q=p[i]; while(up.length>=2&&cr(up[up.length-2],up[up.length-1],q)<=0) up.pop(); up.push(q); }
  const h=lo.slice(0,-1).concat(up.slice(0,-1)); let a=0;
  for(let i=0;i<h.length;i++){ const j=(i+1)%h.length; a+=h[i][0]*h[j][1]-h[j][0]*h[i][1]; }
  return Math.abs(a)/2;
}

function dilate(src,W,H){
  const o=new Uint8Array(W*H);
  for(let y=0;y<H;y++) for(let x=0;x<W;x++){ if(!src[y*W+x]) continue;
    for(let dy=-1;dy<=1;dy++){ const yy=y+dy; if(yy<0||yy>=H) continue;
      for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx>=0&&xx<W) o[yy*W+xx]=1; } } }
  return o;
}
function bestRegion(m,W,H){ // wilayah kosong tertutup TERLUAR: skor = pikselnya + piksel wilayah lain di dalam kotaknya (kotak bangunan di dalam bidang tidak boleh menang)
  const N=W*H, out=new Uint8Array(N), st=new Int32Array(N); let sp=0;
  const seed=p=>{ if(!m[p]&&!out[p]){ out[p]=1; st[sp++]=p; } };
  for(let x=0;x<W;x++){ seed(x); seed((H-1)*W+x); }
  for(let y=0;y<H;y++){ seed(y*W); seed(y*W+W-1); }
  while(sp){ const p=st[--sp], x=p%W, y=(p-x)/W;
    if(x>0)seed(p-1); if(x<W-1)seed(p+1); if(y>0)seed(p-W); if(y<H-1)seed(p+W); }
  const lab=new Uint8Array(N), comps=[];
  const add=q=>{ if(!m[q]&&!out[q]&&!lab[q]){ lab[q]=1; st[sp++]=q; } };
  for(let s0=0;s0<N;s0++){
    if(m[s0]||out[s0]||lab[s0]) continue;
    const mem=[]; sp=0; lab[s0]=1; st[sp++]=s0; let x0=W,y0=H,x1=0,y1=0;
    while(sp){ const p=st[--sp]; mem.push(p); const x=p%W, y=(p-x)/W;
      if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y;
      if(x>0)add(p-1); if(x<W-1)add(p+1); if(y>0)add(p-W); if(y<H-1)add(p+W); }
    comps.push({mem,x0,y0,x1,y1});
  }
  let best=null, bestS=0;
  for(const c of comps){ if(c.mem.length<200) continue; let sc=c.mem.length;
    for(const d of comps){ if(d!==c&&d.x0>=c.x0&&d.x1<=c.x1&&d.y0>=c.y0&&d.y1<=c.y1) sc+=d.mem.length; }
    if(sc>bestS){ bestS=sc; best=c.mem; } }
  if(!best) return null;
  const reg=new Uint8Array(N); for(const p of best) reg[p]=1; return reg;
}
function mooreTrace(m,W,H){
  let s0=-1; for(let i=0;i<m.length;i++) if(m[i]){ s0=i; break; }
  if(s0<0) return null;
  const DX=[1,1,0,-1,-1,-1,0,1], DY=[0,1,1,1,0,-1,-1,-1];
  const sx=s0%W, sy=(s0-sx)/W, at=(x,y)=>x>=0&&y>=0&&x<W&&y<H&&m[y*W+x]!==0;
  const P=[[sx,sy]]; let cx=sx,cy=sy,bx=sx-1,by=sy;
  for(let it=0,lim=4*W*H;it<lim;it++){
    let k0=4; for(let d=0;d<8;d++) if(cx+DX[d]===bx&&cy+DY[d]===by){ k0=d; break; }
    let moved=false;
    for(let k=1;k<=8;k++){
      const d=(k0+k)%8, nx=cx+DX[d], ny=cy+DY[d];
      if(at(nx,ny)){ const pd=(k0+k+7)%8; bx=cx+DX[pd]; by=cy+DY[pd]; cx=nx; cy=ny; moved=true; break; }
    }
    if(!moved||(cx===sx&&cy===sy)) break;
    P.push([cx,cy]);
  }
  P.push([sx,sy]); return P;
}
// kontur bidang tertutup dari skeleton; bila garis ada celah, dilatasi 1-4 px sampai tertutup
function segList(polys){ const S=[]; polys.forEach((p,pi)=>{ for(let i=1;i<p.length;i++){ const a=p[i-1],b=p[i],dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy); if(L>0) S.push({pi,a,b,L,ux:dx/L,uy:dy/L}); } }); return S; }
function pDist(x,y,s){ const t=Math.max(0,Math.min(s.L,(x-s.a[0])*s.ux+(y-s.a[1])*s.uy)); return Math.hypot(x-(s.a[0]+s.ux*t),y-(s.a[1]+s.uy*t)); }
function parNear(s,t){ // t sejajar s, berjarak selebar jalan, dan saling berhadapan
  if(Math.abs(s.ux*t.uy-s.uy*t.ux)>0.17) return false;
  const mx=(t.a[0]+t.b[0])/2-s.a[0], my=(t.a[1]+t.b[1])/2-s.a[1];
  const d=Math.abs(s.ux*my-s.uy*mx); if(d<ROADMIN||d>ROADMAX) return false;
  const t1=s.ux*(t.a[0]-s.a[0])+s.uy*(t.a[1]-s.a[1]), t2=s.ux*(t.b[0]-s.a[0])+s.uy*(t.b[1]-s.a[1]);
  return Math.min(s.L,Math.max(t1,t2))-Math.max(0,Math.min(t1,t2))>=Math.min(20,0.5*s.L,0.5*t.L);
}
function findRoads(polys,outline){ // jalan = garis yang punya pasangan sejajar (dua tepi jalan), di luar batas bidang
  const OS=segList([outline]); OS.forEach(s=>{ s.pi=-1; });
  const near=(x,y)=>{ let m=1e9; for(const s of OS) m=Math.min(m,pDist(x,y,s)); return m; };
  const rest=[];
  for(const p of polys){
    let cur=[];
    for(let i=1;i<p.length;i++){ const a=p[i-1], b=p[i];
      if(near(a[0],a[1])<2.5*EPS&&near(b[0],b[1])<2.5*EPS){ if(cur.length>1) rest.push(cur); cur=[]; continue; } // segmen yang menempel pada batas bidang (termasuk salinan batas yang masih bergelombang) bukan jalan
      if(!cur.length) cur=[a]; cur.push(b); }
    if(cur.length>1) rest.push(cur);
  }
  const RS=segList(rest), all=RS.concat(OS), tot=rest.map(()=>0), rd=rest.map(()=>0);
  for(const s of RS){ tot[s.pi]+=s.L; if(s.L<12) continue;
    for(const t of all){ if(t.pi===s.pi) continue; if(parNear(s,t)){ rd[s.pi]+=s.L; break; } } }
  return rest.filter((p,i)=>tot[i]>=40&&rd[i]>=0.5*tot[i]);
}
function simplifyOpenVW(P,T){
  const Q=P.slice(), tri=(a,b,c)=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/2;
  while(Q.length>2){ let mi=-1,ma=1e30;
    for(let i=1;i<Q.length-1;i++){ const a=tri(Q[i-1],Q[i],Q[i+1]); if(a<ma){ ma=a; mi=i; } }
    if(mi<0||ma>=T) break; Q.splice(mi,1); }
  return Q;
}
function cleanRing0(P,eps){ // luruskan gerigi pada poligon tertutup: gabungkan sisi pendek (titik potong sisi tetangga) dan buang titik yang hampir segaris
  if(P.length<5) return P;
  let V=P.slice(0,-1); if(V.length<4) return P;
  const ang=(a,b,c)=>{ const u=[b[0]-a[0],b[1]-a[1]], v=[c[0]-b[0],c[1]-b[1]]; return Math.abs(Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]))*180/Math.PI; };
  const dist=(a,b,c)=>{ const dx=c[0]-a[0], dy=c[1]-a[1], L=Math.hypot(dx,dy)||1e-9; return Math.abs((b[0]-a[0])*dy-(b[1]-a[1])*dx)/L; };
  for(let it=0;it<400&&V.length>3;it++){ const n=V.length;
    let bi=-1, bl=1e18; for(let i=0;i<n;i++){ const a=V[i], b=V[(i+1)%n], L=Math.hypot(a[0]-b[0],a[1]-b[1]); if(L<bl){ bl=L; bi=i; } }
    if(bl<2.5*eps){ const i=bi, a=V[(i+n-1)%n], b=V[i], c=V[(i+1)%n], d=V[(i+2)%n];
      const r=[b[0]-a[0],b[1]-a[1]], t2=[d[0]-c[0],d[1]-c[1]], den=r[0]*t2[1]-r[1]*t2[0]; let q=[(b[0]+c[0])/2,(b[1]+c[1])/2];
      if(Math.abs(den)>1e-9){ const t=((c[0]-a[0])*t2[1]-(c[1]-a[1])*t2[0])/den, X=[a[0]+t*r[0],a[1]+t*r[1]]; if(Math.hypot(X[0]-q[0],X[1]-q[1])<6*eps) q=X; }
      const nv=[]; for(let k=0;k<n;k++){ if(k===i) nv.push(q); else if(k!==(i+1)%n) nv.push(V[k]); }
      V=nv; continue; }
    let ch=false;
    for(let i=0;i<n;i++){ const a=V[(i+n-1)%n], b=V[i], c=V[(i+1)%n]; if(ang(a,b,c)<14&&dist(a,b,c)<2.5*eps){ V.splice(i,1); ch=true; break; } }
    if(!ch) break; }
  V.push([V[0][0],V[0][1]]); return V;
}
function straighten(V,closed,eps){ // luruskan kelokan kecil pada garis yang sebenarnya lurus, supaya tidak perlu dibenahi manual di CAD
  // Titik dibuang hanya bila belokannya landai (<=22 derajat) DAN simpangannya dari garis lurus
  // tetangganya <= 2,5*eps (eps mengikuti pengaturan Kerapian). Sudut asli yang landai tetapi
  // simpangannya besar, dan sisi pendek asli yang dalam, tetap dipertahankan.
  const tol=2.5*eps, minPts=closed?4:2;
  const ang=(a,b,c)=>{ const u=[b[0]-a[0],b[1]-a[1]], v=[c[0]-b[0],c[1]-b[1]]; return Math.abs(Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]))*180/Math.PI; };
  const dist=(a,b,c)=>{ const dx=c[0]-a[0], dy=c[1]-a[1], L=Math.hypot(dx,dy)||1e-9; return Math.abs((b[0]-a[0])*dy-(b[1]-a[1])*dx)/L; };
  let pts=V.slice();
  for(let it=0;it<500;it++){
    const n=pts.length; if(n<=minPts) break;
    const at=i=>pts[((i%n)+n)%n];
    let best=null; // kandidat dengan simpangan terkecil dibuang dulu, lalu dihitung ulang
    for(let i=closed?0:1;i<(closed?n:n-1);i++){
      const a=at(i-1), b=at(i), c=at(i+1), d=dist(a,b,c), an=ang(a,b,c);
      if(an<=22&&d<=tol){ const s=d/tol+an/44; if(!best||s<best.s) best={s,idx:[i]}; }
    }
    for(let i=closed?0:1;i<(closed?n:n-2);i++){ // pasangan titik berurutan pada satu garis/sudut
      const a=at(i-1), b=at(i), c=at(i+1), d=at(i+2), bc=Math.hypot(b[0]-c[0],b[1]-c[1]);
      if(bc>7*eps) continue;
      if(Math.hypot(b[0]-a[0],b[1]-a[1])<3*eps||Math.hypot(d[0]-c[0],d[1]-c[1])<3*eps) continue;
      if(ang(a,b,[b[0]+d[0]-c[0],b[1]+d[1]-c[1]])<=18){ // transisi pendek: garis bergeser sejajar lalu lurus lagi
        const m=Math.max(dist(a,c,b),dist(c,b,d)); // kedalaman geseran sejajarnya, bukan simpangan dari diagonal a-d (geseran asli yang dalam harus tetap ada)
        if(bc<=6*eps&&n-2>=minPts&&m<=tol&&(!best||m/tol<best.s)) best={s:m/tol,idx:[i,i+1]};
        continue;
      }
      // sudut terpotong miring kecil (chamfer hasil scan): ganti dua titiknya dengan titik potong
      // perpanjangan sisi sebelum dan sesudahnya, jadi sudutnya siku/tajam lagi. Sisi pendek asli
      // yang lebih panjang dari 7*eps, dan takik sejajar (garisnya tidak berpotongan), tetap ada.
      if(bc>7*eps||Math.hypot(b[0]-a[0],b[1]-a[1])<6*eps||Math.hypot(d[0]-c[0],d[1]-c[1])<6*eps) continue;
      const sgn=(p,q,r)=>Math.sign((q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]));
      if(!sgn(a,b,c)||sgn(a,b,c)!==sgn(b,c,d)) continue;
      const r=[b[0]-a[0],b[1]-a[1]], t2=[d[0]-c[0],d[1]-c[1]], den=r[0]*t2[1]-r[1]*t2[0];
      if(Math.abs(den)<1e-9) continue;
      const t=((c[0]-a[0])*t2[1]-(c[1]-a[1])*t2[0])/den, q=[a[0]+t*r[0],a[1]+t*r[1]];
      if(Math.hypot(q[0]-b[0],q[1]-b[1])>6*eps||Math.hypot(q[0]-c[0],q[1]-c[1])>6*eps) continue;
      const s=bc/(7*eps);
      if(!best||s<best.s) best={s,idx:[i,i+1],pt:q};
    }
    if(!best) break;
    const drop=new Set(best.idx.map(i=>((i%n)+n)%n));
    const first=((best.idx[0]%n)+n)%n, atPos=pts.filter((_,i)=>i<first&&!drop.has(i)).length;
    pts=pts.filter((_,i)=>!drop.has(i));
    if(best.pt) pts.splice(atPos,0,best.pt);
  }
  return pts;
}
function straightenOpen(P,eps){ return P.length<3?P:straighten(P,false,eps); }
function straightenRing(P,eps){ if(P.length<6) return P; const V=straighten(P.slice(0,-1),true,eps); V.push([V[0][0],V[0][1]]); return V; }
function fitCollapseOpen(P,eps){ // runtuhan garis lurus: bila semua titik satu ruas menyimpang <= 2,2*eps dari garis
  // lurus terbaiknya (fit total least squares), ruas itu jadi satu segmen lurus. Ini menangkap gelombang
  // scan naik-turun yang simpangan titik-ke-titiknya besar, tetapi simpangannya dari garis lurus kecil.
  // Ruas yang menyimpang lebih dari itu dipecah di titik terjauh dari tali busurnya, jadi belokan asli
  // dan lengkungan tetap dipertahankan sebagai titik sudut.
  if(P.length<3) return P;
  const tol=2.2*eps;
  const rec=(s,e)=>{
    if(e-s<2) return P.slice(s,e+1);
    let cx=0,cy=0; for(let i=s;i<=e;i++){ cx+=P[i][0]; cy+=P[i][1]; } cx/=(e-s+1); cy/=(e-s+1);
    let sxx=0,syy=0,sxy=0;
    for(let i=s;i<=e;i++){ const dx=P[i][0]-cx, dy=P[i][1]-cy; sxx+=dx*dx; syy+=dy*dy; sxy+=dx*dy; }
    const th=0.5*Math.atan2(2*sxy,sxx-syy), nx=-Math.sin(th), ny=Math.cos(th);
    let md=0; for(let i=s;i<=e;i++) md=Math.max(md,Math.abs((P[i][0]-cx)*nx+(P[i][1]-cy)*ny));
    if(md<=tol) return [P[s],P[e]];
    const a=P[s], b=P[e], dx=b[0]-a[0], dy=b[1]-a[1], L=Math.hypot(dx,dy)||1e-9;
    let mi=-1; md=-1;
    for(let i=s+1;i<e;i++){ const d=Math.abs((P[i][0]-a[0])*dy-(P[i][1]-a[1])*dx)/L; if(d>md){ md=d; mi=i; } }
    if(mi<0) return [P[s],P[e]];
    return rec(s,mi).concat(rec(mi,e).slice(1));
  };
  return rec(0,P.length-1);
}
function fitCollapseRing(P,eps){ // sama, tetapi per sisi di antara sudut asli (belokan >= 30 derajat); sudutnya tidak digeser
  if(P.length<7) return P;
  const V=P.slice(0,-1), n=V.length, corners=[];
  for(let i=0;i<n;i++){ const a=V[(i+n-1)%n], b=V[i], c=V[(i+1)%n];
    const u=[b[0]-a[0],b[1]-a[1]], v=[c[0]-b[0],c[1]-b[1]];
    if(Math.abs(Math.atan2(u[0]*v[1]-u[1]*v[0],u[0]*v[0]+u[1]*v[1]))*180/Math.PI>=30) corners.push(i); }
  if(corners.length<2) return P;
  const out=[];
  for(let k=0;k<corners.length;k++){
    const s=corners[k], e=corners[(k+1)%corners.length], chain=[];
    for(let i=s;;i=(i+1)%n){ chain.push(V[i]); if(i===e) break; }
    const col=fitCollapseOpen(chain,eps);
    out.push(...(k?col.slice(1):col));
  }
  if(out.length>1&&out[0][0]===out[out.length-1][0]&&out[0][1]===out[out.length-1][1]) out.pop();
  out.push([out[0][0],out[0][1]]);
  return out;
}
function cleanRing(P,eps){ if(P.length<5) return P; const A=cleanRing0(P,eps), B=rdp(A,1.6*eps);
  return straightenRing(fitCollapseRing(straightenRing(B.length>=5?cleanRing0(B,eps):A,eps),eps),eps); } // bersihkan, sederhanakan, lalu luruskan kelokan kecil dan runtuhkan gelombang scan jadi sisi lurus
function simplifyVW(P,T){ // buang titik yang hanya bikin gerigi/duri (segitiga terkecil dulu)
  const Q=P.slice(0,-1);
  const tri=(a,b,c)=>Math.abs((b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]))/2;
  while(Q.length>3){
    let mi=-1,ma=1e30;
    for(let i=0;i<Q.length;i++){ const a=tri(Q[(i+Q.length-1)%Q.length],Q[i],Q[(i+1)%Q.length]); if(a<ma){ ma=a; mi=i; } }
    if(ma>=T) break;
    Q.splice(mi,1);
  }
  Q.push(Q[0]); return Q;
}
function parcelOutline(sk,W,H){
  let cur=sk;
  for(let r=0;r<=4;r++){
    if(r) cur=dilate(cur,W,H);
    const reg=bestRegion(cur,W,H); if(!reg) continue;
    const m=new Uint8Array(W*H);
    for(let p=0;p<m.length;p++) if(reg[p]) m[p]=1;
    for(let p=0;p<m.length;p++){ if(!cur[p]||m[p]) continue; const x=p%W,y=(p-x)/W; let adj=false;
      for(let dy=-1;dy<=1&&!adj;dy++){ const yy=y+dy; if(yy<0||yy>=H) continue;
        for(let dx=-1;dx<=1;dx++){ const xx=x+dx; if(xx>=0&&xx<W&&reg[yy*W+xx]){ adj=true; break; } } }
      if(adj) m[p]=2; }
    const c=mooreTrace(m,W,H); if(!c||c.length<8) continue;
    const poly=cleanRing(simplifyVW(rdp(c,EPS),VWA),EPS); if(poly.length>=4) return {poly,dil:r};
  }
  return null;
}
function polyArea(P){ let a=0; const n=P.length; for(let i=0;i<n;i++){ const j=(i+1)%n; a+=P[i][0]*P[j][1]-P[j][0]*P[i][1]; } return Math.abs(a)/2; }
function inPoly(P,x,y){ let c=false; for(let i=0,j=P.length-1;i<P.length;j=i++){ if((P[i][1]>y)!==(P[j][1]>y)&&x<(P[j][0]-P[i][0])*(y-P[i][1])/(P[j][1]-P[i][1])+P[i][0]) c=!c; } return c; }
function labelPt(P){ // titik di dalam bidang: centroid, atau titik terdalam bila centroid di luar
  let a=0,cx=0,cy=0; const n=P.length;
  for(let i=0;i<n;i++){ const j=(i+1)%n, f=P[i][0]*P[j][1]-P[j][0]*P[i][1]; a+=f; cx+=(P[i][0]+P[j][0])*f; cy+=(P[i][1]+P[j][1])*f; }
  if(Math.abs(a)>1e-9){ cx/=3*a; cy/=3*a; if(inPoly(P,cx,cy)) return [cx,cy]; }
  let x0=1e18,y0=1e18,x1=-1e18,y1=-1e18; P.forEach(([x,y])=>{ x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y); });
  let best=[(x0+x1)/2,(y0+y1)/2], bd=-1;
  for(let i=1;i<30;i++) for(let j=1;j<30;j++){ const x=x0+(x1-x0)*i/30, y=y0+(y1-y0)*j/30; if(!inPoly(P,x,y)) continue;
    let d=1e18; for(const q of P) d=Math.min(d,Math.hypot(q[0]-x,q[1]-y)); if(d>bd){ bd=d; best=[x,y]; } }
  return best;
}

let FILEROWS=null;
const ALIAS={halaman_sketsa:['halamansketsa','halaman','hal','page','halamanpdf'],nib:['nib','nomoridentifikasibidang'],
  no_su:['nosu','nomorsu','su','suratukur','nomorsuratukur'],kotak:['kotak'],luas:['luas','luasm2','luassu'],
  pemohon:['pemohon','nama','namapemohon','pemegang','namapemegang','pemilikpertama','pemilikakhir','pemilik'],putar:['putar'],
  no_hak:['nohak','nomorhak','nomerhak','hak','nohakmilik']};
function normHead(h){ const k=String(h||'').toLowerCase().replace(/[^a-z0-9]/g,''); if(!k) return null;
  for(const f in ALIAS) if(f.replace(/_/g,'')===k||ALIAS[f].includes(k)) return f; return null; }
function splitCSV(l,d){ const o=[]; let c='',q=false;
  for(let i=0;i<l.length;i++){ const ch=l[i];
    if(q){ if(ch==='"'){ if(l[i+1]==='"'){ c+='"'; i++; } else q=false; } else c+=ch; }
    else if(ch==='"') q=true; else if(ch===d){ o.push(c); c=''; } else c+=ch; }
  o.push(c); return o.map(x=>x.trim()); }
function normNib(s){ const d=String(s).replace(/\D/g,''); if(d.length>0&&d.length<=5) return d.padStart(5,'0'); return d.length===13?d.replace(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{5})$/,'$1.$2.$3.$4.$5'):String(s).trim(); }
function normLuas(s){ let t=String(s).replace(/[^\d.,]/g,''); if(/^\d{1,3}(\.\d{3})+$/.test(t)) t=t.replace(/\./g,''); else t=t.replace(',','.'); return t; }
function loadXLSX(){ return new Promise((res,rej)=>{ if(window.XLSX) return res(); const sc=document.createElement('script');
  sc.src='https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'; sc.onload=res;
  sc.onerror=()=>rej(new Error('pembaca Excel tidak bisa dimuat (perlu internet); simpan Excel sebagai CSV')); document.head.appendChild(sc); }); }
async function readDataFile(file){
  let table; NIBASLI={};
  if(/\.xlsx?$/i.test(file.name)){ await loadXLSX(); const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
    table=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:false,defval:''}); }
  else{ const t=(await file.text()).replace(/^\ufeff/,''), L=t.split(/\r?\n/).filter(l=>l.trim()), h=L[0]||'';
    const d=(h.match(/;/g)||[]).length>(h.match(/,/g)||[]).length?';':(h.includes('\t')?'\t':',');
    table=L.map(l=>splitCSV(l,d)); }
  let hi=-1, map=null;
  for(let i=0;i<Math.min(table.length,15);i++){ const m=table[i].map(normHead); if(m.filter(Boolean).length>=2){ hi=i; map=m; break; } }
  if(hi<0) throw new Error('baris judul kolom tidak ditemukan (butuh kolom seperti nib, no_su, luas, pemohon)');
  const rows=[];
  for(const r of table.slice(hi+1)){ const o={};
    map.forEach((f,i)=>{ if(f&&r[i]!==undefined&&String(r[i]).trim()!=='') o[f]=String(r[i]).trim(); });
    if(o.nib){ const raw=o.nib; o.nib=normNib(o.nib); NIBASLI[o.nib]=raw; } if(o.luas) o.luas=normLuas(o.luas); if(o.pemohon) o.pemohon=o.pemohon.replace(/[;\r\n]+/g,' ').replace(/\s+/g,' ').trim();
    if(o.nib||o.no_su) rows.push(o); }
  return rows;
}
function setCSV(rows){ const c=v=>String(v||'').replace(/[,\r\n]+/g,' ').trim();
  $('csv').value=[CSVHEAD].concat(rows.map(r=>['halaman_sketsa','nib','no_su','kotak','luas','pemohon','putar','no_hak'].map(h=>c(r[h])).join(','))).join('\n')+'\n'; }
function mergeFile(log){ // cocokkan baris file dengan hasil scan: NIB -> nomor SU -> 5 digit NIB (selisih max 1 digit)
  if(!FILEROWS) return;
  const cur=parseCSV($('csv').value);
  const key=r=>String(r.nib||'').replace(/\D/g,''), suk=r=>String(r.no_su||'').toLowerCase().replace(/\s+/g,'');
  const nm=v=>String(v||'').toLowerCase().replace(/[\s.,]/g,'');
  if(!cur.length){
    setCSV(FILEROWS);
    log(`Tabel diisi dari file: ${FILEROWS.length} baris.`+(FILEROWS.some(r=>!r.halaman_sketsa)?' File tidak punya kolom halaman_sketsa: klik "Muat data dari PDF" atau Proses agar halaman dicocokkan.':''));
    return;
  }
  const used=new Set(); let ok=0;
  const out=cur.map(c=>{
    const k=key(c); let idx=-1;
    if(k) idx=FILEROWS.findIndex((r,i)=>!used.has(i)&&key(r)===k);
    if(idx<0&&suk(c)) idx=FILEROWS.findIndex((r,i)=>!used.has(i)&&suk(r)&&suk(r)===suk(c));
    if(idx<0&&k.length>=5){ const cand=[]; FILEROWS.forEach((r,i)=>{ if(used.has(i)) return; const a=key(r).slice(-5), b=k.slice(-5);
        if(a.length===5){ let d=0; for(let j=0;j<5;j++) if(a[j]!==b[j]) d++; if(d<=1) cand.push(i); } });
      if(cand.length===1) idx=cand[0]; }
    if(idx<0){ log(`!! ${c.nib||c.no_su||'(baris tanpa NIB)'}: tidak ada di file`); return c; }
    used.add(idx); ok++;
    const f=FILEROWS[idx], row={...c};
    for(const h of ['nib','no_su','kotak','luas','pemohon','no_hak','putar']){
      if(f[h]===undefined) continue;
      if(c[h]&&!['no_hak','putar'].includes(h)&&nm(c[h])!==nm(f[h])) log(`!! ${c.nib||f.nib}: ${h} scan "${c[h]}" beda dengan file "${f[h]}" (dipakai: file)`);
      row[h]=f[h]; }
    return row; });
  FILEROWS.forEach((r,i)=>{ if(!used.has(i)) log(`!! file: ${r.nib||r.no_su} tidak ditemukan di hasil scan`); });
  setCSV(out); log(`Pencocokan file: ${ok} dari ${cur.length} bidang cocok.`);
}
const CSVHEAD='halaman_sketsa,nib,no_su,kotak,luas,pemohon,putar,no_hak';
const OCR={worker:null,tw:null,on:false};
function parseSU(t){ // ambil data dari teks halaman Surat Ukur
  const o={}; let m;
  m=t.match(/(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{2})\s*\.\s*(\d{5})/); if(m) o.nib=m.slice(1,6).join('.');
  m=t.match(/(\d{1,5})\s*\/\s*([A-Za-z]+)\s*\/\s*((?:19|20)\d\d)/); if(m) o.no_su=m[1]+'/'+m[2]+'/'+m[3];
  m=t.match(/Kotak\s*[:.]?\s*([A-Z])\s*(?:-\s*([A-Z]))?\s*\/\s*(\d+)(?:\s*-\s*(\d+))?/i);
  if(m) o.kotak=m[1].toUpperCase()+(m[2]?'-'+m[2].toUpperCase():'')+'/'+m[3]+(m[4]?'-'+m[4]:'');
  m=t.match(/(\d[\d.,]{2,8})\s*M\S{0,2}\s*\(/i); if(m) o.luas=m[1].replace(/[.,]/g,'');
  m=t.match(/([A-Za-z][A-Za-z.'’ ]{1,60}?)\s*\(\s*Pemohon\s*\)/i); if(m) o.pemohon=m[1].replace(/^.*\bbatas\b\s*[:.]?\s*/i,'').trim();
  return o;
}
let NBALLOW=null; // 5 digit terakhir NIB dari Excel: hanya angka ini yang dianggap nomor tetangga
const hd5=(x,y)=>{ let c=0; for(let i=0;i<5;i++) if(x[i]!==y[i]) c++; return c; };
// Excel = sumber data. OCR hanya membaca bagian atas halaman untuk menemukan NIB / No. SU,
// lalu halaman itu (+ halaman sketsa sesudahnya) ditempelkan ke baris Excel yang cocok.
async function readPagesForExcel(rows,log){
  const key=r=>String(r.nib||'').replace(/\D/g,''), suk=r=>String(r.no_su||'').toLowerCase().replace(/\s+/g,'');
  const rest=rows.map(r=>({...r})), done=new Array(rest.length).fill(false), skip=new Set(), N=pdf.numPages;
  rest.forEach((r,i)=>{ const p=parseInt(r.halaman_sketsa,10); if(p>0){ done[i]=true; skip.add(p-1); skip.add(p-2); } });
  // nomor SU: angka sebelum '/NamaDesa/' (tahun sering rusak/tulisan tangan, jadi tidak wajib)
  const suNum=v=>{ const m=String(v||'').match(/(\d{1,5})\s*\/\s*[A-Za-z][A-Za-z .]{2,}\s*\/?/)||String(v||'').match(/(\d{3,5})\s*\/\s*(?:19|20)\d\d/); return m?m[1].padStart(5,'0'):''; };
  const letters=v=>String(v||'').toUpperCase().replace(/[^A-Z]/g,'');
  const fmtLuas=n=>{ const d=String(n).replace(/\D/g,''); return d.length>3?[d, d.replace(/\B(?=(\d{3})+(?!\d))/g,'.')]:[d]; };
  const nibNear=t=>{ const m=t.match(/N\s*[I1l]\s*B[^0-9]{0,8}([0-9][0-9 .\-:,]{6,26})/i); return m?m[1].replace(/\D/g,''):''; };
  // skor baris Excel terhadap teks OCR: No.SU (4, mirip 2), NIB persis (3), NIB di baris NIB mirip 1 digit (2), luas (3), nama (3)
  const scoreRow=(r,t)=>{
    const dg=t.replace(/\D/g,''), L=letters(t), n5=key(r).slice(-5), su=suNum(r.no_su);
    let sc=0, why=[];
    const ps=suNum(t);
    if(su&&ps){ if(su===ps){ sc+=4; why.push('SU'); } else if(hd5(su,ps)<=1){ sc+=2; why.push('SU~'); } }
    if(n5.length===5){
      if(dg.includes(n5)){ sc+=3; why.push('NIB'); }
      else { const nn=nibNear(t), tail=nn.slice(-5); if(tail.length===5&&hd5(tail,n5)<=1){ sc+=2; why.push('NIB~'); } else if(nn.length>=4&&nn.slice(-4)===n5.slice(0,4)){ sc+=1; why.push('NIB4'); } }
    }
    if(r.luas){ const ok=fmtLuas(r.luas).some(f=>new RegExp('(^|\\D)'+f.replace(/\./g,'\\.')+'(\\D|$)').test(t)); if(ok){ sc+=3; why.push('luas'); } }
    const nm=letters(r.pemohon); if(nm.length>=4&&L.includes(nm)){ sc+=3; why.push('nama'); }
    return {sc,why:why.join('+')};
  };
  // Tiap halaman informasi di-OCR, tiap baris Excel diberi skor. Lalu dipilih rangkaian pasangan (halaman -> baris Excel) dengan
  // urutan baris MENAIK dan total skor terbesar (DP). Hit palsu karena OCR buruk (mis. nama umum / angka kebetulan sama) melanggar urutan dan tersingkir.
  let ocrBand=0, ocrFull=0;
  const miss=[], texts={}, pages=[], cands=[];
  const exactNibRe=/(^|\+)NIB(\+|$)/;
  const scoreAll=t=>{ const o=[]; for(let i=0;i<rest.length;i++){ if(done[i]) continue; const x=scoreRow(rest[i],t); if(x.sc>=2) o.push({row:i,sc:x.sc,why:x.why,w:x.sc+(exactNibRe.test(x.why)?0.5:0)}); } return o; };
  for(let i=0;i+1<N;i+=2){
    if(skip.has(i)) continue;
    if(done.every(Boolean)){ break; }
    await tick();
    log(`OCR halaman ${i+1} dari ${N} (sekitar ${Math.ceil((N-i)/2)} lagi)...`); const pg=await renderPage(i);
    let t='', c=[];
    try{ t=(await OCR.tw.recognize(pg.canvas,{rectangle:{left:0,top:0,width:pg.W,height:Math.round(pg.H*0.4)}})).data.text||''; ocrBand++; c=scoreAll(t); }catch(e){}
    if(!c.some(x=>x.sc>=6)){ try{ const t2=(await OCR.tw.recognize(pg.canvas)).data.text||''; ocrFull++; const c2=scoreAll(t2); t=t2;
        const m=new Map(); c.concat(c2).forEach(x=>{ const o=m.get(x.row); if(!o||x.w>o.w) m.set(x.row,x); }); c=[...m.values()]; }catch(e){} }
    log(`  halaman ${i+1}: ${c.length?c.length+' kandidat baris Excel':'belum ada kandidat'}`); texts[i]=t; pages.push(i); cands.push(c.filter(x=>x.sc>=5||/(^|\+)(NIB|SU|luas|nama)(\+|$)/.test(x.why))); // bukti hanya 'mirip' (SU~/NIB~) tidak cukup
  }
  const nodes=[]; cands.forEach((c,pi)=>c.forEach(x=>nodes.push({pi,row:x.row,w:x.w,why:x.why,sc:x.sc,best:x.w,prev:-1})));
  nodes.sort((a,b)=>a.pi-b.pi||a.row-b.row);
  for(let a=0;a<nodes.length;a++) for(let b=0;b<a;b++){ if(nodes[b].pi<nodes[a].pi&&nodes[b].row<nodes[a].row){ const pen=Math.min(3,0.3*Math.abs((nodes[a].row-nodes[b].row)-(nodes[a].pi-nodes[b].pi))); // baris Excel biasanya naik ~1 per halaman
    const v=nodes[b].best+nodes[a].w-pen; if(v>nodes[a].best){ nodes[a].best=v; nodes[a].prev=b; } } }
  let endK=-1; nodes.forEach((n,k)=>{ if(endK<0||n.best>nodes[endK].best) endK=k; });
  const chosen=new Map(); for(let k=endK;k>=0;k=nodes[k].prev) chosen.set(nodes[k].pi,nodes[k]);
  pages.forEach((i,pi)=>{
    const n=chosen.get(pi); if(!n){ miss.push(i); return; }
    done[n.row]=true; rest[n.row].halaman_sketsa=String(i+2); rest[n.row]._by=n.why; rest[n.row]._pg=i;
    log(`halaman ${i+1}-${i+2}: ${rest[n.row].nib||rest[n.row].no_su} cocok (via ${n.why} skor ${n.sc})`);
  });
  // halaman yang tersisa tetapi punya bukti sangat kuat pada baris yang belum dipakai (urutan tidak menaik)
  for(const i of miss.slice()){ const pi=pages.indexOf(i); const c=cands[pi].filter(x=>!done[x.row]&&x.sc>=8).sort((a,b)=>b.w-a.w);
    if(c.length&&(c.length===1||c[0].w>c[1].w)){ const x=c[0]; done[x.row]=true; rest[x.row].halaman_sketsa=String(i+2); rest[x.row]._pg=i; miss.splice(miss.indexOf(i),1);
      log(`?? halaman ${i+1}-${i+2} dipasangkan ke ${rest[x.row].nib||rest[x.row].no_su} (bukti kuat ${x.why}, urutan tidak menaik) - periksa`); } }
  // putaran 2: halaman yang belum cocok dicari hanya di antara baris Excel milik halaman tetangga yang sudah cocok
  if(miss.length){
    const anchors=rest.map((r,i)=>({i,p:r._pg})).filter(a=>a.p!==undefined).sort((a,b)=>a.p-b.p);
    const still=[], gapC={};
    for(const pgI of miss){
      const prev=[...anchors].reverse().find(a=>a.p<pgI), next=anchors.find(a=>a.p>pgI);
      let lo=prev?prev.i:-1, hi=next?next.i:rest.length; if(hi<lo){ const x=lo; lo=hi; hi=x; }
      const cand=[]; for(let i=lo+1;i<hi;i++) if(!done[i]) cand.push(i);
      const gapPages=miss.filter(q=>(!prev||q>prev.p)&&(!next||q<next.p));
      let pick=-1, how='';
      const oN=parseSU(texts[pgI]||'').nib, tN=String(oN||'').replace(/\D/g,'').slice(-5);
      const nibOk=ri=>{ if(tN.length!==5) return true; if(tN===key(rest[ri]).slice(-5)) return true; return /(^|\+)(SU|luas|nama)(\+|$)/.test(scoreRow(rest[ri],texts[pgI]||'').why); }; // NIB terbaca jelas tapi beda: perlu bukti lain
      if(cand.length&&cand.length===gapPages.length){ pick=cand[gapPages.indexOf(pgI)]; how='urutan di antara halaman tetangga'; if(!nibOk(pick)) pick=-1; }
      else if(cand.length){ let b=-1,bs=0,sec=0; cand.forEach(i=>{ const x=scoreRow(rest[i],texts[pgI]||''); if(x.sc>bs){ sec=bs; bs=x.sc; b=i; } else if(x.sc>sec) sec=x.sc; });
        if(b>=0&&bs>=2&&bs>sec&&nibOk(b)){ pick=b; how='kandidat terbatas, skor '+bs; } }
      if(pick<0){ still.push(pgI); gapC[pgI]=cand; continue; }
      done[pick]=true; rest[pick].halaman_sketsa=String(pgI+2); rest[pick]._pg=pgI; anchors.push({i:pick,p:pgI}); anchors.sort((a,b)=>a.p-b.p);
      log(`?? halaman ${pgI+1}-${pgI+2} dipasangkan ke ${rest[pick].nib||rest[pick].no_su} (${how}) - periksa`);
    }
    miss.length=0; still.forEach(p=>miss.push(p));
    miss.forEach(pgI=>{ const o=parseSU(texts[pgI]||''); log(`halaman ${pgI+1}: tidak cocok dengan Excel (terbaca NIB: ${o.nib||'-'}, SU: ${o.no_su||'-'}; teks awal: \"${(texts[pgI]||'').replace(/\s+/g,' ').trim().slice(0,70)}\")${(gapC[pgI]||[]).length?` | baris Excel belum terpakai di sekitarnya: ${gapC[pgI].slice(0,4).map(i=>`${rest[i].nib||rest[i].no_su} (${rest[i].luas||'?'} m2, ${rest[i].pemohon||'?'})`).join('; ')}`:''}`); });
  }
  // cadangan: bila jumlah halaman yang gagal = jumlah baris Excel yang belum ketemu, pasangkan menurut urutan
  const left=rest.map((r,i)=>i).filter(i=>!done[i]);
  if(left.length&&miss.length===left.length){
    miss.forEach((pgI,k)=>{ const ri=left[k]; done[ri]=true; rest[ri].halaman_sketsa=String(pgI+2);
      log(`?? halaman ${pgI+1}-${pgI+2} dipasangkan ke ${rest[ri].nib||rest[ri].no_su} menurut URUTAN (OCR tidak cocok) - periksa`); });
  }
  rest.forEach((r,i)=>{ if(!done[i]) log(`!! Excel: ${r.nib||r.no_su} tidak ditemukan di PDF`); });
  log(`Pencocokan: ${done.filter(Boolean).length} dari ${rest.length} baris Excel punya halaman (OCR: ${ocrBand} halaman informasi dibaca bagian atas, ${ocrFull} dibaca penuh).`);
  return rest.filter((r,i)=>done[i]);
}
async function readAllSU(csvRows,log){ // tiap halaman: jenis (data SU / sketsa), lalu baca data SU
  const byNib={}; csvRows.forEach(r=>{ if(r.nib) byNib[r.nib]=r; });
  const N=pdf.numPages, info=[], out=[];
  for(let i=0;i<N;i++){
    await tick();
    const pg=await renderPage(i); let band='', type, o=null;
    try{ band=(await OCR.tw.recognize(pg.canvas,{rectangle:{left:0,top:0,width:pg.W,height:Math.round(pg.H*0.3)}})).data.text||''; }catch(e){}
    type=/SURAT\s*UKUR|DAFTAR\s*ISIAN|\bNIB\b/i.test(band)?'data':/SKALA/i.test(band)?'sketch':(i%2===0?'data':'sketch');
    if(type==='sketch'){ const sm=band.match(/SKALA\s*1\s*[:;.]?\s*(\d{3,5})/i); if(sm&&+sm[1]!==(+$('scale').value)) log(`!! halaman ${i+1}: skala terbaca 1:${sm[1]}, kolom Skala = ${$('scale').value}`); }
    if(type==='data'){ try{ o=parseSU((await OCR.tw.recognize(pg.canvas)).data.text||''); }catch(e){ o={}; } }
    info.push({type,o});
    log(`halaman ${i+1}: ${type==='data'?'data SU':'sketsa'}${o&&o.nib?'  NIB '+o.nib:''}`);
  }
  for(let i=0;i<N;i++){
    if(info[i].type!=='data') continue;
    const j=i+1; if(!(j<N&&info[j].type==='sketch')){ log(`!! halaman ${i+1}: tidak diikuti halaman sketsa`); continue; }
    const o=info[i].o||{}, miss=['nib','no_su','kotak','luas','pemohon'].filter(k=>!o[k]);
    const row={halaman_sketsa:String(j+1),nib:o.nib||('HAL'+(i+1)),no_su:o.no_su||'',kotak:o.kotak||'',luas:o.luas||'',pemohon:o.pemohon||'',putar:'',no_hak:''};
    const c=byNib[row.nib]; if(c) for(const k in c) if(k!=='halaman_sketsa'&&c[k]!=='') row[k]=c[k]; // CSV = koreksi manual
    if(miss.length) log(`!! halaman ${i+1} (${row.nib}): ${miss.join(', ')} tidak terbaca, isi lewat CSV`);
    out.push(row);
  }
  log(`Data dari halaman SU: ${out.length} bidang`);
  return out;
}
async function loadSUToCSV(log){ // Excel + scan PDF -> isi tabel CSV
  if(!OCR.tw){ await loadTess(); OCR.tw=await mkWorker(); await OCR.tw.setParameters({tessedit_pageseg_mode:'6'}); }
  if(FILEROWS){ const rows=await readPagesForExcel(FILEROWS,log); setCSV(rows); return rows; }
  const rows=await readAllSU([],log), c=v=>String(v||'').replace(/[,\r\n]+/g,' ').trim();
  $('csv').value=[CSVHEAD].concat(rows.map(r=>[r.halaman_sketsa,r.nib,r.no_su,r.kotak,r.luas,r.pemohon,r.putar,r.no_hak].map(c).join(','))).join('\n')+'\n';
  mergeFile(log);
  return parseCSV($('csv').value);
}
function loadTess(){ return new Promise((res,rej)=>{ if(window.Tesseract) return res(); const sc=document.createElement('script');
  sc.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'; sc.onload=res; sc.onerror=()=>rej(new Error('tesseract.js tidak bisa dimuat (perlu internet)')); setTimeout(()=>rej(new Error('tesseract.js tidak termuat dalam 30 detik (perlu internet ke cdn.jsdelivr.net)')),30000); document.head.appendChild(sc); }); }
async function ocrWords(bw,W,H,lab,skip,cr){ // baca angka 5 digit (nomor tetangga) hanya di area gambar; hanya angka yang ada di Excel
  const ox=cr?cr.x0:0, oy=cr?cr.y0:0, cw=cr?cr.w:W, ch=cr?cr.h:H;
  const c=document.createElement('canvas'); c.width=cw; c.height=ch; const g=c.getContext('2d'), im=g.createImageData(cw,ch), d=im.data;
  for(let y=0;y<ch;y++){ const so=(y+oy)*W+ox, dO=y*cw*4; for(let x=0;x<cw;x++){ const i=so+x, j=dO+x*4; const v=(bw[i]&&lab[i]!==skip)?0:255; d[j]=d[j+1]=d[j+2]=v; d[j+3]=255; } }
  g.putImageData(im,0,0);
  const r=await OCR.worker.recognize(c), out=[], useAllow=NBALLOW&&NBALLOW.size>0;
  for(const w of (r.data.words||[])){ const t=(w.text||'').replace(/\D/g,''); if(t.length!==5||!(w.confidence>40)) continue;
    if(useAllow&&!NBALLOW.has(t)){ let n=0; NBALLOW.forEach(k=>{ if(hd5(k,t)===1) n++; }); if(n!==1) continue; }
    const b=w.bbox; out.push({t,x:(b.x0+b.x1)/2+ox,y:(b.y0+b.y1)/2+oy}); }
  return out;
}
const MINE=8, TOLD=4, MINSHARE=10;
function edges(O){ const E=[]; for(let i=0;i<O.length-1;i++){ const a=O[i],b=O[i+1],dx=b[0]-a[0],dy=b[1]-a[1],L=Math.hypot(dx,dy); if(L>=MINE) E.push({a,b,L,ux:dx/L,uy:dy/L}); } return E; }
function kotakOf(s){ const m=/^([A-Z])(?:-([A-Z]))?\/(\d+)(?:-(\d+))?$/i.exec(String(s||'').trim()); if(!m) return null;
  const c0=m[1].toUpperCase().charCodeAt(0), c1=(m[2]||m[1]).toUpperCase().charCodeAt(0), r0=+m[3], r1=+(m[4]||m[3]);
  return {c0:Math.min(c0,c1),c1:Math.max(c0,c1),r0:Math.min(r0,r1),r1:Math.max(r0,r1)}; }
function kNear(a,b){ if(!a||!b) return true; return Math.max(a.c0,b.c0)-Math.min(a.c1,b.c1)<=1&&Math.max(a.r0,b.r0)-Math.min(a.r1,b.r1)<=1; }
function shareLen(EA,EB,dx,dy){ let s=0;
  for(const a of EA) for(const b of EB){
    if(a.ux*b.ux+a.uy*b.uy>-0.98) continue; // harus berlawanan arah
    const px=b.a[0]+dx-a.a[0], py=b.a[1]+dy-a.a[1], qx=b.b[0]+dx-a.a[0], qy=b.b[1]+dy-a.a[1];
    if(Math.abs(a.ux*py-a.uy*px)>TOLD||Math.abs(a.ux*qy-a.uy*qx)>TOLD) continue;
    const t1=a.ux*px+a.uy*py, t2=a.ux*qx+a.uy*qy;
    s+=Math.max(0,Math.min(a.L,Math.max(t1,t2))-Math.max(0,Math.min(t1,t2)));
  }
  return s; }
function bestShift(A,B,ok){ // geser B (A diam) supaya sisi B menempel di sisi A
  let best={s:0,dx:0,dy:0};
  for(const ea of A.E) for(const eb of B.E){
    if(ea.ux*eb.ux+ea.uy*eb.uy>-0.98) continue;
    const cs=[[(ea.a[0]+ea.b[0]-eb.a[0]-eb.b[0])/2,(ea.a[1]+ea.b[1]-eb.a[1]-eb.b[1])/2],[ea.b[0]-eb.a[0],ea.b[1]-eb.a[1]],[ea.a[0]-eb.b[0],ea.a[1]-eb.b[1]]];
    for(const [dx,dy] of cs){ const s=shareLen(A.E,B.E,dx,dy); if(s<=best.s) continue;
      if(ok&&!ok(dx,dy)) continue; // arah tetangga harus sesuai tulisan di gambar
      if(inPoly(A.O,B.pt[0]+dx,B.pt[1]+dy)||inPoly(B.O,A.pt[0]-dx,A.pt[1]-dy)) continue; // saling menimpa
      best={s,dx,dy}; }
  }
  return best; }
function describeNb(items,log){ // arah + nomor tetangga sesuai tulisan di gambar (sketsa sudah menghadap utara)
  const last5=it=>String(it.r.nib||it.r.no_su||'').split('.').pop(), idx={};
  items.forEach((it,i)=>{ idx[last5(it)]=i; });
  const keys=Object.keys(idx).filter(k=>k.length===5);
  const hd=(x,y)=>{ let c=0; for(let i=0;i<5;i++) if(x[i]!==y[i]) c++; return c; };
  const names=['T','TL','U','BL','B','BD','S','TG']; // timur, timur laut, utara, barat laut, barat, barat daya, selatan, tenggara
  for(const it of items){
    const pc=it.O?labelPt(it.O):[(it.mn[0]+it.mx[0])/2,(it.mn[1]+it.mx[1])/2];
    for(const q of (it.nb||[])){
      let j=idx[q.n5]; if(j===undefined){ const c=keys.filter(k=>hd(k,q.n5)===1); j=c.length===1?idx[c[0]]:-1; }
      q.j=j; q.show=j>=0?last5(items[j]):q.n5;
      const a=Math.atan2(q.pt[1]-pc[1],q.pt[0]-pc[0])*180/Math.PI; q.dir=names[((Math.round(a/45)%8)+8)%8];
    }
    it.nbs=(it.nb||[]).map(q=>q.dir+' '+q.show).join('; ');
    log(`tetangga ${last5(it)}: ${it.nbs||'(tidak ada nomor terbaca)'}`);
  }
}
function assemble(items,gap,log){
  const n=items.length;
  const D=items.map(it=>it.O?{E:edges(it.O),O:it.O,pt:labelPt(it.O)}:null);
  // nomor tetangga yang tertulis di gambar -> indeks bidang + arah tulisan dari pusat bidang
  const last5=it=>String(it.r.nib||it.r.no_su||'').split('.').pop(), idx={};
  items.forEach((it,i)=>{ idx[last5(it)]=i; });
  const keys=Object.keys(idx).filter(k=>k.length===5);
  const hd=(x,y)=>{ let c=0; for(let i=0;i<5;i++) if(x[i]!==y[i]) c++; return c; };
  const resolve=t=>{ if(idx[t]!==undefined) return idx[t]; const c=keys.filter(k=>hd(k,t)===1); return c.length===1?idx[c[0]]:-1; };
  const nbr=items.map(()=>new Map());
  items.forEach((it,i)=>{ if(!D[i]) return; for(const q of (it.nb||[])){ const j=resolve(q.n5); if(j<0||j===i||nbr[i].has(j)) continue;
    const vx=q.pt[0]-D[i].pt[0], vy=q.pt[1]-D[i].pt[1], L=Math.hypot(vx,vy)||1; nbr[i].set(j,[vx/L,vy/L]); } });
  const haveNb=nbr.some(m=>m.size>0), useNb=false&&haveNb;
  if(false&&!haveNb) log('!! nomor tetangga tidak terbaca (OCR), pencocokan hanya dari bentuk sisi');
  if(useNb) log('Tetangga dari gambar: '+items.map((it,i)=>last5(it)+'->'+[...nbr[i].keys()].map(j=>last5(items[j])).join('/')).filter(t=>!t.endsWith('->')).join('  '));
  const S=items.map(()=>[]);
  for(let a=0;a<n;a++) for(let b=a+1;b<n;b++){
    if(!D[a]||!D[b]||(useNb&&!nbr[a].has(b)&&!nbr[b].has(a))){ S[a][b]=S[b][a]={s:0,dx:0,dy:0}; continue; }
    const ua=nbr[a].get(b), ub=nbr[b].get(a);
    const ok=(dx,dy)=>{
      if(ua&&((D[b].pt[0]+dx-D[a].pt[0])*ua[0]+(D[b].pt[1]+dy-D[a].pt[1])*ua[1])<=0) return false;
      if(ub&&((D[a].pt[0]-dx-D[b].pt[0])*ub[0]+(D[a].pt[1]-dy-D[b].pt[1])*ub[1])<=0) return false;
      return true; };
    const r=bestShift(D[a],D[b],ok); S[a][b]={s:r.s,dx:r.dx,dy:r.dy}; S[b][a]={s:r.s,dx:-r.dx,dy:-r.dy};
  }
  let seed=-1,bs=-1;
  for(let a=0;a<n;a++){ if(!D[a]) continue; let t=0; for(let b=0;b<n;b++) if(b!==a) t+=S[a][b].s; if(t>bs){ bs=t; seed=a; } }
  const pos=new Array(n).fill(null), par=new Array(n).fill(-1), placed=[];
  if(seed>=0){ pos[seed]=[0,0]; placed.push(seed); }
  const bad=(b,tx,ty)=>placed.some(p=>{ const q=pos[p];
    return inPoly(D[p].O,D[b].pt[0]+tx-q[0],D[b].pt[1]+ty-q[1])||inPoly(D[b].O,D[p].pt[0]+q[0]-tx,D[p].pt[1]+q[1]-ty); });
  while(placed.length&&placed.length<n){
    let bb=-1,ba=-1,bsc=MINSHARE;
    for(const a of placed) for(let b=0;b<n;b++){
      if(pos[b]||!D[b]) continue; const c=S[a][b]; if(c.s<bsc) continue;
      if(bad(b,pos[a][0]+c.dx,pos[a][1]+c.dy)) continue;
      bsc=c.s; bb=b; ba=a; }
    if(bb<0) break;
    pos[bb]=[pos[ba][0]+S[ba][bb].dx,pos[ba][1]+S[ba][bb].dy]; par[bb]=ba; placed.push(bb);
    log(`puzzle: ${items[bb].r.nib||items[bb].r.no_su} menempel ke ${items[ba].r.nib||items[ba].r.no_su} (sisi bersama ${bsc.toFixed(0)} m)`);
  }
  let x0=1e18,y1=-1e18,y0=1e18;
  placed.forEach(i=>{ const it=items[i]; x0=Math.min(x0,it.mn[0]+pos[i][0]); y0=Math.min(y0,it.mn[1]+pos[i][1]); });
  if(!placed.length){ x0=0; y0=0; }
  let cx=x0; const top=y0-gap-40; let miss=0;
  items.forEach((it,i)=>{
    if(pos[i]){ it.tx=pos[i][0]; it.ty=pos[i][1]; return; }
    it.tx=cx-it.mn[0]; it.ty=top-it.mx[1]; cx+=(it.mx[0]-it.mn[0])+gap; miss++;
    log(`!! ${it.r.nib||it.r.no_su}: tidak ada sisi bersama dengan bidang lain, diletakkan di baris bawah`);
  });
  log(`Puzzle: ${placed.length} dari ${n} bidang tersusun${miss?`, ${miss} belum terhubung`:''}.`);
}

function tidyPolys(polys){
  // 1. titik yang berdekatan (< SNAP px) disatukan -> sambungan/sudut rapat
  const reps=[], cnt=[];
  const idp=polys.map(p=>p.map(([x,y])=>{
    let b=-1,bd=SNAP; for(let i=0;i<reps.length;i++){ const d=Math.hypot(reps[i][0]-x,reps[i][1]-y); if(d<=bd){ bd=d; b=i; } }
    if(b<0){ reps.push([x,y]); cnt.push(1); return reps.length-1; }
    const c=cnt[b]++; reps[b]=[(reps[b][0]*c+x)/(c+1),(reps[b][1]*c+y)/(c+1)]; return b; }));
  // 2. segmen ganda dibuang (garis dobel/bertumpuk)
  const seen=new Set(), out=[];
  for(const ids of idp){
    let cur=[];
    for(let i=1;i<ids.length;i++){ const u=ids[i-1], v=ids[i]; if(u===v) continue;
      const k=u<v?u+'_'+v:v+'_'+u;
      if(seen.has(k)){ if(cur.length>1) out.push(cur); cur=[]; continue; }
      seen.add(k);
      if(!cur.length||cur[cur.length-1]!==u){ if(cur.length>1) out.push(cur); cur=[u]; }
      cur.push(v); }
    if(cur.length>1) out.push(cur);
  }
  // 3. garis pendek yang menggantung (spur) dibuang
  for(let pass=0;pass<2;pass++){
    const deg=new Map(), inc=v=>deg.set(v,(deg.get(v)||0)+1);
    for(const c of out) for(let i=1;i<c.length;i++){ inc(c[i-1]); inc(c[i]); }
    for(let i=out.length-1;i>=0;i--){ const c=out[i]; let L=0;
      for(let j=1;j<c.length;j++) L+=Math.hypot(reps[c[j]][0]-reps[c[j-1]][0],reps[c[j]][1]-reps[c[j-1]][1]);
      if(L<MINL&&(deg.get(c[0])===1||deg.get(c[c.length-1])===1)) out.splice(i,1); }
  }
  return out.map(c=>c.map(i=>reps[i].slice()));
}

// Garis batas bidang model lama: pita abu-abu tebal (disorot) + garis putus-putus hitam, jadi pada ambang gelap terputus-putus.
// Di sini: semua piksel <= hi dianggap tinta, bagian tipis dibuang (opening k x k), lalu daerah putih yang tertutup rapat = bidang.
function boxOpen(m,W,H,k){
  const t=new Uint8Array(W*H), o=new Uint8Array(W*H), u=new Uint8Array(W*H), out=new Uint8Array(W*H);
  for(let y=0;y<H;y++){ const r=y*W; let run=0; for(let x=0;x<W;x++){ run=m[r+x]?run+1:0; if(run>=k) t[r+x-k+1]=1; } }
  for(let x=0;x<W;x++){ let run=0; for(let y=0;y<H;y++){ run=t[y*W+x]?run+1:0; if(run>=k) o[(y-k+1)*W+x]=1; } }
  for(let y=0;y<H;y++){ const r=y*W; let last=-1e9; for(let x=0;x<W;x++){ if(o[r+x]) last=x; if(x-last<k) u[r+x]=1; } }
  for(let x=0;x<W;x++){ let last=-1e9; for(let y=0;y<H;y++){ if(u[y*W+x]) last=y; if(y-last<k) out[y*W+x]=1; } }
  return out;
}
function dil3(m,W,H){ // dilatasi 3x3 (dua lintasan)
  const a=new Uint8Array(W*H), b=new Uint8Array(W*H);
  for(let y=0;y<H;y++){ const r=y*W; for(let x=0;x<W;x++) if(m[r+x]){ a[r+x]=1; if(x>0)a[r+x-1]=1; if(x<W-1)a[r+x+1]=1; } }
  for(let y=0;y<H;y++){ const r=y*W; for(let x=0;x<W;x++) if(a[r+x]){ b[r+x]=1; if(y>0)b[r-W+x]=1; if(y<H-1)b[r+W+x]=1; } }
  return b;
}
function grayRingImage(g,W,H){
  const CFG=[[235,3,0],[242,3,0],[246,3,0],[248,3,0],[250,3,0],[250,2,0],[252,3,0],[252,2,0],[240,2,2],[246,2,2],[250,2,2],[252,2,3]], ya=Math.floor(H*.08), yb=Math.floor(H*.87), xa=Math.floor(W*.16);
  for(const [hi,k,dl] of CFG){
    const m=new Uint8Array(W*H);
    for(let y=ya;y<yb;y++){ const r=y*W; for(let x=xa;x<W;x++) if(g[r+x]<=hi) m[r+x]=1; }
    let o=boxOpen(m,W,H,k); for(let q=0;q<dl;q++) o=dil3(o,W,H); // celah kecil pada cincin ditutup
    const lab=new Int32Array(W*H), stack=new Int32Array(W*H), holes=[]; let n=0;
    for(let s=0;s<W*H;s++){
      if(o[s]||lab[s]) continue; n++; let sp=0; stack[sp++]=s; lab[s]=n;
      let cnt=0,border=false,minx=W,maxx=0,miny=H,maxy=0;
      while(sp){ const p=stack[--sp]; cnt++; const x=p%W, y=(p/W)|0;
        if(x===0||y===0||x===W-1||y===H-1) border=true;
        if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y;
        if(x>0&&!o[p-1]&&!lab[p-1]){ lab[p-1]=n; stack[sp++]=p-1; }
        if(x<W-1&&!o[p+1]&&!lab[p+1]){ lab[p+1]=n; stack[sp++]=p+1; }
        if(y>0&&!o[p-W]&&!lab[p-W]){ lab[p-W]=n; stack[sp++]=p-W; }
        if(y<H-1&&!o[p+W]&&!lab[p+W]){ lab[p+W]=n; stack[sp++]=p+W; } }
      if(!border&&cnt>3000) holes.push({n,cnt,minx,maxx,miny,maxy});
    }
    if(!holes.length) continue;
    holes.sort((a,b)=>b.cnt-a.cnt);
    const use=holes.filter(h=>h.cnt>=holes[0].cnt*0.2), PAD=8;
    let x0=W,x1=0,y0=H,y1=0; use.forEach(h=>{ x0=Math.min(x0,h.minx); x1=Math.max(x1,h.maxx); y0=Math.min(y0,h.miny); y1=Math.max(y1,h.maxy); });
    x0=Math.max(0,x0-PAD); y0=Math.max(0,y0-PAD); x1=Math.min(W-1,x1+PAD); y1=Math.min(H-1,y1+PAD);
    const w=x1-x0+1, h=y1-y0+1; let img=new Uint8Array(w*h); const ids=new Set(use.map(q=>q.n));
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) if(ids.has(lab[y*W+x])) img[(y-y0)*w+(x-x0)]=1;
    for(let it=0;it<3+dl;it++){ const nx=img.slice(); // lubang diperlebar 3 px (+ yang tadi hilang karena dilatasi) = garis batas di tengah pita
      for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const p=y*w+x; if(img[p]) continue;
        if(img[p-1]||img[p+1]||img[p-w]||img[p+w]||img[p-w-1]||img[p-w+1]||img[p+w-1]||img[p+w+1]) nx[p]=1; }
      img=nx; }
    const ring=new Uint8Array(w*h); // tepi daerah = garis tertutup 1 piksel
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const p=y*w+x; if(img[p]&&(!img[p-1]||!img[p+1]||!img[p-w]||!img[p+w])) ring[p]=1; }
    // luas semua lubang (px2) untuk koreksi bila satu sketsa memuat beberapa bidang (A, B)
    const extra=use.slice(1).reduce((a,q)=>a+q.cnt,0);
    return {img:ring,w,h,x0,y0,hi,k,count:use.length,extraPx:extra};
  }
  return grayFillImage(g,W,H);
}
// persil kecil yang bidangnya berupa ISIAN abu-abu (bukan cincin): cari gumpalan abu-abu padat, lalu jadikan garis tepi tertutup
function grayFillImage(g,W,H){
  const ya=Math.floor(H*.08), yb=Math.floor(H*.87), xa=Math.floor(W*.16);
  for(const [lo,hi,k] of [[140,238,5],[120,244,5],[140,238,4]]){
    const m=new Uint8Array(W*H);
    for(let y=ya;y<yb;y++){ const r=y*W; for(let x=xa;x<W;x++){ const v=g[r+x]; if(v>=lo&&v<=hi) m[r+x]=1; } }
    const o=boxOpen(m,W,H,k), lab=new Int32Array(W*H), stack=new Int32Array(W*H); let best=null, n=0;
    for(let s0=0;s0<W*H;s0++){
      if(!o[s0]||lab[s0]) continue; n++; let sp=0; stack[sp++]=s0; lab[s0]=n;
      let cnt=0,border=false,minx=W,maxx=0,miny=H,maxy=0;
      while(sp){ const p=stack[--sp]; cnt++; const x=p%W, y=(p/W)|0;
        if(x===0||y===0||x===W-1||y===H-1) border=true;
        if(x<minx)minx=x; if(x>maxx)maxx=x; if(y<miny)miny=y; if(y>maxy)maxy=y;
        if(x>0&&o[p-1]&&!lab[p-1]){ lab[p-1]=n; stack[sp++]=p-1; }
        if(x<W-1&&o[p+1]&&!lab[p+1]){ lab[p+1]=n; stack[sp++]=p+1; }
        if(y>0&&o[p-W]&&!lab[p-W]){ lab[p-W]=n; stack[sp++]=p-W; }
        if(y<H-1&&o[p+W]&&!lab[p+W]){ lab[p+W]=n; stack[sp++]=p+W; } }
      if(!border&&cnt>=500&&cnt<=90000&&cnt/((maxx-minx+1)*(maxy-miny+1))>=0.3&&(!best||cnt>best.cnt)) best={n,cnt,minx,maxx,miny,maxy};
    }
    if(!best) continue;
    const PAD=20, x0=Math.max(0,best.minx-PAD), y0=Math.max(0,best.miny-PAD), x1=Math.min(W-1,best.maxx+PAD), y1=Math.min(H-1,best.maxy+PAD), w=x1-x0+1, h=y1-y0+1;
    let img=new Uint8Array(w*h);
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++) if(lab[y*W+x]===best.n) img[(y-y0)*w+(x-x0)]=1;
    { // penutupan morfologi (celah <= ~16 px) lalu isi lubang: bangunan putih di dalam persil tidak boleh melubangi bidang
      const RC=8; for(let q=0;q<RC;q++) img=dil3(img,w,h);
      const bgd=new Uint8Array(w*h), st2=[]; const push=p=>{ if(!img[p]&&!bgd[p]){ bgd[p]=1; st2.push(p); } };
      for(let x=0;x<w;x++){ push(x); push((h-1)*w+x); } for(let y=0;y<h;y++){ push(y*w); push(y*w+w-1); }
      while(st2.length){ const p=st2.pop(), x=p%w, y=(p/w)|0; if(x>0)push(p-1); if(x<w-1)push(p+1); if(y>0)push(p-w); if(y<h-1)push(p+w); }
      for(let p=0;p<w*h;p++) if(!img[p]&&!bgd[p]) img[p]=1;
      for(let q=0;q<RC;q++){ const inv=new Uint8Array(w*h); for(let p=0;p<w*h;p++) inv[p]=img[p]?0:1; const di=dil3(inv,w,h); for(let p=0;p<w*h;p++) img[p]=di[p]?0:1; }
    }
    { // cangkang cembung: batas persil yang hanya berupa garis putus-putus (tanpa isian) tidak terbaca, persil kadaster umumnya cembung
      const pts=[]; for(let y=0;y<h;y++){ let l=-1,r=-1; for(let x=0;x<w;x++) if(img[y*w+x]){ if(l<0)l=x; r=x; } if(l>=0){ pts.push([l,y]); pts.push([r,y]); } }
      pts.sort((p,q)=>p[0]-q[0]||p[1]-q[1]); const cr=(o,p,q)=>(p[0]-o[0])*(q[1]-o[1])-(p[1]-o[1])*(q[0]-o[0]); const lo=[], up=[];
      for(const p of pts){ while(lo.length>=2&&cr(lo[lo.length-2],lo[lo.length-1],p)<=0) lo.pop(); lo.push(p); }
      for(let i=pts.length-1;i>=0;i--){ const p=pts[i]; while(up.length>=2&&cr(up[up.length-2],up[up.length-1],p)<=0) up.pop(); up.push(p); }
      const hull=lo.slice(0,-1).concat(up.slice(0,-1));
      if(hull.length>=3){ img=new Uint8Array(w*h);
        for(let y=0;y<h;y++){ let mn=1e9,mx=-1e9; for(let i=0;i<hull.length;i++){ const A=hull[i], B=hull[(i+1)%hull.length]; if((A[1]<=y&&B[1]>=y)||(B[1]<=y&&A[1]>=y)){ if(A[1]===B[1]){ mn=Math.min(mn,A[0],B[0]); mx=Math.max(mx,A[0],B[0]); } else { const x=A[0]+(y-A[1])*(B[0]-A[0])/(B[1]-A[1]); mn=Math.min(mn,x); mx=Math.max(mx,x); } } }
          for(let x=Math.ceil(mn);x<=Math.floor(mx);x++) img[y*w+x]=1; } }
    }
    for(let it=0;it<2;it++){ const nx=img.slice(); // isian diperlebar 2 px: garis batas putus-putus ada tepat di luar isian
      for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const p=y*w+x; if(img[p]) continue;
        if(img[p-1]||img[p+1]||img[p-w]||img[p+w]||img[p-w-1]||img[p-w+1]||img[p+w-1]||img[p+w+1]) nx[p]=1; }
      img=nx; }
    const ring=new Uint8Array(w*h);
    for(let y=1;y<h-1;y++) for(let x=1;x<w-1;x++){ const p=y*w+x; if(img[p]&&(!img[p-1]||!img[p+1]||!img[p-w]||!img[p+w])) ring[p]=1; }
    return {img:ring,w,h,x0,y0,hi,k,count:1,extraPx:0,fill:true};
  }
  return null;
}
// orientasi halaman dari panah utara: ujung runcing = utara. Panah normal di kiri & ujung runcing di atas;
// halaman terbalik 180° -> panah pindah ke kanan & ujung runcing di bawah. Return 1 terbalik, 0 normal, -1 tidak yakin.
function arrowFlip(bw,W,H){
  const {lab,st,n}=components(bw,W,H);
  let id=0;
  for(let i=1;i<=n;i++){ const b=st[i]; if(b.h>H*.15&&b.w<80&&(b.minx<W*.16||b.maxx>W*.84)){ if(!id||b.h>st[id].h) id=i; } }
  if(!id) return -1;
  const b=st[id]; if(b.minx>W*.84) return 1;
  const wd=y0=>{ let mn=W,mx=-1; for(let y=y0;y<y0+8;y++) for(let x=b.minx;x<=b.maxx;x++) if(lab[y*W+x]===id){ if(x<mn)mn=x; if(x>mx)mx=x; } return mx<0?0:mx-mn+1; };
  const top=wd(b.miny), bot=wd(b.maxy-7);
  if(Math.abs(top-bot)<8) return -1;
  return top>bot?1:0;
}
async function vectorize(idx,forceFlip,forceGray){
  const {bw,g,W,H}=await renderPage(idx);
  const flipped=false; // tidak ada pembalikan 180° otomatis: halaman selalu dipakai sesuai arah aslinya
  // buang zona SKALA / PENJELASAN / watermark
  bw.fill(0,0,Math.floor(H*.08)*W); bw.fill(0,Math.floor(H*.87)*W);
  const {lab,st,n}=components(bw,W,H);
  const keep=new Uint8Array(W*H);
  let arrowId=0;
  for(let i=1;i<=n;i++){ const b=st[i]; if(b.minx<W*.16&&b.h>H*.15&&b.w<80){ if(!arrowId||b.h>st[arrowId].h) arrowId=i; } }
  const ang=arrowId?arrowAngle(lab,arrowId,st[arrowId],W):90;
  const ok=new Uint8Array(n+1);
  let x0=W,x1=0,y0=H,y1=0;
  const NOTXT=!!($('notxt')&&$('notxt').checked);
  // komponen mirip tulisan/angka: kotak kecil-menengah, cukup padat, dan kolom/baris sering punya >=2 untai tinta (garis lurus hanya 1 untai) atau banyak tinta per panjang
  const isTxt=i=>{ const b=st[i], w=b.w, h=b.h, md=Math.max(w,h), mn=Math.min(w,h);
    if(md>450||mn<6||mn>60) return false;
    if(b.cnt/(w*h)<0.12) return false;
    const horiz=w>=h; let multi=0;
    if(horiz){ for(let x=b.minx;x<=b.maxx;x++){ let r=0,pv=false; for(let y=b.miny;y<=b.maxy;y++){ const on=lab[y*W+x]===i; if(on&&!pv) r++; pv=on; } if(r>=2) multi++; } }
    else { for(let y=b.miny;y<=b.maxy;y++){ let r=0,pv=false; for(let x=b.minx;x<=b.maxx;x++){ const on=lab[y*W+x]===i; if(on&&!pv) r++; pv=on; } if(r>=2) multi++; } }
    return multi/md>=0.15||b.cnt/md>=5.5; };
  for(let i=1;i<=n;i++){ const b=st[i]; if(i===arrowId||Math.max(b.w,b.h)<MIN_COMP) continue;
    if(NOTXT&&isTxt(i)) continue;
    if(Math.min(b.w,b.h)>=14&&b.cnt/(b.w*b.h)>0.15&&b.w<=450&&b.h<=140) continue; // blok teks (Tanah Belum Terdaftar, Jalan)
    ok[i]=1;
    if(b.minx<x0)x0=b.minx; if(b.maxx>x1)x1=b.maxx; if(b.miny<y0)y0=b.miny; if(b.maxy>y1)y1=b.maxy; }
  if(x1<=x0){ x0=0; y0=0; x1=8; y1=8; } // tidak ada garis gelap sama sekali: mungkin hanya pita abu-abu, coba cincin abu-abu di bawah
  x0=Math.max(0,x0-3);y0=Math.max(0,y0-3);x1=Math.min(W-1,x1+3);y1=Math.min(H-1,y1+3);
  const w=x1-x0+1,h=y1-y0+1, img=new Uint8Array(w*h);
  for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){ const l=lab[y*W+x]; if(l&&ok[l]) img[(y-y0)*w+(x-x0)]=1; }
  const post=(img,w,h,x0,y0)=>{
  thin(img,w,h); cleanCorners(img,w,h);
  const raw0=tracePaths(img,w,h), raw1=[];
  for(const p of raw0){
    let L=0; for(let i=1;i<p.pts.length;i++) L+=Math.hypot(p.pts[i][0]-p.pts[i-1][0],p.pts[i][1]-p.pts[i-1][1]);
    if(L<SPUR&&(p.a===1||p.b===1)) continue;
    raw1.push(p);
  }
  const raw=mergeChains(raw1);
  const polys=[];
  for(const p of raw){
    let L=0; for(let i=1;i<p.pts.length;i++) L+=Math.hypot(p.pts[i][0]-p.pts[i-1][0],p.pts[i][1]-p.pts[i-1][1]);
    if(L<SPUR&&(p.da===1||p.db===1)) continue;
    const s=rdp(p.pts,EPS).map(([x,y])=>[x+x0,y+y0]);
    if(s.length>=2) polys.push(s);
  }
  let polysC=$('tidy').checked?tidyPolys(polys):polys;
  if(NOTXT){ // coretan kecil yang berdiri sendiri (tidak tersambung ke garis lain), bukan segmen lurus dan bukan kotak tertutup = sisa tulisan
    const tol=SNAP*1.5, TXTISO=MIN_COMP;
    const near=(q,pi)=>{ for(let j=0;j<polysC.length;j++){ if(j===pi) continue; for(const r of polysC[j]) if(Math.abs(r[0]-q[0])<=tol&&Math.abs(r[1]-q[1])<=tol) return true; } return false; };
    polysC=polysC.filter((q,pi)=>{
      let a0=1e9,a1=-1e9,b0=1e9,b1=-1e9; q.forEach(([x,y])=>{ if(x<a0)a0=x; if(x>a1)a1=x; if(y<b0)b0=y; if(y>b1)b1=y; });
      if(Math.max(a1-a0,b1-b0)>=TXTISO) return true;
      if(q.length<=2) return true;
      const f=q[0], l=q[q.length-1]; if(q.length>=4&&Math.hypot(f[0]-l[0],f[1]-l[1])<=tol) return true;
      return near(f,pi)||near(l,pi); });
  }
  const polysRaw=polysC; // sebelum diluruskan: deteksi jalan memakai garis asli, supaya pasangan tepi jalan yang jaraknya di batas toleransi tidak hilang setelah diluruskan
  if($('tidy').checked) polysC=polysC.map(p=>{ // garis sketsa/jalan/tetangga: luruskan kelokan kecil (snap di tidyPolys juga bisa menimbulkan kelokan)
    const a=p[0], b=p[p.length-1];
    if(p.length>=5&&Math.hypot(a[0]-b[0],a[1]-b[1])<=SNAP&&polyArea(p)>25*EPS*EPS) return straightenRing(fitCollapseRing(straightenRing(p.concat([[a[0],a[1]]]),EPS),EPS),EPS); // loop tertutup, mis. bangunan
    return fitCollapseOpen(straightenOpen(p,EPS),EPS); });
  let outline=null, dil=0;
  const oc=parcelOutline(img,w,h);
  if(oc){ outline=oc.poly.map(([x,y])=>[x+x0,y+y0]); dil=oc.dil; }
  return {polysC,polysRaw,outline,dil};
  };
  let R=post(img,w,h,x0,y0), gray=null, extraPx=0;
  if(forceGray) R={polysC:[],polysRaw:[],outline:null,dil:0};
  if(!R.outline||R.dil>0){ // garis batas abu-abu / putus-putus: coba cincin tertutup dari pita abu-abu
    const gr=grayRingImage(g,W,H);
    if(gr){ const R2=post(gr.img,gr.w,gr.h,gr.x0,gr.y0); if(R2.outline&&(!R.outline||(R2.dil===0&&!gr.fill))){ R=R2; gray={hi:gr.hi,k:gr.k,count:gr.count,fill:!!gr.fill}; extraPx=gr.extraPx; } }
  }
  const polysC=R.polysC, outline=R.outline, dil=R.dil;
  const words=(OCR.on&&!gray)?await ocrWords(bw,W,H,lab,arrowId,{x0,y0,w,h}):[];
  const roads=outline?findRoads(R.polysRaw||polysC,outline).map(p=>fitCollapseOpen(straightenOpen(simplifyOpenVW(p,VWA),EPS),EPS)):[];
  return {polys:polysC,polysRaw:R.polysRaw,ang,flipped,W,H,outline,dil,words,roads,gray,extraPx};
}

const LBLH=55; // pad 10 + tumpukan label (35+5) + sisa
function build(items,cols,gap){
  if(items.length&&items.every(i=>i.tx!==undefined)){ items.forEach(i=>{ i.ox=i.tx; i.oy=i.ty; }); return; }
  const cw=[], rh=[];
  items.forEach((it,n)=>{ const c=n%cols, r=Math.floor(n/cols); cw[c]=Math.max(cw[c]||0,it.mx[0]-it.mn[0]); rh[r]=Math.max(rh[r]||0,it.mx[1]-it.mn[1]); });
  const cx=[0], ry=[0]; cw.forEach((w,c)=>cx[c+1]=cx[c]+w+gap); rh.forEach((h,r)=>ry[r+1]=ry[r]+h+gap+LBLH); // LBLH: ruang teks label di atas bingkai baris berikutnya
  items.forEach((it,n)=>{ it.ox=cx[n%cols]-it.mn[0]; it.oy=-ry[Math.floor(n/cols)]-it.mx[1]; });
  return {cw,ch:rh};
}

const asc=s=>String(s).replace(/[^\x20-\x7e]/g,'?');
const f6=v=>(+v).toFixed(4);
function nibTxt(r){ const v=String(r.nib||'').trim(); if(!v||/^HAL\d+$/i.test(v)) return ''; return NIBASLI[v]||v; }
function labelBlock(Oc,c,L0,h0){ // baris teks (NIB, SU, no hak) bertumpuk di tengah bidang; baris kosong dilewati; tinggi 0,5 dan mengecil bila bidang sempit supaya tidak keluar
  const L=L0.filter(q=>String(q[1]).trim()).map(q=>({l:q[0],s:String(q[1]).trim()})), n=L.length; if(!n) return [];
  const put=h=>{ const g=1.5*h, y0=c[1]+(n-1)*g/2; return L.map((q,i)=>({l:q.l,s:q.s,x:c[0],y:y0-i*g,h})); };
  for(let h=h0;h>=0.1;h*=0.9){ const T=put(h); let ok=true;
    for(const t of T){ const w=0.85*h*t.s.length/2; for(const dx of [-w,0,w]) for(const dy of [-h/2,h/2]) if(!inPoly(Oc,t.x+dx,t.y+dy)) ok=false; }
    if(ok) return T; }
  return put(0.1);
}
function dxfOf(items,cols,gap){
  const L=[]; const w=(c,v)=>{L.push(String(c));L.push(String(v));};
  build(items,cols,gap);
  w(0,'SECTION');w(2,'HEADER');w(9,'$ACADVER');w(1,'AC1009');w(9,'$INSUNITS');w(70,6);w(0,'ENDSEC');
  w(0,'SECTION');w(2,'TABLES');
  w(0,'TABLE');w(2,'LTYPE');w(70,1);w(0,'LTYPE');w(2,'CONTINUOUS');w(70,0);w(3,'Solid line');w(72,65);w(73,0);w(40,0.0);w(0,'ENDTAB');
  const LB=asc($('lyb').value.trim()||'020100'), LN=asc($('lyn').value.trim()||'080201'), LS=asc($('lysu').value.trim()||'080202'), LH=asc($('lyhk').value.trim()||'080203'), LJ=asc($('lyj').value.trim()||'040400');
  const layers=[[LB,7],[LN,7],[LS,7],[LH,7],[LJ,30],['LUAS',3],['TETANGGA',5],['SKETSA',9],['LABEL',3],['FRAME',8],['UTARA',1]];
  w(0,'TABLE');w(2,'LAYER');w(70,layers.length);
  for(const [n,c] of layers){ w(0,'LAYER');w(2,n);w(70,0);w(62,c);w(6,'CONTINUOUS'); }
  w(0,'ENDTAB');
  w(0,'TABLE');w(2,'STYLE');w(70,1);w(0,'STYLE');w(2,'STANDARD');w(70,0);w(40,0);w(41,1);w(50,0);w(71,0);w(42,2.5);w(3,'txt');w(4,'');w(0,'ENDTAB');
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'ENTITIES');
  const poly=(layer,pts,closed)=>{ w(0,'POLYLINE');w(8,layer);w(66,1);w(70,closed?1:0);
    for(const [x,y] of pts){ w(0,'VERTEX');w(8,layer);w(10,f6(x));w(20,f6(y));w(30,0); } w(0,'SEQEND');w(8,layer); };
  const text=(layer,x,y,h,s)=>{ w(0,'TEXT');w(8,layer);w(10,f6(x));w(20,f6(y));w(30,0);w(40,h);w(1,asc(s)); };
  const ctext=(layer,x,y,h,s)=>{ w(0,'TEXT');w(8,layer);w(10,f6(x));w(20,f6(y));w(30,0);w(40,h);w(1,asc(s));w(72,1);w(73,2);w(11,f6(x));w(21,f6(y));w(31,0); };
  for(const it of items){
    const r=it.r, ox=it.ox, oy=it.oy;
    if(!($('onlyb').checked&&it.O)) for(const p of it.P) poly('SKETSA',p.map(q=>[q[0]+ox,q[1]+oy]),false);
    if(it.O){
      const Oc=it.O.slice(0,-1).map(q=>[q[0]+ox,q[1]+oy]);
      poly(LB,Oc,true);
      const c=labelPt(Oc);
      for(const t of labelBlock(Oc,c,[[LN,nibTxt(r)],[LS,r.no_su||''],[LH,r.no_hak||'']],0.5)) ctext(t.l,t.x,t.y,t.h,t.s);
    } else if(window.SEQMODE){ // bidang tertutup tidak ditemukan: NIB tetap ditulis di tengah bingkai (hanya setelah tombol 'Cocokkan menurut urutan')
      let tx,ty; if(it.tf){ const q=tfPt(it.tf,it.tf.W/2,it.tf.H/2); tx=q[0]+ox; ty=q[1]+oy; } else { tx=(it.mn[0]+it.mx[0])/2+ox; ty=(it.mn[1]+it.mx[1])/2+oy; }
      const ls=[[LN,nibTxt(r)],[LS,r.no_su||''],[LH,r.no_hak||'']].filter(q=>String(q[1]).trim()), gg=0.75;
      ls.forEach((q,i)=>ctext(q[0],tx,ty+(ls.length-1)*gg/2-i*gg,0.5,String(q[1]).trim()));
    }
    for(const p of (it.R||[])) poly(LJ,p.map(q=>[q[0]+ox,q[1]+oy]),false);
    for(const q of (it.nb||[])) ctext('TETANGGA',q.pt[0]+ox,q.pt[1]+oy,4,q.show||q.n5);
    if(it.tx!==undefined) continue; // mode puzzle: tanpa frame/label/panah
    const x0=it.mn[0]+ox,y0=it.mn[1]+oy,x1=it.mx[0]+ox,y1=it.mx[1]+oy,pad=10;
        const t=[r.nib?'NIB '+r.nib:'','SU '+r.no_su+'  Kotak '+r.kotak,'Luas SU '+r.luas+' m2']; if(it.O) t.push('Luas gambar '+it.area.toFixed(2)+' m2'); if(it.nbs) t.push('Tetangga: '+it.nbs); t.push(r.pemohon);
    t.filter(Boolean).forEach((s,j)=>text('LABEL',x0-pad,y1+pad+35-j*6.5,5,s));
  }
  w(0,'ENDSEC');w(0,'EOF');
  return L.join('\n');
}

function preview(items,cols,gap){
  const cv=$('cv'),ctx=cv.getContext('2d');
  build(items,cols,gap);
  const pad=10; let ax0=1e18,ay0=1e18,ax1=-1e18,ay1=-1e18;
  for(const it of items){ ax0=Math.min(ax0,it.mn[0]+it.ox-pad); ax1=Math.max(ax1,it.mx[0]+it.ox+pad); ay0=Math.min(ay0,it.mn[1]+it.oy-pad); ay1=Math.max(ay1,it.mx[1]+it.oy+pad+42); }
  const sc=960/(ax1-ax0); cv.width=980; cv.height=Math.max(200,Math.ceil((ay1-ay0)*sc)+20);
  ctx.fillStyle='#0f1218'; ctx.fillRect(0,0,cv.width,cv.height);
  const X=x=>10+(x-ax0)*sc, Y=y=>10+(ay1-y)*sc;
  ctx.lineWidth=1;
  for(const it of items){
    const ox=it.ox,oy=it.oy;
    ctx.strokeStyle='#e6e9ef';
    if(!($('onlyb').checked&&it.O)) for(const p of it.P){ ctx.beginPath(); p.forEach(([x,y],i)=>{ const a=X(x+ox),b=Y(y+oy); i?ctx.lineTo(a,b):ctx.moveTo(a,b); }); ctx.stroke(); }
    ctx.strokeStyle='#fb923c'; for(const p of (it.R||[])){ ctx.beginPath(); p.forEach(([x,y],i)=>{ const a=X(x+ox),b=Y(y+oy); i?ctx.lineTo(a,b):ctx.moveTo(a,b); }); ctx.stroke(); }
    if(it.O){ ctx.strokeStyle='#4ade80'; ctx.beginPath(); it.O.forEach(([x,y],i)=>{ const a=X(x+ox),b=Y(y+oy); i?ctx.lineTo(a,b):ctx.moveTo(a,b); }); ctx.closePath(); ctx.stroke(); }
    ctx.fillStyle='#facc15'; ctx.font='10px sans-serif'; for(const q of (it.nb||[])) ctx.fillText(q.show||q.n5,X(q.pt[0]+ox),Y(q.pt[1]+oy));
    ctx.strokeStyle='#667085';
    if(it.tx===undefined) ctx.strokeRect(X(it.mn[0]+ox-pad),Y(it.mx[1]+oy+pad),(it.mx[0]-it.mn[0]+2*pad)*sc,(it.mx[1]-it.mn[1]+2*pad)*sc);
    if(!it.O&&window.SEQMODE&&it.tx===undefined){ const ls=[nibTxt(it.r),it.r.no_su||'',it.r.no_hak||''].map(v=>String(v).trim()).filter(Boolean); ctx.fillStyle='#fff'; ctx.font='bold 10px sans-serif'; ctx.textAlign='center'; ctx.textBaseline='middle'; ls.forEach((t,i)=>ctx.fillText(t,X((it.mn[0]+it.mx[0])/2+ox),Y((it.mn[1]+it.mx[1])/2+oy)+(i-(ls.length-1)/2)*12)); ctx.textAlign='start'; ctx.textBaseline='alphabetic'; }
    ctx.fillStyle='#4ade80'; ctx.font='10px sans-serif';
    { const lp=(it.tx!==undefined&&it.O)?labelPt(it.O):null; ctx.fillText(String(it.r.nib||it.r.no_su||'').slice(-5)+' '+(it.r.pemohon||''),lp?X(lp[0]+ox):X(it.mn[0]+ox-pad),lp?Y(lp[1]+oy):Y(it.mx[1]+oy+pad)-3); }
  }
}

function download(name,blob){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500); }

let ARR=false;
let LASTST='';
function mkWorker(){ return Promise.race([Tesseract.createWorker('eng',1,{logger:m=>{ if(m.status&&m.status!==LASTST){ LASTST=m.status; log('OCR: '+m.status); } }}),
  new Promise((_,rej)=>setTimeout(()=>rej(new Error('OCR tidak selesai dimuat dalam 90 detik (butuh internet ke cdn.jsdelivr.net dan data bahasa). Pakai tombol "Cocokkan menurut urutan (tanpa OCR)" atau isi kolom halaman_sketsa manual')),90000))]); }

function tfPt(t,px,py){ const a=px*t.mpp-t.cx, b=(t.H-py)*t.mpp-t.cy; return [(a*t.ca-b*t.sa)*t.k,(a*t.sa+b*t.ca)*t.k]; }
async function blank(r,pg,mpp,items){ // digitasi gagal: tetap diberi bingkai + gambar agar user bisa menggambar manual
  const vp=(await pdf.getPage(pg+1)).getViewport({scale:DPI/72}), W=Math.round(vp.width), H=Math.round(vp.height);
  items.push({r,P:[],mn:[0,0],mx:[W*mpp,H*mpp],O:null,area:0,nb:[],R:[],failed:true,tf:{pg,W,H,cx:0,cy:0,ca:1,sa:0,k:1,mpp,flip:false}});
}
// DXF R2000 + entitas IMAGE (gambar sketsa PNG diletakkan tepat di bawah hasil digitasi, skala & arah sama)
function dxf2k(items,cols,gap,imgs,comp,ul){
  const L=[], w=(c,v)=>{L.push(String(c));L.push(String(v));}; build(items,cols,gap);
  let hn=0x100; const H=()=>(hn++).toString(16).toUpperCase(), g=id=>asc($(id).value.trim());
  const LB=g('lyb')||'020100', LN=g('lyn')||'080201', LS=g('lysu')||'080202', LH=g('lyhk')||'080203', LJ=g('lyj')||'040400';
  const hMS=H(), hPS=H(), hRoot=H(), hDict=H(), hPSD=H(), hPH=H();
  w(0,'SECTION');w(2,'HEADER');w(9,'$ACADVER');w(1,'AC1015');w(9,'$HANDSEED');w(5,'FFFFFF');w(9,'$INSUNITS');w(70,6);w(0,'ENDSEC');
  w(0,'SECTION');w(2,'CLASSES');
  [['IMAGE','AcDbRasterImage',2175,1],['IMAGEDEF','AcDbRasterImageDef',0,0],['IMAGEDEF_REACTOR','AcDbRasterImageDefReactor',1,0]].concat([['ACDBDICTIONARYWDFLT','AcDbDictionaryWithDefault',0,0],['ACDBPLACEHOLDER','AcDbPlaceHolder',0,0]]).concat(ul?[['PDFDEFINITION','AcDbPdfDefinition',1153,0],['PDFUNDERLAY','AcDbPdfReference',4095,1]]:[]).forEach(([a,b,c,d])=>{ w(0,'CLASS');w(1,a);w(2,b);w(3,'ISM');w(90,c);w(280,0);w(281,d); });
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'TABLES');
  const tbl=(name,recs,fn)=>{ const th=H(); w(0,'TABLE');w(2,name);w(5,th);w(330,0);w(100,'AcDbSymbolTable');w(70,recs.length);
    recs.forEach(r=>{ w(0,name);w(5,r.h||H());w(330,th);w(100,'AcDbSymbolTableRecord');fn(r); }); w(0,'ENDTAB'); };
  tbl('VPORT',['*Active'],r=>{w(100,'AcDbViewportTableRecord');w(2,r);w(70,0);w(10,0);w(20,0);w(11,1);w(21,1);w(12,0);w(22,0);w(13,0);w(23,0);w(14,10);w(24,10);w(15,10);w(25,10);w(16,0);w(26,0);w(36,1);w(17,0);w(27,0);w(37,0);w(40,1000);w(41,1.34);w(42,50);w(43,0);w(44,0);w(50,0);w(51,0);w(71,0);w(72,1000);w(73,1);w(74,3);w(75,0);w(76,0);w(77,0);w(78,0);w(281,0);w(65,0);w(146,0);});
  tbl('APPID',['ACAD'],r=>{w(100,'AcDbRegAppTableRecord');w(2,r);w(70,0);});
  tbl('LTYPE',['ByBlock','ByLayer','CONTINUOUS'],r=>{w(100,'AcDbLinetypeTableRecord');w(2,r);w(70,0);w(3,'Solid line');w(72,65);w(73,0);w(40,0);});
  tbl('LAYER',[['0',7],[LB,7],[LN,7],[LS,7],[LH,7],[LJ,30],['LUAS',3],['TETANGGA',5],['SKETSA',9],['LABEL',3],['FRAME',8],['UTARA',1],['GAMBAR',8],['UNDERLAY_SU',8],['BANGUNAN',6]],
    r=>{w(100,'AcDbLayerTableRecord');w(2,r[0]);w(70,0);w(62,r[1]);w(6,'CONTINUOUS');w(370,-3);w(390,hPH);});
  tbl('STYLE',['STANDARD'],r=>{w(100,'AcDbTextStyleTableRecord');w(2,r);w(70,0);w(40,0);w(41,1);w(50,0);w(71,0);w(42,2.5);w(3,'txt');w(4,'');});
  tbl('VIEW',[],()=>{});
  tbl('UCS',[],()=>{});
  { const th=H(); w(0,'TABLE');w(2,'DIMSTYLE');w(5,th);w(330,0);w(100,'AcDbSymbolTable');w(70,1);w(100,'AcDbDimStyleTable');
    w(0,'DIMSTYLE');w(105,H());w(330,th);w(100,'AcDbSymbolTableRecord');w(100,'AcDbDimStyleTableRecord');w(2,'Standard');w(70,0);w(3,'');w(4,'');
    [[40,1],[41,2.5],[42,0.625],[43,3.75],[44,1.25],[45,0],[46,0],[47,0],[48,0],[140,2.5],[141,2.5],[142,0],[143,0.03937007874],[144,1],[145,0],[146,1],[147,0.625],[148,0],[71,0],[72,0],[73,0],[74,0],[75,0],[76,0],[77,1],[78,8],[79,3],[170,0],[171,3],[172,1],[173,0],[174,0],[175,0],[176,0],[177,0],[178,0],[179,2],[271,2],[272,2],[273,2],[274,3],[275,0],[276,0],[277,2],[278,44],[279,0],[280,0],[281,0],[282,0],[283,0],[284,8],[285,0],[286,0],[288,0],[289,3],[371,-2],[372,-2]].forEach(([c,v])=>w(c,v));
    w(0,'ENDTAB'); }
  tbl('BLOCK_RECORD',[{h:hMS,n:'*Model_Space'},{h:hPS,n:'*Paper_Space'}],r=>{w(100,'AcDbBlockTableRecord');w(2,r.n);});
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'BLOCKS');
  [[hMS,'*Model_Space'],[hPS,'*Paper_Space']].forEach(([h,n])=>{
    w(0,'BLOCK');w(5,H());w(330,h);w(100,'AcDbEntity');w(8,'0');w(100,'AcDbBlockBegin');w(2,n);w(70,0);w(10,0);w(20,0);w(30,0);w(3,n);w(1,'');
    w(0,'ENDBLK');w(5,H());w(330,h);w(100,'AcDbEntity');w(8,'0');w(100,'AcDbBlockEnd'); });
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'ENTITIES');
  const ent=(t,layer)=>{ w(0,t);w(5,H());w(330,hMS);w(100,'AcDbEntity');w(8,layer); };
  const poly=(layer,pts,closed)=>{ ent('LWPOLYLINE',layer);w(100,'AcDbPolyline');w(90,pts.length);w(70,closed?1:0); pts.forEach(([x,y])=>{w(10,f6(x));w(20,f6(y));}); };
  const text=(layer,x,y,h,s)=>{ ent('TEXT',layer);w(100,'AcDbText');w(10,f6(x));w(20,f6(y));w(30,0);w(40,h);w(1,asc(s));w(100,'AcDbText'); };
  const ctext=(layer,x,y,h,s)=>{ ent('TEXT',layer);w(100,'AcDbText');w(10,f6(x));w(20,f6(y));w(30,0);w(40,h);w(1,asc(s));w(72,1);w(11,f6(x));w(21,f6(y));w(31,0);w(100,'AcDbText');w(73,2); };
  if(comp){ const m={nm:comp.name,it:{tf:{W:comp.W,H:comp.H}},hE:H(),hD:H(),hR:H()}; imgs.push(m); const P=comp.sp.toPrecision(14);
    w(0,'IMAGE');w(5,m.hE);w(330,hMS);w(100,'AcDbEntity');w(8,'GAMBAR');w(100,'AcDbRasterImage');w(90,0);
    w(10,f6(comp.x0));w(20,f6(comp.y0));w(30,0);w(11,P);w(21,0);w(31,0);w(12,0);w(22,P);w(32,0);w(13,comp.W);w(23,comp.H);
    w(340,m.hD);w(70,3);w(280,0);w(281,50);w(282,50);w(283,0);w(360,m.hR);w(71,1);w(91,2);w(14,-0.5);w(24,-0.5);w(14,comp.W-0.5);w(24,comp.H-0.5); }
  for(const m of imgs){ const it=m.it, t=it&&it.tf; if(!t) continue; // raster per halaman: satu IMAGE per sketsa, tepat di bawah digitasi bidangnya
    m.hE=m.hE||H(); m.hD=m.hD||H(); m.hR=m.hR||H();
    const q=tfPt(t,0,t.H), s=(t.mpp*t.k).toPrecision(14); // titik sisip = kiri-bawah gambar; vektor U/V = meter per piksel searah sumbu gambar
    w(0,'IMAGE');w(5,m.hE);w(330,hMS);w(100,'AcDbEntity');w(8,'GAMBAR');w(100,'AcDbRasterImage');w(90,0);
    w(10,f6(q[0]+it.ox));w(20,f6(q[1]+it.oy));w(30,0);
    w(11,(s*t.ca).toPrecision(14));w(21,(s*t.sa).toPrecision(14));w(31,0);
    w(12,(-s*t.sa).toPrecision(14));w(22,(s*t.ca).toPrecision(14));w(32,0);
    w(13,t.W);w(23,t.H);
    w(340,m.hD);w(70,3);w(280,0);w(281,50);w(282,50);w(283,0);w(360,m.hR);w(71,1);w(91,2);w(14,-0.5);w(24,-0.5);w(14,t.W-0.5);w(24,t.H-0.5); }
  const uls=[];
  if(window.SU_FRAME) for(const it of items){ const t=it.tf; if(!t) continue; poly('FRAME',[[0,0],[t.W,0],[t.W,t.H],[0,t.H]].map(([a,b])=>{ const q=tfPt(t,a,b); return [q[0]+it.ox,q[1]+it.oy]; }),true); }
  if(ul) for(const it of items){ const t=it.tf; if(!t) continue;
    const px=t.flip?t.W:0, py=t.flip?0:t.H, q=tfPt(t,px,py), rot=Math.atan2(t.sa,t.ca)*180/Math.PI+(t.flip?180:0);
    const sc=(DPI/72)*72*t.mpp*t.k*ul.fix, m={hE:H(),hD:H(),nm:'Underlay'+String(uls.length+1).padStart(5,'0')}; uls.push(m);
    w(0,'PDFUNDERLAY');w(5,m.hE);w(330,hMS);w(100,'AcDbEntity');w(8,'UNDERLAY_SU');w(100,'AcDbUnderlayReference');w(340,m.hD);
    w(10,f6(q[0]+it.ox));w(20,f6(q[1]+it.oy));w(30,0);w(41,sc.toPrecision(10));w(42,sc.toPrecision(10));w(43,sc.toPrecision(10));w(50,f6(rot));w(280,10);w(281,100);w(282,0);
    m.pg=t.pg+1; }
  for(const it of items){
    const r=it.r, ox=it.ox, oy=it.oy;
    if(!($('onlyb').checked&&it.O)) for(const p of it.P) poly('SKETSA',p.map(q=>[q[0]+ox,q[1]+oy]),false);
    if(it.O){
      const Oc=it.O.slice(0,-1).map(q=>[q[0]+ox,q[1]+oy]); poly(LB,Oc,true);
      if($('onlyb').checked){ const aO=polyArea(it.O), tol=Math.max(1,0.04*Math.sqrt(aO)); // kotak tertutup di dalam bidang = bangunan
        for(const p of it.P){ if(p.length<4) continue; const a=p[0], b=p[p.length-1]; if(Math.hypot(a[0]-b[0],a[1]-b[1])>tol) continue;
          const ar=polyArea(p); if(ar<4||ar>0.85*aO) continue;
          let mx=0,my=0; p.forEach(q=>{ mx+=q[0]; my+=q[1]; }); mx/=p.length; my/=p.length;
          if(!inPoly(it.O,mx,my)) continue;
          const pts=Math.hypot(a[0]-b[0],a[1]-b[1])<1e-6?p.slice(0,-1):p;
          const eb=0.4*(+$('neat').value||1.2)*(it.tf?it.tf.k:1), cl=cleanRing(pts.concat([pts[0]]),eb).slice(0,-1);
          poly('BANGUNAN',cl.map(q=>[q[0]+ox,q[1]+oy]),true); } }
      const c=labelPt(Oc);
      for(const t of labelBlock(Oc,c,[[LN,nibTxt(r)],[LS,r.no_su||''],[LH,r.no_hak||'']],0.5)) ctext(t.l,t.x,t.y,t.h,t.s);
    } else if(window.SEQMODE){ // bidang tertutup tidak ditemukan: NIB tetap ditulis di tengah bingkai (hanya setelah tombol 'Cocokkan menurut urutan')
      let tx,ty; if(it.tf){ const q=tfPt(it.tf,it.tf.W/2,it.tf.H/2); tx=q[0]+ox; ty=q[1]+oy; } else { tx=(it.mn[0]+it.mx[0])/2+ox; ty=(it.mn[1]+it.mx[1])/2+oy; }
      const ls=[[LN,nibTxt(r)],[LS,r.no_su||''],[LH,r.no_hak||'']].filter(q=>String(q[1]).trim()), gg=0.75;
      ls.forEach((q,i)=>ctext(q[0],tx,ty+(ls.length-1)*gg/2-i*gg,0.5,String(q[1]).trim()));
    }
    for(const p of (it.R||[])) poly(LJ,p.map(q=>[q[0]+ox,q[1]+oy]),false);
    for(const q of (it.nb||[])) ctext('TETANGGA',q.pt[0]+ox,q.pt[1]+oy,4,q.show||q.n5);
    if(it.tx!==undefined) continue;
    const x0=it.mn[0]+ox,y0=it.mn[1]+oy,x1=it.mx[0]+ox,y1=it.mx[1]+oy,pad=10;
        const t=[r.nib?'NIB '+r.nib:'','SU '+r.no_su+'  Kotak '+r.kotak,'Luas SU '+r.luas+' m2']; if(it.failed) t.push('DIGITASI OTOMATIS GAGAL - gambar manual di atas sketsa'); if(it.O) t.push('Luas gambar '+it.area.toFixed(2)+' m2'); if(it.nbs) t.push('Tetangga: '+it.nbs); t.push(r.pemohon);
    t.filter(Boolean).forEach((s,j)=>text('LABEL',x0-pad,y1+pad+35-j*6.5,5,s));
  }
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'OBJECTS');
  w(0,'DICTIONARY');w(5,hRoot);w(330,0);w(100,'AcDbDictionary');w(281,1); w(3,'ACAD_PLOTSTYLENAME');w(350,hPSD); if(imgs.length){ w(3,'ACAD_IMAGE_DICT');w(350,hDict); } const hPD=ul?H():null; if(ul){ w(3,'ACAD_PDFDEFINITIONS');w(350,hPD); }
  if(imgs.length){ w(0,'DICTIONARY');w(5,hDict);w(330,hRoot);w(100,'AcDbDictionary');w(281,1); imgs.forEach(m=>{ w(3,m.nm);w(350,m.hD); });
    imgs.forEach(m=>{ const t=m.it.tf;
      w(0,'IMAGEDEF');w(5,m.hD);w(102,'{ACAD_REACTORS');w(330,hDict);w(330,m.hR);w(102,'}');w(330,hDict);w(100,'AcDbRasterImageDef');w(90,0);w(1,m.nm);w(10,t.W);w(20,t.H);w(11,0.01);w(21,0.01);w(280,1);w(281,0);
      w(0,'IMAGEDEF_REACTOR');w(5,m.hR);w(330,m.hE);w(100,'AcDbRasterImageDefReactor');w(90,2);w(330,m.hE); }); }
  w(0,'ACDBDICTIONARYWDFLT');w(5,hPSD);w(330,hRoot);w(100,'AcDbDictionary');w(281,1);w(3,'Normal');w(350,hPH);w(100,'AcDbDictionaryWithDefault');w(340,hPH);
  w(0,'ACDBPLACEHOLDER');w(5,hPH);w(330,hPSD);
  if(ul){ w(0,'DICTIONARY');w(5,hPD);w(330,hRoot);w(100,'AcDbDictionary');w(281,1); uls.forEach(m=>{ w(3,m.nm);w(350,m.hD); });
    uls.forEach(m=>{ w(0,'PDFDEFINITION');w(5,m.hD);w(102,'{ACAD_REACTORS');w(330,hPD);w(330,m.hE);w(102,'}');w(330,hPD);w(100,'AcDbUnderlayDefinition');w(1,asc(ul.file));w(2,String(m.pg)); }); }
  w(0,'ENDSEC');w(0,'EOF');
  return L.join('\n');
}
function mkScr(items,file,fix){ // pasang underlay lalu PAS-kan ke bingkai digitasi lewat bounding box (tidak bergantung pada asumsi satuan)
  fix=fix||1;
  const L=['FILEDIA','0','INSUNITS','6','(vl-load-com)',
   '(defun su-fit (w h x y a / e mn mx w1 h1 p f n) (setq e (vlax-ename->vla-object (entlast)) p (vlax-3d-point x y 0.0)) (vla-getboundingbox e (quote mn) (quote mx)) (setq mn (vlax-safearray->list mn) mx (vlax-safearray->list mx) w1 (- (car mx) (car mn)) h1 (- (cadr mx) (cadr mn))) (if (and (> w1 1e-9) (> h1 1e-9)) (progn (setq f (/ w w1)) (vla-scaleentity e p f) (setq n (vlax-3d-point (+ x (* f (- (car mn) x))) (+ y (* f (- (cadr mn) y))) 0.0)) (vla-move e n p) (if (> (abs (- (/ h (* f h1)) 1.0)) 0.02) (princ (strcat "!! rasio tinggi/lebar tidak cocok: " (rtos (/ h (* f h1)) 2 3) " "))))) (vla-rotate e p a) (princ))',
   '-LAYER','S','UNDERLAY_SU',''];
  for(const it of items){ const t=it.tf; if(!t) continue;
    const px=t.flip?t.W:0, py=t.flip?0:t.H, q=tfPt(t,px,py), rot=Math.atan2(t.sa,t.ca)*180/Math.PI+(t.flip?180:0);
    const s=DPI*t.mpp*t.k/0.0254*fix, w=t.W*t.mpp*t.k*fix, h=t.H*t.mpp*t.k*fix, x=f6(q[0]+it.ox), y=f6(q[1]+it.oy);
    L.push('-PDFATTACH','"'+file+'"',String(t.pg+1),x+','+y,s.toPrecision(8),'0','(su-fit '+f6(w)+' '+f6(h)+' '+x+' '+y+' '+(rot*Math.PI/180).toFixed(8)+')'); }
  L.push('-LAYER','S','0','','ZOOM','E','FILEDIA','1','');
  return L.join('\r\n');
}
$('seq').addEventListener('click',()=>{
  const rows=FILEROWS?FILEROWS.map(r=>({...r})):parseCSV($('csv').value);
  if(!rows.length){ log('!! Muat Excel/CSV dulu.',true); return; }
  rows.forEach((r,i)=>{ r.halaman_sketsa=String(2*i+2); }); setCSV(rows);
  window.SEQMODE=true;
  log(`Dicocokkan menurut URUTAN tanpa OCR: baris Excel ke-n memakai halaman sketsa 2n (Excel ${rows.length} baris, PDF ${pdf?pdf.numPages:'?'} halaman). Pastikan urutan Excel = urutan PDF (data SU lalu sketsa), lalu klik Proses.`,true);
  if(pdf&&pdf.numPages<2*rows.length) log('!! PDF kurang halaman untuk semua baris Excel.');
});
$('dlul').addEventListener('click',()=>{
  if(!result) return;
  try{ const f=$('pdf').files&&$('pdf').files[0], cp=($('ulpath').value||'').trim(), file=cp||(f?f.name:'surat_ukur.pdf'), fix=+$('ulfix').value||1;
    const its=result.items.filter(i=>i.tf), dxf=dxf2k(result.items,result.cols,result.gap,[],null,{file,fix});
    download(OUTNAME+'.dxf',new Blob([dxf],{type:'application/dxf'}));
    log(`Selesai: ${OUTNAME}.dxf berisi ${its.length} halaman sketsa sebagai PDF underlay (layer UNDERLAY_SU). DXF ini mencari PDF dengan nama persis: "${file}"`+(cp?' (path lengkap).':'. Tanpa folder, jadi PDF HARUS ada di folder yang SAMA dengan DXF dan namanya HARUS identik. Lebih aman pakai tombol ZIP.'));
  }catch(err){ log('!! '+err.message); }
});
$('dlulzip').addEventListener('click',async()=>{
  if(!result) return;
  const f=$('pdf').files&&$('pdf').files[0];
  if(!f){ log('!! File PDF belum dipilih.',true); return; }
  $('dlulzip').disabled=true;
  try{
    const safe=OUTNAME+'.pdf', fix=+$('ulfix').value||1;
    const its=result.items.filter(i=>i.tf); window.SU_FRAME=true; const dxf=dxf2k(result.items,result.cols,result.gap,[],null,null); window.SU_FRAME=false;
    log('Menyusun ZIP (DXF + salinan PDF)...');
    const z=new JSZip();
    z.file(OUTNAME+'.dxf',dxf);
    z.file(safe,await f.arrayBuffer());
    z.file(OUTNAME+'.scr',mkScr(its,safe,fix));
    z.file('BACA_DULU.txt','1. Ekstrak ZIP ini SEMUA ke satu folder (klik kanan ZIP > Properties > Unblock dulu bila Windows memblokir).\r\n2. Buka '+OUTNAME+'.dxf dari folder hasil ekstrak (jangan dari dalam ZIP).\r\n3. Ketik SCRIPT di AutoCAD (2017 ke atas, bukan LT), pilih '+OUTNAME+'.scr.\r\nUnderlay otomatis dipaskan ke bingkai halaman (layer FRAME) hasil digitasi, jadi ukurannya mengikuti digitasi.\r\nJangan ganti nama '+OUTNAME+'.pdf.\r\n');
    download(OUTNAME+'.zip',await z.generateAsync({type:'blob',compression:'STORE'}));
    log(`Selesai: ${OUTNAME}.zip berisi ${OUTNAME}.dxf (${its.length} underlay) + ${safe} (salinan dari ${f.name}). Ekstrak SEMUA ke satu folder, lalu buka DXF dari folder itu dan jalankan SCRIPT > ${OUTNAME}.scr.`);
  }catch(err){ log('!! '+err.message); }
  $('dlulzip').disabled=false;
});
$('dlras').addEventListener('click',async()=>{ // utama: PDF dipecah per halaman sketsa -> gambar JPG -> raster IMAGE per bidang di DXF (lebih ringan dari PDF underlay bila bidangnya banyak)
  if(!result) return;
  $('dlras').disabled=true;
  try{
    const its=result.items.filter(i=>i.tf);
    const imgs=its.map((it,i)=>({it,nm:'sketsa_'+String(i+1).padStart(3,'0')+'_hal'+(it.tf.pg+1)+'_'+String(it.r.nib||it.r.no_su||'bidang').replace(/[^\w\-]+/g,'_')+'.jpg'}));
    window.SU_FRAME=true; const dxf=dxf2k(result.items,result.cols,result.gap,imgs,null,null); window.SU_FRAME=false;
    log('Mengubah '+its.length+' halaman sketsa menjadi gambar raster...');
    const z=new JSZip(); z.file(OUTNAME+'.dxf',dxf);
    let n=0;
    for(const m of imgs){ const t=m.it.tf, page=await pdf.getPage(t.pg+1), vp=page.getViewport({scale:DPI/72});
      const c0=document.createElement('canvas'); c0.width=t.W; c0.height=t.H; const g0=c0.getContext('2d'); g0.fillStyle='#fff'; g0.fillRect(0,0,t.W,t.H);
      await page.render({canvasContext:g0,viewport:vp}).promise;
      let cv=c0; if(t.flip){ cv=document.createElement('canvas'); cv.width=t.W; cv.height=t.H; const g1=cv.getContext('2d'); g1.translate(t.W,t.H); g1.rotate(Math.PI); g1.drawImage(c0,0,0); }
      z.file(m.nm,await new Promise(res=>cv.toBlob(res,'image/jpeg',0.85)));
      log('gambar '+ ++n+'/'+its.length+' ('+m.nm+')'); await tick(); }
    z.file('BACA_DULU.txt','1. Ekstrak ZIP ini SEMUA ke satu folder.\r\n2. Buka '+OUTNAME+'.dxf dari folder hasil ekstrak (jangan dari dalam ZIP). Gambar sketsa per halaman (layer GAMBAR) otomatis termuat dari folder yang sama, sudah tersusun mengikuti grid digitasi.\r\nJangan ganti nama file .jpg-nya. Bila gambar terasa berat, bekukan (freeze) layer GAMBAR atau unload gambar yang tidak dipakai lewat perintah IMAGE.\r\n');
    download(OUTNAME+'.zip',await z.generateAsync({type:'blob',compression:'STORE'}));
    log('Selesai: '+OUTNAME+'.zip berisi '+OUTNAME+'.dxf + '+its.length+' gambar sketsa per halaman (raster, layer GAMBAR). Ekstrak SEMUA ke satu folder, lalu buka DXF dari folder itu.');
  }catch(err){ log('!! '+err.message); }
  $('dlras').disabled=false;
});
$('dlimg').addEventListener('click',async()=>{
  if(!result) return; $('dlimg').disabled=true; $('dlul').disabled=true; $('dlulzip').disabled=true; $('dlras').disabled=true; log('Menyusun semua sketsa menjadi satu gambar besar...');
  try{
    const its=result.items.filter(i=>i.tf); build(result.items,result.cols,result.gap);
    const cor=it=>{ const t=it.tf; return [[0,0],[t.W,0],[t.W,t.H],[0,t.H]].map(([a,b])=>{ const q=tfPt(t,a,b); return [q[0]+it.ox,q[1]+it.oy]; }); };
    let X0=1e18,Y0=1e18,X1=-1e18,Y1=-1e18; its.forEach(it=>cor(it).forEach(([x,y])=>{ X0=Math.min(X0,x); X1=Math.max(X1,x); Y0=Math.min(Y0,y); Y1=Math.max(Y1,y); }));
    const bw=X1-X0, bh=Y1-Y0; let sp=Math.min(...its.map(i=>i.tf.mpp*i.tf.k));
    sp*=Math.max(1,bw/sp/14000,bh/sp/14000,Math.sqrt(bw*bh)/sp/Math.sqrt(60e6));
    const W=Math.ceil(bw/sp), H=Math.ceil(bh/sp), c=document.createElement('canvas'); c.width=W; c.height=H;
    const g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,W,H); g.globalCompositeOperation='multiply';
    let n=0;
    for(const it of its){ const t=it.tf, page=await pdf.getPage(t.pg+1), vp=page.getViewport({scale:DPI/72});
      const c0=document.createElement('canvas'); c0.width=t.W; c0.height=t.H; const g0=c0.getContext('2d'); g0.fillStyle='#fff'; g0.fillRect(0,0,t.W,t.H);
      await page.render({canvasContext:g0,viewport:vp}).promise;
      let cv=c0; if(t.flip){ cv=document.createElement('canvas'); cv.width=t.W; cv.height=t.H; const g1=cv.getContext('2d'); g1.translate(t.W,t.H); g1.rotate(Math.PI); g1.drawImage(c0,0,0); }
      const s=t.mpp*t.k, p0=tfPt(t,0,0);
      g.setTransform(s*t.ca/sp,-s*t.sa/sp,s*t.sa/sp,s*t.ca/sp,(p0[0]+it.ox-X0)/sp,(Y1-p0[1]-it.oy)/sp); g.drawImage(cv,0,0); g.setTransform(1,0,0,1,0,0);
      log(`gambar ${++n}/${its.length}`); await tick(); }
    const jpg=await new Promise(res=>c.toBlob(res,'image/jpeg',0.85)), name='su_susunan.jpg';
    const imgs=[], dxf=dxf2k(result.items,result.cols,result.gap,imgs,{name,x0:X0,y0:Y1-H*sp,sp,W,H});
    download(OUTNAME+'.dxf',new Blob([dxf],{type:'application/dxf'})); setTimeout(()=>download(name,jpg),700);
    log(`Selesai: 2 file, ${OUTNAME}.dxf dan ${name} (${W}x${H} px). Simpan keduanya di FOLDER YANG SAMA, lalu buka DXF di CAD. Layer GAMBAR = scan sketsa tersusun. Bila browser menanyakan izin unduh banyak file, pilih Izinkan.`);
  }catch(err){ log('!! '+err.message); }
  $('dlimg').disabled=false; $('dlul').disabled=false; $('dlulzip').disabled=false; $('dlras').disabled=false;
});

$('datafile').addEventListener('change',async e=>{
  window.SEQMODE=false;
  const f=e.target.files[0]; if(!f) return;
  try{ OUTNAME=f.name.replace(/\.[^.]+$/,'').replace(/[^\w\-]+/g,'_')||'su_digitasi_underlay'; FILEROWS=await readDataFile(f); setCSV(FILEROWS);
    const nh=FILEROWS.filter(r=>r.halaman_sketsa).length;
    log(`File data: ${FILEROWS.length} baris dibaca dari ${f.name} (contoh NIB: ${FILEROWS.slice(0,2).map(r=>r.nib||'-').join(' | ')}).`+(nh===FILEROWS.length?' Semua baris sudah punya halaman_sketsa, pencocokan tidak diperlukan.':(pdf?' Klik Proses (dicocokkan menurut urutan) atau "Cocokkan halaman (OCR)" bila urutan tidak cocok.':' Sekarang pilih file PDF.')),true); }
  catch(err){ FILEROWS=null; log('!! Gagal membaca file: '+err.message,true); }
});
$('loadsu').addEventListener('click',async()=>{
  window.SEQMODE=false;
  if(!pdf) return;
  $('loadsu').disabled=true; $('run').disabled=true; log('Memuat OCR (tesseract.js)...',true);
  try{ const rows=await loadSUToCSV(log); log(`Selesai: ${rows.length} bidang cocok dan dimuat ke tabel. Periksa/koreksi, lalu klik Proses.`); }
  catch(err){ log('!! '+err.message); }
  $('loadsu').disabled=false; $('run').disabled=false;
});
$('run').addEventListener('click',async()=>{
  if(!pdf) return;
  let rows=parseCSV($('csv').value);
  const scale=+$('scale').value||2500, cols=Math.max(1,+$('cols').value||5), gap=+$('gap').value||0;
  const fit=$('fit').checked, closep=$('closep').checked;
  const mpp=25.4/DPI*scale/1000;
  EPS=Math.max(0.5,(+$('neat').value||1.2)/mpp); SNAP=3*EPS; MINL=(+$('minl').value||0)/mpp; VWA=15*(+$('neat').value||1.2)/(mpp*mpp); ROADMIN=2.5/mpp; ROADMAX=20/mpp;
  $('run').disabled=true; $('dl').disabled=true; $('dlzip').disabled=true; $('dltet').disabled=true; $('dlimg').disabled=true; $('dlul').disabled=true; $('dlulzip').disabled=true; $('dlras').disabled=true;
  log(`Memproses ${rows.length} bidang...`,true);
  OCR.on=false;
  // Default: cocokkan menurut URUTAN (baris Excel ke-n -> halaman sketsa 2n).
  // OCR hanya dipakai bila checkbox "Cocokkan halaman dengan OCR" di Pengaturan
  // lanjutan dinyalakan (lambat, butuh internet; untuk kasus urutan Excel != urutan PDF).
  const wantOCR=$('useocr').checked;
  const needMatch=rows.length===0||rows.every(r=>!r.halaman_sketsa)||(!!FILEROWS&&rows.some(r=>!r.halaman_sketsa));
  const useNb=false, useSU=wantOCR&&needMatch;
  if(!wantOCR&&!rows.length){ log('!! Tidak ada data bidang: muat Excel/CSV dulu, atau nyalakan "Cocokkan halaman dengan OCR" di Pengaturan lanjutan agar data dibaca dari PDF.',true);
    $('run').disabled=false; $('dl').disabled=false; $('dlzip').disabled=false; $('dltet').disabled=false; $('dlimg').disabled=false; $('dlul').disabled=false; $('dlulzip').disabled=false; $('dlras').disabled=false; return; }
  if(!wantOCR&&rows.some(r=>!r.halaman_sketsa)){
    let n=0; rows.forEach((r,i)=>{ if(!r.halaman_sketsa){ r.halaman_sketsa=String(2*i+2); n++; } }); setCSV(rows); window.SEQMODE=true;
    log(`Dicocokkan menurut URUTAN tanpa OCR: ${n} baris belum punya halaman_sketsa, baris Excel ke-n memakai halaman sketsa 2n. Pastikan urutan Excel = urutan PDF (data SU lalu sketsa). Bila urutan tidak cocok, nyalakan "Cocokkan halaman dengan OCR" di Pengaturan lanjutan lalu Proses lagi.`,true);
    if(pdf&&pdf.numPages<2*rows.length) log('!! PDF kurang halaman untuk semua baris Excel.');
  }
  if(useNb||useSU){
    try{ log('Memuat OCR (tesseract.js)...'); await loadTess();
      if(useNb){ OCR.worker=OCR.worker||await mkWorker();
        await OCR.worker.setParameters({tessedit_char_whitelist:'0123456789',tessedit_pageseg_mode:'11'}); OCR.on=true; }
      if(useSU){ OCR.tw=OCR.tw||await mkWorker();
        await OCR.tw.setParameters({tessedit_pageseg_mode:'6'}); }
      log('OCR siap.'); }
    catch(err){ log('!! OCR gagal: '+err.message+' (lanjut memakai CSV / tanpa nomor tetangga)'); OCR.tw=null; }
  }
  if(useSU&&OCR.tw){ try{ rows=await loadSUToCSV(log); }catch(err){ log('!! baca SU gagal: '+err.message); } }
  NBALLOW=new Set(rows.map(r=>String(r.nib||'').replace(/\D/g,'').slice(-5)).filter(x=>x.length===5));
  const items=[];
  for(let i=0;i<rows.length;i++){
    const r=rows[i];
    const pg=parseInt(r.halaman_sketsa,10)-1;
    if(!(pg>=0&&pg<pdf.numPages)){ log(`!! ${r.nib||r.no_su}: halaman ${r.halaman_sketsa} di luar PDF`); continue; }
    await tick();
    const ff=r.putar===''||r.putar===undefined?(ARR?0:null):parseInt(r.putar,10);
    let v;
    try{ v=await vectorize(pg,ff);
      // Cadangan: garis hitam bisa hanya menangkap sebagian bidang (mis. terpotong garis jalan -> skala jadi 1:10000).
      // Bandingkan dengan cincin abu-abu (sorotan batas bidang). Bila cincin abu-abu jauh lebih besar dan skalanya baku, pakai cincin itu.
      if(v&&v.outline&&!v.gray){
        const STD0=[100,200,250,500,1000,1250,1500,2000,2500,3000,4000,5000,10000];
        const pa=q=>(q&&q.outline)?Math.abs(polyArea(q.outline))+(q.extraPx||0):0;
        const plaus=q=>{ const a=pa(q); if(!(a>0)) return false; if(!(+r.luas>0)) return true; const est=scale*Math.sqrt(+r.luas/(a*mpp*mpp)); return STD0.some(b=>Math.abs(Math.log(b/est))<0.15); };
        let v2=null; try{ v2=await vectorize(pg,ff,true); }catch(e2){}
        if(v2&&v2.outline&&!(v2.gray&&v2.gray.fill)&&plaus(v2)){
          const a1=pa(v), a2=pa(v2);
          if(!plaus(v)||a2>=1.6*a1){
            const blk=v; v=v2; v.sub=Math.round(a1/a2*100);
            try{ const rd=findRoads(blk.polysRaw||blk.polys,v.outline).map(p=>fitCollapseOpen(straightenOpen(simplifyOpenVW(p,VWA),EPS),EPS)); if(rd.length) v.roads=rd; }catch(e3){} // jalan tetap diambil dari garis hitam
          }
        }
      }
    }catch(err){ log(`!! ${r.nib||r.no_su}: ${err.message}`); if($('img').checked) await blank(r,pg,mpp,items); continue; }
    if(!v||!v.polys.length){ log(`!! ${r.nib||r.no_su}: tidak ada garis (dibuat bingkai + gambar untuk digitasi manual)`); if($('img').checked) await blank(r,pg,mpp,items); continue; }
    let P=v.polys.map(p=>p.map(([x,y])=>[x*mpp,(v.H-y)*mpp]));
    let cx=0,cy=0,c=0; P.forEach(p=>p.forEach(q=>{cx+=q[0];cy+=q[1];c++;})); cx/=c; cy/=c;
    let th=0, nMsg='';
    const ca=Math.cos(th), sa=Math.sin(th);
    P=P.map(p=>p.map(([x,y])=>{ const dx=x-cx,dy=y-cy; return [dx*ca-dy*sa, dx*sa+dy*ca]; }));
    let O=null, A0=0;
    if(closep&&v.outline){ O=v.outline.map(([x,y])=>{ const dx=x*mpp-cx, dy=(v.H-y)*mpp-cy; return [dx*ca-dy*sa, dx*sa+dy*ca]; }); A0=polyArea(O)+(v.extraPx||0)*mpp*mpp; }
    let R=(closep&&v.roads?v.roads:[]).map(p=>p.map(([x,y])=>{ const dx=x*mpp-cx, dy=(v.H-y)*mpp-cy; return [dx*ca-dy*sa, dx*sa+dy*ca]; }));
    let k=1, scMsg='', estV=0;
    { let Aref=A0; if(!(Aref>0)){ const all=[]; P.forEach(p=>p.forEach(q=>all.push(q))); Aref=hullArea(all); }
      const lu=+r.luas;
      if(Aref>0&&lu>0){
        { // skala tiap sketsa ditebak dari luas, dibulatkan ke skala baku; bila 'Sesuaikan ke luas Excel' dicentang, skala ditimpa agar luas gambar = luas Excel
          const est=(estV=scale*Math.sqrt(lu/Aref)), STD=[100,200,250,500,1000,1250,1500,2000,2500,3000,4000,5000,10000];
          let bs=STD[0]; STD.forEach(v=>{ if(Math.abs(Math.log(v/est))<Math.abs(Math.log(bs/est))) bs=v; });
          if(Math.abs(Math.log(bs/est))<0.15){ k=bs/scale; scMsg=`  skala 1:${bs}`; } else { k=est/scale; scMsg=`  !! skala tidak baku (perkiraan 1:${Math.round(est)}), pakai perkiraan`; }
        }
        if(fit) k=Math.sqrt(lu/Aref);
      }
    }
    if(k!==1){ P=P.map(p=>p.map(([x,y])=>[x*k,y*k])); if(O) O=O.map(([x,y])=>[x*k,y*k]); R=R.map(p=>p.map(([x,y])=>[x*k,y*k])); }
    const area=O?A0*k*k:0;
    if(fit&&O&&+r.luas>0) scMsg+=`  (dipaskan ke luas ${r.luas})`;
    const areaMsg=O?`  luas gambar ${area.toFixed(1)} m2 (SU ${r.luas}, selisih ${((area/(+r.luas)-1)*100).toFixed(1)}%)${v.dil?`  [garis ada celah, ditutup dilatasi ${v.dil}px]`:''}${v.sub?`  [garis hitam hanya menangkap ${v.sub}% bidang, dipakai cincin abu-abu]`:''}${v.gray?`  [${v.gray.fill?'isian abu-abu (persil kecil) - periksa: ':'garis batas abu-abu/putus-putus: '}${v.gray.count>1?v.gray.count+' bidang (A,B,..) dalam satu sketsa, ':''}ambang ${v.gray.hi}]`:''}`:(closep?'  !! bidang tertutup tidak ditemukan':'');
    let mn=[1e18,1e18],mx=[-1e18,-1e18];
    P.forEach(p=>p.forEach(([x,y])=>{ if(x<mn[0])mn[0]=x; if(y<mn[1])mn[1]=y; if(x>mx[0])mx[0]=x; if(y>mx[1])mx[1]=y; }));
    const nb=[];
    if(v.words&&v.words.length){ const own=String(r.nib||r.no_su||'').split('.').pop(), seen=new Set();
      for(const w of v.words){ if(w.t===own||seen.has(w.t)) continue; seen.add(w.t);
        const dx=w.x*mpp-cx, dy=(v.H-w.y)*mpp-cy; nb.push({n5:w.t,pt:[(dx*ca-dy*sa)*k,(dx*sa+dy*ca)*k]}); } }
    const tf={pg,W:v.W,H:v.H,cx,cy,ca,sa,k,mpp,flip:!!v.flipped};
    if($('img').checked){ mn=[1e18,1e18]; mx=[-1e18,-1e18]; [[0,0],[v.W,0],[v.W,v.H],[0,v.H]].forEach(([a,b])=>{ const q=tfPt(tf,a,b); mn[0]=Math.min(mn[0],q[0]); mn[1]=Math.min(mn[1],q[1]); mx[0]=Math.max(mx[0],q[0]); mx[1]=Math.max(mx[1],q[1]); }); }
    items.push({r,P,mn,mx,O,area,nb,R,tf,est:estV});
    log(`${r.nib||r.no_su}${scMsg}  hal ${pg+1}  polyline ${P.length}${areaMsg}${R.length?'  jalan '+R.length+' garis':''}${nb.length?'  tetangga(OCR): '+nb.map(q=>q.n5).join(','):''}`);
    logEl.scrollTop=1e9;
  }
  if(!items.length){ log('Tidak ada hasil.'); $('run').disabled=false; return; }
  if(!fit){ // tanpa 'sesuaikan luas': SATU skala baku untuk semua bidang (median perkiraan), supaya ukuran antar bidang konsisten
    const ks=items.filter(i=>i.est>0).map(i=>i.est).sort((a,b)=>a-b);
    if(ks.length){ const med=ks[Math.floor(ks.length/2)], STD=[100,200,250,500,1000,1250,1500,2000,2500,3000,4000,5000,10000];
      let bs=STD[0]; STD.forEach(v=>{ if(Math.abs(Math.log(v/med))<Math.abs(Math.log(bs/med))) bs=v; });
      const kG=bs/scale, sc=(f)=>(q=>[q[0]*f,q[1]*f]);
      for(const it of items){ if(!it.tf||!(it.tf.k>0)) continue; const f=kG/it.tf.k; if(Math.abs(f-1)<1e-9) continue; const m=sc(f);
        it.P=it.P.map(p=>p.map(m)); if(it.O) it.O=it.O.map(m); it.R=it.R.map(p=>p.map(m)); (it.nb||[]).forEach(n=>{ n.pt=m(n.pt); });
        it.mn=m(it.mn); it.mx=m(it.mx); it.area*=f*f; it.tf.k=kG; }
      log(`Skala seragam untuk semua bidang: 1:${bs} (median perkiraan 1:${Math.round(med)} dari ${ks.length} bidang).`);
      items.forEach(it=>{ const lu=+it.r.luas; if(it.O&&lu>0){ const d=(it.area/lu-1)*100; if(Math.abs(d)>25) log(`!! ${it.r.nib||it.r.no_su}: luas gambar ${it.area.toFixed(0)} m2 vs SU ${lu} m2 (selisih ${d.toFixed(0)}%), cek garis batas bidang ini`); } }); } }
  if(false) describeNb(items,log);
  if(false) assemble(items,gap,log);
  if(window.SEQMODE) log(`Mode urutan AKTIF: NIB ditulis di tengah bingkai untuk ${items.filter(i=>!i.O&&nibTxt(i.r)).length} bidang yang bidang tertutupnya tidak ditemukan.`);
  else log('Mode urutan tidak aktif: NIB di tengah bingkai tidak ditulis (klik "1b. Cocokkan menurut urutan" lalu Proses).');
  preview(items,cols,gap);
  result={items,cols,gap};
  log(`Selesai: ${items.length} bidang.`);
  $('run').disabled=false; $('dl').disabled=false; $('dlzip').disabled=false; $('dltet').disabled=false; $('dlimg').disabled=false; $('dlul').disabled=false; $('dlulzip').disabled=false; $('dlras').disabled=false;
});

try{ const om=localStorage.getItem('su-outmode'); if(om==='pdf'||om==='raster') $('outmode').value=om; }catch(e){}
$('outmode').addEventListener('change',()=>{ try{ localStorage.setItem('su-outmode',$('outmode').value); }catch(e){} });
$('go').addEventListener('click',async()=>{
  if($('run').disabled){ log('!! Pilih file Excel/CSV dan PDF dulu.',true); return; }
  $('go').disabled=true; $('run').click();
  await new Promise(r=>setTimeout(r,400));
  while($('run').disabled) await new Promise(r=>setTimeout(r,500));
  if(result) ($('outmode').value==='pdf'?$('dlulzip'):$('dlras')).click(); else log('!! Tidak ada hasil untuk diunduh.');
  $('go').disabled=false;
});
$('dl').addEventListener('click',()=>{
  if(!result) return;
  download(OUTNAME+'_grid.dxf',new Blob([dxfOf(result.items,result.cols,result.gap)],{type:'application/dxf'}));
});
$('dltet').addEventListener('click',()=>{
  if(!result) return;
  const q=v=>'"'+String(v).replace(/"/g,'""')+'"', rows=['nib,no_su,pemohon,arah,nib_tetangga,ada_di_daftar'];
  for(const it of result.items){
    if(!(it.nb||[]).length){ rows.push([it.r.nib,it.r.no_su,it.r.pemohon,'','',''].map(q).join(',')); continue; }
    for(const n of it.nb) rows.push([it.r.nib,it.r.no_su,it.r.pemohon,n.dir||'',n.show||n.n5,n.j>=0?'ya':'tidak'].map(q).join(','));
  }
  download(OUTNAME+'_tetangga.csv',new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv'}));
});
$('dlzip').addEventListener('click',async()=>{
  if(!result) return;
  const z=new JSZip();
  for(const it of result.items){ z.file(String(it.r.nib||it.r.no_su||'bidang').replace(/[^\w.\-]+/g,'_')+'.dxf',dxfOf([it],1,result.gap)); }
  download(OUTNAME+'_per_bidang.zip',await z.generateAsync({type:'blob'}));
});
})();

/* ---------- Fitur: Titik ukur EGStar -> DXF (CSV/DXF, TM-3 zona 48.1) ---------- */
/* Semua nama diawali eg- / eg untuk menghindari tabrakan dengan kode Surat Ukur di atas. */
const EG_A_WGS = 6378137.0, EG_F_WGS = 1/298.257223563;
function egTmForward(latDeg, lonDeg, lon0Deg, k0, E0, N0){
  const n = EG_F_WGS/(2-EG_F_WGS), n2=n*n, n3=n2*n, n4=n3*n, n5=n4*n, n6=n5*n;
  const A = EG_A_WGS/(1+n)*(1+n2/4+n4/64+n6/256);
  const al = [
    n/2 - 2*n2/3 + 5*n3/16 + 41*n4/180 - 127*n5/288 + 7891*n6/37800,
    13*n2/48 - 3*n3/5 + 557*n4/1440 + 281*n5/630 - 1983433*n6/1935360,
    61*n3/240 - 103*n4/140 + 15061*n5/26880 + 167603*n6/181440,
    49561*n4/161280 - 179*n5/168 + 6601661*n6/7257600,
    34729*n5/80640 - 3418889*n6/1995840,
    212378941*n6/319334400
  ];
  const rad = Math.PI/180;
  const phi = latDeg*rad, dl = (lonDeg-lon0Deg)*rad;
  const c = 2*Math.sqrt(n)/(1+n);
  const sp = Math.sin(phi);
  const tt = Math.sinh(Math.atanh(sp) - c*Math.atanh(c*sp));
  const xi = Math.atan2(tt, Math.cos(dl));
  const eta = Math.atanh(Math.sin(dl)/Math.sqrt(1+tt*tt));
  let E = eta, N = xi;
  for(let j=1;j<=6;j++){
    E += al[j-1]*Math.cos(2*j*xi)*Math.sinh(2*j*eta);
    N += al[j-1]*Math.sin(2*j*xi)*Math.cosh(2*j*eta);
  }
  return {x: E0 + k0*A*E, y: N0 + k0*A*N};
}
function egParseCSV(text){
  const lines = text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(l=>l.trim()!=='');
  if(lines.length<2) throw new Error('CSV kosong atau hanya berisi header.');
  const sep = (lines[0].split(';').length > lines[0].split(',').length) ? ';' : ',';
  const head = lines[0].split(sep).map(s=>s.trim().toLowerCase());
  const find = (...names)=>{ for(const n of names){const i=head.indexOf(n); if(i>=0) return i;} return -1; };
  const iN = find('point name','name','point'), iLat = find('latitude','lat'),
        iLon = find('longitude','lon','long'), iZ = find('height','elevation','z');
  if(iN<0||iLat<0||iLon<0) throw new Error('Kolom Point name / Latitude / Longitude tidak ditemukan. Kolom yang ada: '+head.join(', '));
  const rows=[]; let tertukar=false;
  for(let i=1;i<lines.length;i++){
    const pp = lines[i].split(sep);
    const name = (pp[iN]||'').trim();
    const lat = parseFloat(pp[iLat]), lon = parseFloat(pp[iLon]);
    if(!name || isNaN(lat) || isNaN(lon)) continue;
    const z = iZ>=0 ? (parseFloat(pp[iZ])||0) : 0;
    let la=lat, lo=lon;
    if(Math.abs(la)>90 && Math.abs(lo)<=90){ la=lon; lo=lat; tertukar=true; }
    rows.push({name,lat:la,lon:lo,z});
  }
  if(!rows.length) throw new Error('Tidak ada baris titik yang valid.');
  rows.tertukar=tertukar;
  return rows;
}
function egParseDXF(text){
  const L=text.replace(/\r/g,'').split('\n');
  const pr=[]; for(let i=0;i+1<L.length;i+=2) pr.push([parseInt(L[i].trim(),10), L[i+1]]);
  let i=0; while(i<pr.length && !(pr[i][0]===2 && pr[i][1].trim()==='ENTITIES')) i++;
  if(i>=pr.length) throw new Error('Bagian ENTITIES tidak ditemukan. Bukan file DXF yang valid?');
  const pts=[], labels=[]; let cur=null;
  const clean=t=>t.replace(/\\P/g,' ').replace(/\\[A-Za-z][^;\\]*;/g,'').replace(/[{}]/g,'').replace(/\\\\/g,'\\').trim();
  const flush=()=>{
    if(!cur) return;
    if(cur.t==='POINT' && cur.x!==undefined) pts.push({x:cur.x,y:cur.y,z:cur.z||0});
    else if(cur.t==='MTEXT') labels.push(clean((cur.extra||'')+(cur.txt||'')));
    else if(cur.t==='TEXT') labels.push((cur.txt||'').trim());
    cur=null;
  };
  for(i++; i<pr.length; i++){
    const [c,v]=pr[i];
    if(c===0){ flush(); const tt=v.trim(); if(tt==='ENDSEC') break; cur={t:tt}; continue; }
    if(!cur) continue;
    if(c===10) cur.x=parseFloat(v); else if(c===20) cur.y=parseFloat(v); else if(c===30) cur.z=parseFloat(v);
    else if(c===1) cur.txt=v; else if(c===3 && cur.t==='MTEXT') cur.extra=(cur.extra||'')+v;
  }
  flush();
  if(!pts.length) throw new Error('Tidak ada entitas POINT di DXF ini.');
  if(pts.length!==labels.length) throw new Error('Jumlah titik ('+pts.length+') dan label ('+labels.length+') berbeda, jadi pemasangan menurut urutan tidak aman. Pakai CSV.');
  return pts.map((pp,k)=>({name:labels[k],...pp}));
}
function egBuildDXF(pts, th, off){
  const o=[]; const w=(c,v)=>{o.push(String(c).padStart(3,' '));o.push(String(v));};
  const f=v=>v.toFixed(4);
  w(0,'SECTION');w(2,'HEADER');
  w(9,'$INSUNITS');w(70,6);
  w(9,'$PDMODE');w(70,3);
  w(9,'$PDSIZE');w(40,1);
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'TABLES');
  w(0,'TABLE');w(2,'LTYPE');w(70,1);
  w(0,'LTYPE');w(2,'CONTINUOUS');w(70,0);w(3,'Solid line');w(72,65);w(73,0);w(40,0);
  w(0,'ENDTAB');
  w(0,'TABLE');w(2,'LAYER');w(70,3);
  for(const [nm,col] of [['0',7],['TITIK',1],['LABEL',3]]){
    w(0,'LAYER');w(2,nm);w(70,0);w(62,col);w(6,'CONTINUOUS');
  }
  w(0,'ENDTAB');
  w(0,'ENDSEC');
  w(0,'SECTION');w(2,'ENTITIES');
  for(const pp of pts){
    w(0,'POINT');w(8,'TITIK');w(10,f(pp.x));w(20,f(pp.y));w(30,f(pp.z));
    w(0,'TEXT');w(8,'LABEL');w(10,f(pp.x+off));w(20,f(pp.y+off));w(30,0);
    w(40,th);w(1,pp.name);
  }
  w(0,'ENDSEC');w(0,'EOF');
  return o.join('\r\n')+'\r\n';
}
let egHasil=[], egBaseName='hasil';
const egEl=id=>document.getElementById(id);
function egDownload(name, text, mime){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type:mime}));
  a.download=name; document.body.appendChild(a); a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500);
}
function egTampil(rows,dariDXF){
  let h='<tr><th>Titik</th><th>X (Easting)</th><th>Y (Northing)</th><th>Z</th></tr>';
  for(const pp of rows) h+=`<tr><td>${pp.name}</td><td>${pp.x.toFixed(3)}</td><td>${pp.y.toFixed(3)}</td><td>${pp.z.toFixed(3)}</td></tr>`;
  egEl('eg-tbl').innerHTML=h;
  egEl('eg-btnDxf').disabled=false; egEl('eg-btnCsv').disabled=false;
  if(dariDXF){
    const aneh=rows.some(pp=>pp.x<100000||pp.x>900000||pp.y<0);
    egEl('eg-msg').style.color=aneh?'#b00020':'#555';
    egEl('eg-msg').textContent='Input DXF: koordinat dipakai apa adanya (CM diabaikan), hanya label yang dipindah ke samping titik.'+
      (aneh?' PERINGATAN: ada X/Y yang tidak wajar (X di luar 100.000-900.000 atau Y negatif), kemungkinan proyeksi di EGStar salah. Pakai CSV.':'');
  }
}
/* ---------- Datum input -> WGS84 (untuk CSV; DXF diabaikan) ---------- */
/* Beijing 1954: elipsoid Krassovsky 1940 (a=6378245, 1/f=298.3). CGCS2000: a=6378137, 1/f=298.257222101, praktis = WGS84. */
/* Konversi pakai translasi geosentrik 3-parameter (Molodensky sederhananya: lat/lon -> ECEF -> +dX/dY/dZ -> lat/lon WGS84). */
function egGeodeticToEcef(latDeg, lonDeg, h, a, f){
  const rad = Math.PI/180, phi = latDeg*rad, lam = lonDeg*rad;
  const e2 = f*(2-f), N = a/Math.sqrt(1-e2*Math.sin(phi)*Math.sin(phi));
  return {x:(N+h)*Math.cos(phi)*Math.cos(lam), y:(N+h)*Math.cos(phi)*Math.sin(lam), z:(N*(1-e2)+h)*Math.sin(phi)};
}
function egEcefToGeodetic(x, y, z, a, f){
  const e2 = f*(2-f), ep2 = e2/(1-e2);
  const p = Math.hypot(x, y), lon = Math.atan2(y, x);
  let lat = Math.atan2(z, p*(1-e2)), h = 0;
  for(let i=0;i<10;i++){
    const N = a/Math.sqrt(1-e2*Math.sin(lat)*Math.sin(lat));
    h = p/Math.cos(lat)-N;
    lat = Math.atan2(z, p*(1-e2*N/(N+h)));
  }
  return {lat:lat*180/Math.PI, lon:lon*180/Math.PI, h};
}
function egDatumToWgs84(lat, lon, h, datum, dx, dy, dz){
  if(datum==='wgs84') return {lat, lon, h};
  if(datum==='cgcs2000'){
    // CGCS2000 vs WGS84: beda elipsoid sepersekian milimeter, untuk kerja lapangan dianggap sama.
    return {lat, lon, h};
  }
  // beijing1954: Krassovsky -> ECEF -> geser -> WGS84
  const ecef = egGeodeticToEcef(lat, lon, h, 6378245, 1/298.3);
  return egEcefToGeodetic(ecef.x+dx, ecef.y+dy, ecef.z+dz, 6378137, 1/298.257223563);
}

function egHitung(){
  egEl('eg-msg').textContent=''; egEl('eg-msg').style.color='#b00020';
  const file=egEl('eg-file').files[0]; if(!file) return;
  const cm=parseFloat(egEl('eg-cm').value);
  const adaDXF=/\.dxf$/i.test(file.name);
  const reader=new FileReader();
  reader.onload=()=>{
    try{
      let tukar=false, datumNote='';
      if(adaDXF) egHasil=egParseDXF(reader.result);
      else { const rr=egParseCSV(reader.result); tukar=rr.tertukar;
             const datum=egEl('eg-datum').value;
             const dx=parseFloat(egEl('eg-dx').value)||0, dy=parseFloat(egEl('eg-dy').value)||0, dz=parseFloat(egEl('eg-dz').value)||0;
             egHasil=rr.map(r=>{
               const w=egDatumToWgs84(r.lat, r.lon, r.z, datum, dx, dy, dz);
               return {...r, lat0:r.lat, lon0:r.lon, lat:w.lat, lon:w.lon, z:w.h, datum};
             }).map(r=>({...r,...egTmForward(r.lat,r.lon,cm,0.9999,200000,1500000)}));
             if(datum==='beijing1954') datumNote='Datum input Beijing 1954 dikonversi ke WGS84 (dX '+dx+', dY '+dy+', dZ '+dz+' m, EPSG:15918, perkiraan). Cek dengan titik kontrol sebelum dipakai untuk batas.';
             else if(datum==='cgcs2000') datumNote='Datum input CGCS2000 dianggap sama dengan WGS84.';
           }
      egBaseName=file.name.replace(/\.[^.]+$/,'') + (adaDXF?'_label':'');
      egTampil(egHasil,adaDXF);
      if(datumNote){ egEl('eg-msg').style.color='#555'; egEl('eg-msg').textContent=datumNote; }
      else if(tukar){ egEl('eg-msg').style.color='#555'; egEl('eg-msg').textContent='Catatan: kolom Latitude dan Longitude di CSV ini tertukar (isinya terbalik dari judul kolomnya). Sudah diperbaiki otomatis.'; }
    }catch(e){
      egHasil=[]; egEl('eg-tbl').innerHTML=''; egEl('eg-msg').textContent=e.message;
      egEl('eg-btnDxf').disabled=true; egEl('eg-btnCsv').disabled=true;
    }
  };
  reader.readAsText(file);
}
egEl('eg-file').addEventListener('change',egHitung);
egEl('eg-cm').addEventListener('change',egHitung);
egEl('eg-datum').addEventListener('change',()=>{
  egEl('eg-datum-params').style.display = egEl('eg-datum').value==='beijing1954' ? '' : 'none';
  egHitung();
});
['eg-dx','eg-dy','eg-dz'].forEach(id=>egEl(id).addEventListener('change',egHitung));
egEl('eg-btnDxf').addEventListener('click',()=>{
  const th=parseFloat(egEl('eg-th').value)||1, off=parseFloat(egEl('eg-off').value);
  egDownload(egBaseName+'.dxf', egBuildDXF(egHasil,th,isNaN(off)?0.5:off), 'application/dxf');
});
egEl('eg-btnCsv').addEventListener('click',()=>{
  const hasDatum = egHasil.some(pp=>pp.datum && pp.datum!=='wgs84');
  let tt= hasDatum ? 'Point,X,Y,Z,Lat_asal,Lon_asal,Lat_WGS84,Lon_WGS84,Datum\r\n' : 'Point,X,Y,Z,Lat,Lon\r\n';
  for(const pp of egHasil) tt+= hasDatum
    ? `${pp.name},${pp.x.toFixed(3)},${pp.y.toFixed(3)},${pp.z.toFixed(3)},${pp.lat0??pp.lat},${pp.lon0??pp.lon},${pp.lat.toFixed(7)},${pp.lon.toFixed(7)},${pp.datum||''}\r\n`
    : `${pp.name},${pp.x.toFixed(3)},${pp.y.toFixed(3)},${pp.z.toFixed(3)},${pp.lat??''},${pp.lon??''}\r\n`;
  egDownload(egBaseName+'_XY.csv', tt, 'text/csv');
});


/* ---------- Pemilih alat: beranda grid -> masuk ke alat -> kembali ---------- */
function showHome(){
  document.getElementById('home-shell').style.display = '';
  document.getElementById('site-hero').style.display = '';
  document.getElementById('picker').style.display = '';
  document.getElementById('site-footer').style.display = '';
  document.getElementById('tool-nav').classList.remove('show');
  document.getElementById('tool-surat').style.display = 'none';
  document.getElementById('tool-eg').style.display = 'none';
  document.getElementById('pick-surat').classList.remove('active');
  document.getElementById('pick-eg').classList.remove('active');
  window.scrollTo({top:0, behavior:'smooth'});
}
function setTool(name){
  const surat = name === 'surat';
  // Halaman alat: hanya alat yang dipilih + tombol kembali. Hero, grid, dan footer disembunyikan.
  document.getElementById('home-shell').style.display = 'none';
  document.getElementById('site-hero').style.display = 'none';
  document.getElementById('picker').style.display = 'none';
  document.getElementById('site-footer').style.display = 'none';
  document.getElementById('tool-nav').classList.add('show');
  document.getElementById('tool-cur').textContent = surat ? 'Surat Ukur PDF \u2192 DXF' : 'Titik EGStar \u2192 DXF';
  document.getElementById('tool-surat').style.display = surat ? '' : 'none';
  document.getElementById('tool-eg').style.display = surat ? 'none' : '';
  document.getElementById('pick-surat').classList.toggle('active', surat);
  document.getElementById('pick-eg').classList.toggle('active', !surat);
  window.scrollTo({top:0, behavior:'smooth'});
}
document.getElementById('pick-surat').addEventListener('click', ()=>setTool('surat'));
document.getElementById('pick-eg').addEventListener('click', ()=>setTool('eg'));
document.getElementById('pick-surat').addEventListener('keydown', e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); setTool('surat'); }});
document.getElementById('pick-eg').addEventListener('keydown', e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); setTool('eg'); }});
document.getElementById('nav-home').addEventListener('click', showHome);


/* ---------- Adaptasi referensi Land Digitizer: langkah + status + kalibrasi + keterangan ---------- */
/* Semua di luar IIFE Surat Ukur, jadi pakai document.getElementById langsung, bukan $. */
const suEl=id=>document.getElementById(id);
function suUpdateMpp(){
  const sc=parseFloat(suEl('scale')?.value)||2500;
  const mpp=25.4/150*sc/1000;
  suEl('su-mpp').textContent=mpp.toFixed(4)+' m/px';
}
suEl('scale')?.addEventListener('change',suUpdateMpp);
suEl('pick-surat')?.addEventListener('click',()=>setTimeout(()=>{ suUpdateMpp(); }, 300));
document.querySelectorAll('input[name="su-loc"]').forEach(r=>r.addEventListener('change',()=>{
  suEl('su-loc-acuan').style.display = document.querySelector('input[name="su-loc"]:checked')?.value==='acuan' ? '' : 'none';
}));
suEl('su-apply-cal')?.addEventListener('click',()=>{
  const luas=parseFloat(suEl('su-luas-resmi')?.value)||0;
  const zona=suEl('su-crs')?.value==='49.1' ? 'TM-3 49.1 (EPSG:23835)' : 'TM-3 48.1';
  const acuan=document.querySelector('input[name="su-loc"]:checked')?.value==='acuan';
  const fit=suEl('fit'); if(fit && luas>0) fit.checked=true;
  const lines=(suEl('csv')?.value||'').split(/\r?\n/).filter(l=>l.trim());
  let id='K1';
  if(lines.length>=2){ const h=lines[0].split(',').map(s=>s.trim().toLowerCase()); const i=h.indexOf('nib'); const r=lines[1].split(','); if(i>=0 && r[i]) id=r[i].trim(); }
  suEl('su-cal-tbl').innerHTML='<tr><th>ID</th><th>Luas (m&sup2;)</th></tr><tr><td>'+id+'</td><td>'+(luas>0?luas:'&mdash;')+'</td></tr>';
  const sc=suEl('su-st-cal'); if(sc) sc.textContent=zona+(acuan?' (titik acuan)':' (sementara)');
  const lg=suEl('log'); if(lg) lg.textContent+='\nKalibrasi diterapkan: '+zona+(luas>0?', luas resmi '+luas+' m2, "Sesuaikan ke luas Excel" diaktifkan untuk Proses berikutnya.':'.');
});
document.querySelectorAll('.app-sidebar .side-logo').forEach(logo=>{
  logo.style.cursor='pointer';
  logo.addEventListener('click',()=>logo.closest('.app-sidebar')?.classList.toggle('expanded'));
});
suEl('home-surat')?.addEventListener('click',()=>{ setTool('surat'); });
suEl('home-eg')?.addEventListener('click',()=>setTool('eg'));
suEl('home-beranda')?.addEventListener('click',()=>{ showHome(); window.scrollTo({top:0, behavior:'smooth'}); });

