/**
 * THE TOP OF PLACEMENTS — one thing at a time (chart ruler, profection year, Midheaven, North Node…), each with
 * its own picture. It moves on by itself every STAY seconds; a tap moves it on at once and then holds longer.
 * ChartScenes.tsx decides what the slides say.
 */

/** A planet's name, or one of the points drawn here. */
export type Art = "node" | "mc" | "fortune" | "vertex" | "chiron" | "lilith" | (string & {});
export interface Slide {
  /** Small gold line. */
  eye: string;
  /** The big line, and the sign under it. plain: no "in" between them. */
  name: string; sign: string; color: string; plain?: boolean;
  /** Small grey line. */
  sub: string;
  art: Art;
}
interface Surface { w: number; h: number; d: Uint8ClampedArray }
type Globe = { c: HTMLCanvasElement; draw: (t: number) => void };
type Ctx = CanvasRenderingContext2D;
type Paint = (t: number) => void;

/** The picture hangs down behind the words: X is its middle, FOOT the lowest point of every one of them, just above the list. It melts away upwards, from FULL to GONE, and is dimmed around WORDS, the middle of the words, so they are easy to read. */
const W = 560, H = 392, X = 280, FOOT = 314, FULL = 250, GONE = 30, WORDS = 206;
/** Seconds each one stays, and how long it holds after a tap. */
const STAY = 8, AFTER_TAP = 20;
/** The fade: all the way out, then the next one in. A tap goes out quicker, so it answers. Milliseconds; the fade in is in the CSS. */
const OUT = 800, OUT_TAP = 420;
const GLOW:Record<string,string>={Sun:"255,190,90",Moon:"190,205,240",Mercury:"190,185,190",Venus:"240,205,160",Mars:"235,120,80",Jupiter:"241,214,148",Saturn:"236,208,160"};
/** The top of Placements: one thing at a time, changing by itself, or at once with a tap. */
export function makeCycle(cv:HTMLCanvasElement,btn:HTMLElement,dotBox:HTMLElement,slides:Slide[],surface:(n:string)=>Promise<Surface|null>,makeGlobe:(n:string,s:Surface,px:number,part?:{from:number;to:number;high:number})=>Globe,quiet=false){
  const q=Math.min(2.5,(devicePixelRatio||1)*1.2),x=cv.getContext("2d")!;cv.width=W*q;cv.height=H*q;cv.style.width=W+"px";cv.style.height=H+"px";
  const layer=(f:(y:Ctx)=>void)=>{const c=document.createElement("canvas");c.width=W*q;c.height=H*q;const y=c.getContext("2d")!;y.scale(q,q);f(y);return c};
  const halo=(y:Ctx,cx:number,cy:number,a:number,b:number,c:string,o:number)=>{const h=y.createRadialGradient(cx,cy,a,cx,cy,b);h.addColorStop(0,`rgba(${c},${o})`);h.addColorStop(.45,`rgba(${c},${o*.3})`);h.addColorStop(1,`rgba(${c},0)`);y.fillStyle=h;y.fillRect(0,0,W,H)};
  const disc=(y:Ctx,cx:number,cy:number,r:number,f:string|CanvasGradient="#080d22")=>{y.fillStyle=f;y.beginPath();y.arc(cx,cy,r,0,7);y.fill()};
  // a small, soft star of light
  const spark=(cx:number,cy:number,r:number,c:string)=>{const h=x.createRadialGradient(cx,cy,0,cx,cy,r);h.addColorStop(0,"rgba(255,255,255,1)");h.addColorStop(.1,"rgba(255,250,235,.9)");h.addColorStop(.24,`rgba(${c},.42)`);h.addColorStop(1,`rgba(${c},0)`);x.fillStyle=h;x.beginPath();x.arc(cx,cy,r,0,7);x.fill()};
  const ball=async(tex:string,R:number,cy:number,fix?:(l:number)=>number[],high=.1)=>{let s=await surface(tex);if(!s)return null;if(fix){const d=new Uint8ClampedArray(s.d);for(let i=0;i<d.length;i+=4){const c=fix((d[i]*.4+d[i+1]*.4+d[i+2]*.2)/255);d[i]=c[0];d[i+1]=c[1];d[i+2]=c[2]}s={...s,d}}const m=R>120?Math.min(q,1.5):Math.min(q,2),g=makeGlobe(tex,s,Math.round(R*2*m),{from:Math.max(0,GONE-(cy-R))*m,to:2*R*m,high}); // only the part that shows is worked out
    return(t:number,a=1)=>{if(tex!=="Sun")disc(x,X,cy,R-1);g.draw(t*.5);const o=x.globalAlpha;x.globalAlpha=o*a;x.drawImage(g.c,X-R,cy-R,R*2,R*2);x.globalAlpha=o}};
  const orbit=(y:Ctx,cx:number,cy:number,r:number,flat:number,tilt:number,front:boolean,style:string,w:number)=>{y.save();y.translate(cx,cy);y.rotate(tilt);y.strokeStyle=style;y.lineWidth=w;y.beginPath();y.ellipse(0,0,r,r*flat,0,front?0:Math.PI,front?Math.PI:Math.PI*2);y.stroke();y.restore()};
  async function paint(art:Art):Promise<Paint|null>{
    if(art==="node"){ // the Moon's path crossing the Sun's path; the light is where they meet
      const R=104,Y=FOOT-R,g=await ball("Moon",R,Y);if(!g)return null;const r=182,f=.34,ta=-.46,tb=.2;
      const back=layer(y=>{halo(y,X,Y,R*.9,R*1.3,GLOW.Moon,.16);orbit(y,X,Y,r,f,ta,false,"rgba(241,214,148,.38)",1.5);orbit(y,X,Y,r,f,tb,false,"rgba(200,214,245,.38)",1.5)}),front=layer(y=>{orbit(y,X,Y,r,f,ta,true,"rgba(241,214,148,.95)",2);orbit(y,X,Y,r,f,tb,true,"rgba(205,218,248,.9)",2)});
      // the front crossing, found once
      let best=[0,0,1e9];for(let a=0;a<Math.PI;a+=.01)for(let b=0;b<Math.PI;b+=.01){const p=(k:number,m:number)=>{const u=Math.cos(k)*r,v=Math.sin(k)*r*f;return[X+u*Math.cos(m)-v*Math.sin(m),Y+u*Math.sin(m)+v*Math.cos(m)]},A=p(a,ta),B=p(b,tb),d=Math.hypot(A[0]-B[0],A[1]-B[1]);if(d<best[2])best=[A[0],A[1],d]}
      return t=>{x.drawImage(back,0,0,W,H);g(t);x.drawImage(front,0,0,W,H);spark(best[0],best[1],38+2*Math.sin(t*.9),"241,214,148")};
    }
    if(art==="mc"){ // a dark world with one light on its edge
      const R=190,cy=FOOT-R,g=await ball("Neptune",R,cy,undefined,-.6);if(!g)return null;
      const lay=layer(y=>halo(y,X,FOOT-12,4,122,"255,205,130",.36)),rim=layer(y=>{for(const[w,o]of[[12,.09],[6,.2],[2.6,.55],[1.2,1]]){const l=y.createRadialGradient(X,FOOT,0,X,FOOT,186);l.addColorStop(0,`rgba(255,226,170,${o})`);l.addColorStop(.5,`rgba(250,180,110,${o*.5})`);l.addColorStop(1,"rgba(250,180,110,0)");y.strokeStyle=l;y.lineWidth=w;y.beginPath();y.arc(X,cy,R-.5,0,Math.PI);y.stroke()}}),shade=layer(y=>{const l=y.createRadialGradient(X,FOOT,0,X,FOOT,180);l.addColorStop(0,"rgba(5,8,24,0)");l.addColorStop(1,"rgba(5,8,24,.66)");disc(y,X,cy,R,l)});
      return t=>{x.drawImage(lay,0,0,W,H);g(t);x.drawImage(shade,0,0,W,H);x.drawImage(rim,0,0,W,H);spark(X,FOOT,46+3*Math.sin(t*.8),"255,205,130")};
    }
    if(art==="fortune"){ // Sun and Moon as one: an eclipse
      const R=120,Y=FOOT-16-R,S=456,k=1.2,n=Math.round(S*k),c=document.createElement("canvas");c.width=c.height=n;const y=c.getContext("2d")!,im=y.createImageData(n,n);
      for(let j=0;j<n;j++)for(let i=0;i<n;i++){const u=(i+.5)/k-S/2,v=(j+.5)/k-S/2,r=Math.hypot(u,v),d=r-R;if(d<-3||r>S/2-4)continue;const a=Math.atan2(v,u),ray=.55+.2*Math.sin(a*5+.6)+.14*Math.sin(a*11+2)+.1*Math.sin(a*23+1)+.06*Math.sin(a*47),len=11+48*ray*ray,l=Math.exp(-((d-.6)**2)/2.2),al=(l+(d>0?.62*Math.exp(-d/len):0))*Math.min(1,(S/2-4-r)/40),h=Math.min(1,l+Math.exp(-Math.max(0,d)/7)*.55),o=(j*n+i)*4;im.data[o]=255;im.data[o+1]=196+56*h;im.data[o+2]=112+130*h;im.data[o+3]=255*Math.min(1,al)}
      y.putImageData(im,0,0);
      return t=>{x.save();x.translate(X,Y);x.rotate(t*.012);x.drawImage(c,-S/2,-S/2,S,S);x.restore();disc(x,X,Y,R,"#050816");spark(X-R*.66,Y+R*.75,32+2*Math.sin(t*.9),"255,214,140")};
    }
    if(art==="vertex"){ // two great circles on a sphere of glass, meeting
      const R=171,Y=FOOT-R,A="167,139,250",B="125,211,252",back=layer(y=>{halo(y,X,Y,R*.92,R*1.24,A,.2);const l=y.createRadialGradient(X-50,Y+10,14,X,Y,R);l.addColorStop(0,"rgba(120,110,220,.2)");l.addColorStop(.7,"rgba(60,60,150,.14)");l.addColorStop(1,"rgba(167,139,250,.34)");disc(y,X,Y,R,"rgba(7,10,28,.8)");disc(y,X,Y,R,l);orbit(y,X,Y,R,.66,-.75,false,`rgba(${A},.28)`,1);orbit(y,X,Y,R,.66,.5,false,`rgba(${B},.28)`,1)}),front=layer(y=>{for(const[w,o]of[[9,.13],[2.2,.95]]){orbit(y,X,Y,R,.66,-.75,true,`rgba(${A},${o})`,w);orbit(y,X,Y,R,.66,.5,true,`rgba(${B},${o})`,w)}y.strokeStyle="rgba(196,190,255,.5)";y.lineWidth=1;y.beginPath();y.arc(X,Y,R-.5,0,7);y.stroke()});
      const meet=(()=>{let b=[0,0,1e9];const p=(k:number,m:number)=>{const u=Math.cos(k)*R,v=Math.sin(k)*R*.66;return[X+u*Math.cos(m)-v*Math.sin(m),Y+u*Math.sin(m)+v*Math.cos(m)]};for(let i=0;i<Math.PI;i+=.01)for(let j=0;j<Math.PI;j+=.01){const P=p(i,-.75),Q=p(j,.5),d=Math.hypot(P[0]-Q[0],P[1]-Q[1]);if(d<b[2])b=[P[0],P[1],d]}return b})();
      return t=>{x.drawImage(back,0,0,W,H);x.drawImage(front,0,0,W,H);spark(meet[0],meet[1],46+3*Math.sin(t*.8),"186,180,255")};
    }
    if(art==="chiron"){ // small, icy, with two thin rings
      const R=98,Y=FOOT-R-6,g=await ball("Mercury",R,Y,l=>[70+165*l,92+160*l,112+150*l]);if(!g)return null;const ring=(front:boolean)=>layer(y=>{if(!front)halo(y,X,Y,R*.9,R*1.35,"165,205,225",.18);orbit(y,X,Y,173,.26,-.36,front,`rgba(190,224,238,${front?.85:.32})`,3.4);orbit(y,X,Y,187,.26,-.36,front,`rgba(190,224,238,${front?.5:.2})`,1.4)}),a=ring(false),b=ring(true);
      return t=>{x.drawImage(a,0,0,W,H);g(t);x.drawImage(b,0,0,W,H)};
    }
    if(art==="lilith"){ // the Black Moon
      const R=171,Y=FOOT-R,g=await ball("Moon",R,Y);if(!g)return null;const back=layer(y=>halo(y,X,Y,R*.93,R*1.22,"150,120,215",.3)),rim=layer(y=>{for(const[w,o]of[[16,.09],[7,.2],[2,.95]]){const l=y.createLinearGradient(X-R*.75,Y+R*.75,X+R*.75,Y+R*.1);l.addColorStop(0,`rgba(222,208,255,${o})`);l.addColorStop(.45,`rgba(150,120,215,${o*.5})`);l.addColorStop(1,"rgba(150,120,215,0)");y.strokeStyle=l;y.lineWidth=w;y.beginPath();y.arc(X,Y,R-.5,0,7);y.stroke()}});
      return t=>{x.drawImage(back,0,0,W,H);disc(x,X,Y,R,"#050716");g(t,.26);x.drawImage(rim,0,0,W,H)};
    }
    const sat=art==="Saturn",sun=art==="Sun",R=sat?100:171,cy=FOOT-R-(sat?14:0),g=await ball(art,R,cy);if(!g)return null;
    const rings=(front:boolean)=>layer(y=>{if(!front)halo(y,X,cy,R*.9,R*1.24,GLOW[art]??GLOW.Moon,sun?.5:.17);if(!sat)return;y.translate(X,cy);y.rotate(-.32);y.scale(1,.3);for(let r=1.28;r<2.12;r+=.008){const o=r>1.84&&r<1.9?.05:(r<1.5?.18+.9*(r-1.28):.6-.18*Math.max(0,r-1.9)/.22)*(.82+.18*Math.sin(r*95)+.08*Math.sin(r*41));y.strokeStyle=`rgba(222,196,154,${Math.max(0,o)})`;y.lineWidth=R*.0095;y.beginPath();y.arc(0,0,r*R,front?0:Math.PI,front?Math.PI:Math.PI*2);y.stroke()}}),a=rings(false),b=sat?rings(true):null;
    return t=>{x.drawImage(a,0,0,W,H);g(t);if(b)x.drawImage(b,0,0,W,H)};
  }
  const ready=new Map<Art,Promise<Paint|null>>(),done=new Map<Art,Paint|null>();
  // The picture melts away behind the words
  const melt=layer(y=>{const l=y.createLinearGradient(0,GONE,0,FULL);for(let i=0;i<=10;i++){const k=i/10;l.addColorStop(k,`rgba(0,0,0,${1-k*k*(3-2*k)})`)}y.fillStyle=l;y.fillRect(0,0,W,FULL);
    y.save();y.translate(X,WORDS);y.scale(1,.42);const d=y.createRadialGradient(0,0,0,0,0,205);d.addColorStop(0,"rgba(0,0,0,.8)");d.addColorStop(.5,"rgba(0,0,0,.7)");d.addColorStop(.78,"rgba(0,0,0,.32)");d.addColorStop(1,"rgba(0,0,0,0)");y.fillStyle=d;y.fillRect(-X,-300,W,600);y.restore();
    const e=y.createLinearGradient(0,FOOT+1,0,FOOT+19);e.addColorStop(0,"rgba(0,0,0,0)");e.addColorStop(.5,"rgba(0,0,0,.6)");e.addColorStop(1,"#000");y.fillStyle=e;y.fillRect(0,FOOT,W,H-FOOT)}); // nor does any glow reach the list
  const load=(a:Art)=>{let p=ready.get(a);if(!p){p=paint(a).then(f=>{done.set(a,f);return f});ready.set(a,p)}return p};
  const N=slides.length;let at=0,shown=0,since=0,wait=STAY,now=0,swap=0,gone=false;
  btn.innerHTML=`<span class="say"></span>`;dotBox.innerHTML=slides.map(()=>"<i></i>").join("");
  const say=btn.querySelector<HTMLElement>(".say")!,dots=[...dotBox.querySelectorAll("i")];
  const mark=()=>dots.forEach((d,i)=>d.classList.toggle("on",i===at));
  const fade=(off:boolean,ms=0)=>{for(const el of[say,cv]){el.style.transitionDuration=off?`${ms}ms`:"";el.classList.toggle("off",off)}};
  const write=()=>{const s=slides[at];say.innerHTML=`<span class="eye">${s.eye}</span><span class="t"><span class="nm">${s.name}${s.plain?"":" in"}</span><b style="color:${s.color}">${s.sign}</b></span><span class="u">${s.sub}</span>`;
    const n=say.querySelector<HTMLElement>(".t")!,w=n.offsetWidth;if(w>392)n.style.fontSize=`${Math.floor(36*392/w)}px`;mark()};
  /** Fades out, waits for the next picture if it isn't ready, then fades in. More taps on the way out only move the target. */
  const go=(to:number,stay:number,out:number)=>{at=(to+N)%N;since=now;wait=stay;mark();if(swap)return;fade(true,out);
    swap=window.setTimeout(async()=>{let want=-1;while(want!==at&&!gone){want=at;await load(slides[want].art)}if(gone)return;
      shown=at;since=now;write();api.draw(now,true);fade(false);swap=0;void load(slides[(at+1)%N].art)},out)};
  const api={
    /** t is seconds on screen: it stops while the page is hidden, so nobody misses one. */
    draw(t:number,still=false){now=t;if(!still&&!quiet&&N>1&&!swap&&t-since>wait&&done.has(slides[(at+1)%N].art))go(at+1,STAY,OUT);
      x.setTransform(q,0,0,q,0,0);x.clearRect(0,0,W,H);done.get(slides[shown].art)?.(t);x.globalCompositeOperation="destination-out";x.drawImage(melt,0,0,W,H);x.globalCompositeOperation="source-over"},
    next(){go(at+1,AFTER_TAP,OUT_TAP)},
    stop(){gone=true;clearTimeout(swap)},
    ready:load(slides[0].art).then(()=>{since=now;void load(slides[1%N].art)}),
  };
  write();return api;
}
