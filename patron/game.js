// L'Œil du Patron — logique du jeu, plan 2D et interface.
// La maquette 3D (office3d.js) est chargée à part : si elle ne peut pas démarrer, le jeu reste jouable en plan 2D.
// Deux éditions partagent ce code : « top » (vue du dessus : maquette 3D + plan 2D) et « fps » (V2, vue du patron).
const EDITION = window.PATRON_EDITION === 'fps' ? 'fps' : 'top';
let createOffice3D = null;
try { ({ createOffice3D } = await import('./office3d.js')); } catch (e) { console.warn('Vue 3D indisponible :', e); }
(()=>{
'use strict';
// ================= Utilitaires =================
const W=1280,H=800,AY=215,TAU=Math.PI*2,DEG=Math.PI/180;
const DAY_LEN=140,DAYS=5,HOUR=DAY_LEN/9,QUOTAS=[2400,3500,5200,7000,9000];
const MODES={
  normal:{n:'Normal',ic:'🙂',q:.55,decay:.75,react:1.3,task:1.4,pay:.5,pen:.6,smart:.9,desc:'Pour découvrir le jeu tranquillement.'},
  hard:{n:'Difficile',ic:'😤',q:1,decay:1,react:1,task:1,pay:1,pen:1,smart:1.2,desc:'Le mode prévu. Ça va piquer.'},
  night:{n:'Cauchemar',ic:'💀',q:1.2,decay:1.2,react:.75,task:.8,pay:1.4,pen:1.25,smart:1.6,desc:'Si tu trouves encore ça facile.'},
};
const $=s=>document.querySelector(s);
const cv=$('#c'),ctx=cv.getContext('2d'),wrap=$('#wrap');
const bg=document.createElement('canvas'),bx=bg.getContext('2d');
const rand=(a,b)=>a+Math.random()*(b-a);
const pick=a=>a[(Math.random()*a.length)|0];
const shuffle=a=>{const b=[...a];for(let i=b.length-1;i>0;i--){const j=(Math.random()*(i+1))|0;[b[i],b[j]]=[b[j],b[i]];}return b;};
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const nrm=a=>{a=(a+Math.PI)%TAU;if(a<0)a+=TAU;return a-Math.PI;};
const lerpA=(a,b,t)=>a+nrm(b-a)*Math.min(1,t);
const fmt=n=>(n<0?'−':'')+String(Math.floor(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g,'’')+' CHF';
const EMOJI='"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
function rr(c,x,y,w,h,r){r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();}
function circ(c,x,y,r,col){c.fillStyle=col;c.beginPath();c.arc(x,y,r,0,TAU);c.fill();}
function weightedBy(arr,f){let s=0;for(const x of arr)s+=f(x);let r=Math.random()*s;for(const x of arr){if((r-=f(x))<=0)return x;}return arr[0];}

// ================= Carte =================
const WALLS=[
  {x:0,y:0,w:W,h:24},{x:0,y:H-24,w:W,h:24},{x:0,y:0,w:24,h:H},{x:W-24,y:0,w:24,h:H},
  {x:632,y:24,w:16,h:226},                                            // mur entre open space A et B
  {x:24,y:456,w:276,h:16},{x:370,y:456,w:230,h:16},{x:680,y:456,w:320,h:16},{x:1070,y:456,w:186,h:16}, // mur du couloir (3 portes)
  {x:440,y:472,w:16,h:304},{x:824,y:472,w:16,h:304},                  // murs des pièces du bas
];
const FURN=[
  {x:34,y:482,w:56,h:34,t:'coffee'},{x:100,y:484,w:28,h:28,t:'water'},
  {x:60,y:732,w:200,h:40,t:'sofa'},{x:70,y:640,w:80,h:32,t:'table'},{x:290,y:640,w:110,h:50,t:'babyfoot'},
  {x:400,y:738,w:32,h:32,t:'plant'},
  {x:520,y:585,w:240,h:100,t:'meeting'},{x:466,y:738,w:32,h:32,t:'plant'},{x:782,y:738,w:32,h:32,t:'plant'},
  {x:960,y:600,w:180,h:62,t:'bossdesk'},{x:866,y:496,w:76,h:34,t:'assistdesk'},
  {x:1214,y:484,w:32,h:32,t:'plant'},{x:1214,y:738,w:32,h:32,t:'plant'},
  {x:1196,y:410,w:52,h:40,t:'printer'},
];
const SPOTS=[
  {x:62,y:534},{x:114,y:530},{x:110,y:622},{x:190,y:560},{x:250,y:540},
  {x:100,y:752,v:[{x:230,y:600}]},{x:160,y:752,v:[{x:230,y:600}]},{x:220,y:752,v:[{x:230,y:600}]},
  {x:274,y:665},{x:416,y:665},
];
const ZONES={
  desk:{x:1050,y:705,r:42,n:'ton bureau'},
  meet:{x:640,y:532,r:56,n:'la salle de réunion'},
  printer:{x:1166,y:430,r:34,n:'l’imprimante'},
  coffee:{x:64,y:544,r:42,n:'la machine à café'},
};
function mkCube(x0,row,zone){
  const w=124,cx=x0+62,c={x0,row,zone,cx,w,emp:null,wallA:0};
  if(row===1){
    c.desk={x:x0+20,y:30,w:84,h:36};c.seat={x:cx,y:90};c.face=-Math.PI/2;c.mon={x:cx-20,y:34,w:40,h:17};c.kb={x:cx-14,y:54,w:28,h:7};
    c.segs=[[x0,24,x0,150],[x0+w,24,x0+w,150],[x0,150,x0+38,150],[x0+86,150,x0+w,150]];
    c.area={x:x0,y:24,w,h:126};c.stripY=137;
  }else{
    c.desk={x:x0+20,y:364,w:84,h:36};c.seat={x:cx,y:344};c.face=Math.PI/2;c.mon={x:cx-20,y:380,w:40,h:17};c.kb={x:cx-14,y:367,w:28,h:7};
    c.segs=[[x0,280,x0,404],[x0+w,280,x0+w,404],[x0,404,x0+w,404],[x0,280,x0+38,280],[x0+86,280,x0+w,280]];
    c.area={x:x0,y:280,w,h:124};c.stripY=293;
  }
  c.front={x:cx,y:AY};c.hall={x:zone==='L'?596:684,y:AY};
  return c;
}
const CB={};
[40,172,304,436].forEach((x,i)=>{CB['L1'+i]=mkCube(x,1,'L');CB['L2'+i]=mkCube(x,2,'L');});
[720,852,984,1116].forEach((x,i)=>{CB['R1'+i]=mkCube(x,1,'R');CB['R2'+i]=mkCube(x,2,'R');});
const CUBES=Object.values(CB);
const HIRE_ORDER=['L10','L20','L11','L21','R10','R20','L12','L22','R11','R21','L13','L23','R12','R22','R13','R23'].map(k=>CB[k]);
const START_EMPS=6;

const STATIC_SEGS=[];
for(const r of WALLS)STATIC_SEGS.push([r.x,r.y,r.x+r.w,r.y],[r.x+r.w,r.y,r.x+r.w,r.y+r.h],[r.x,r.y+r.h,r.x+r.w,r.y+r.h],[r.x,r.y,r.x,r.y+r.h]);
let SEGS=[],SOLIDS=[];
const segRect=s=>({x:Math.min(s[0],s[2])-3.5,y:Math.min(s[1],s[3])-3.5,w:Math.abs(s[2]-s[0])+7,h:Math.abs(s[3]-s[1])+7});
function rebuild(){
  SEGS=STATIC_SEGS.slice();SOLIDS=WALLS.concat(FURN,CUBES.map(c=>c.desk));
  for(const c of CUBES)if(c.emp&&c.emp.prot.paroi)for(const s of c.segs){SEGS.push(s);SOLIDS.push(segRect(s));}
}

// ================= Vision =================
function rayDist(ox,oy,dx,dy,maxD){
  let best=maxD;
  for(let i=0;i<SEGS.length;i++){
    const s=SEGS[i],ex=s[2]-s[0],ey=s[3]-s[1],den=dx*ey-dy*ex;
    if(den>-1e-9&&den<1e-9)continue;
    const fx=s[0]-ox,fy=s[1]-oy,t=(fx*ey-fy*ex)/den,u=(fx*dy-fy*dx)/den;
    if(t>0&&t<best&&u>=0&&u<=1)best=t;
  }
  return best;
}
function canSee(o,p){
  const dx=p.x-o.x,dy=p.y-o.y,d=Math.hypot(dx,dy);
  if(d>o.range)return false;
  if(d<16)return true;
  if(Math.abs(nrm(Math.atan2(dy,dx)-o.a))>o.half)return false;
  return rayDist(o.x,o.y,dx/d,dy/d,d)>=d-1;
}

// ================= État =================
const G={mode:'hard',money:150,hourT:0,hourWork:0,lastProd:1,total:0,wages:0,empSpent:0,rate:0,incAcc:0,rateT:0,t:0,paused:true,started:false,over:false,
  day:1,dayT:0,dayCA:0,conf:100,diff:1,ds:{done:0,miss:0,catches:0,buys:[]},
  lv:{},cams:[],chefs:[],soft:0,scanT:5,scanFlash:0,shoutCD:0,shoutMax:10,mega:0,jammer:0,assist:0,
  rings:[],floats:[],pops:[],emps:[],obs:[],catches:0,ban:{paroi:0,gadget:0},waAlert:{L:0,R:0},waToastT:0,
  tasks:[],taskT:12,busy:[null,null],duo:false,daysDone:0,daysOk:0,events:[],evPlan:[],placing:null,baseVal:10,touchT:null,touchHold:false,feed:[],feedNew:0};
const boss={x:640,y:340,a:-Math.PI/2,r:14,cd:0};
const B=[boss];   // B[0] = hôte (ou solo), B[1] = associé en duo
let ME=0;         // index du patron joué sur ce PC
const meB=()=>B[ME];
const M=()=>MODES[G.mode];
const sm=e=>e.trait.smart*M().smart;
const payRate=()=>Math.round(25*M().pay*(1+.15*(G.day-1)));
const payTotal=()=>payRate()*(G.emps.length+3*G.chefs.length);
const bossObs=(b=boss,i=0)=>({x:b.x,y:b.y,a:b.a,range:230*(1+.25*(G.lv.range||0)),half:(28+10*(G.lv.angle||0))*DEG,kind:'boss',bi:i});
const camObs=c=>({x:c.x,y:c.y,a:c.a,range:250,half:24*DEG,kind:'camera'});
const chefObs=c=>({x:c.x,y:c.y,a:c.a,range:210,half:34*DEG,kind:'chef'});
const quota=(d=G.day)=>Math.round(QUOTAS[d-1]*M().q*(G.duo?1.6:1)/50)*50;
const clock=()=>{const m=Math.floor(Math.min(1,G.dayT/DAY_LEN)*540);return `${9+Math.floor(m/60)}h${String(m%60).padStart(2,'0')}`;};
const evActive=id=>G.events.some(e=>e.id===id);

// ================= Objets des employés =================
const ORDER=['paroi','ecran','leurre','miroir','whatsapp','casque'];
const ITEMS={
  paroi:{ic:'🧱',n:'Paroi',buy:'a monté une paroi autour de son bureau',d:'Bloque la vue des caméras et des chefs, sauf pile en face de l’ouverture.',vs:'contre 📹 et 👔'},
  ecran:{ic:'🛡️',n:"Protection d'écran",buy:"s'est payé une protection d'écran",d:'Le logiciel espion ne voit plus ce qu’il y a sur son écran.',vs:'contre 🖥️'},
  leurre:{ic:'🧍',n:'Leurre en carton',buy:'a posé un leurre en carton sur sa chaise',d:'Sa chaise n’a plus l’air vide pendant ses pauses… sauf si tu t’approches.',vs:'contre les contrôles d’absence'},
  miroir:{ic:'🪞',n:'Rétroviseur',buy:'a collé un rétroviseur sur son écran',d:'Il voit arriver ton regard (ou celui d’un chef) et se remet au travail juste avant : impossible de le prendre en flagrant délit.',vs:'contre toi et 👔'},
  whatsapp:{ic:'📲',n:'Groupe WhatsApp',buy:'a rejoint le groupe WhatsApp « Le boss arrive »',d:'Quand tu entres dans son open space, tous les membres sont prévenus et font semblant de bosser.',vs:'contre toi (📡 le coupe)'},
  casque:{ic:'🎧',n:'Casque anti-bruit',buy:"s'est payé un casque anti-bruit",d:'N’entend plus tes coups de gueule.',vs:'contre 📣'},
};
const PROT=[
  {k:'paroi',p:70,want:e=>(e.caught.camera+e.caught.chef)*sm(e)>=1},
  {k:'ecran',p:90,want:e=>e.caught.soft*sm(e)>=1},
  {k:'leurre',p:80,day:2,want:e=>e.caught.absence*sm(e)>=1},
  {k:'miroir',p:110,want:e=>(e.caught.boss+e.caught.chef)*sm(e)>=3},
  {k:'whatsapp',p:60,day:2,want:e=>e.caught.boss*sm(e)>=2},
  {k:'casque',p:50,want:e=>e.shouts*sm(e)>=2},
];

// ================= Employés =================
const NAMES=['Kevin','Sophie','Nadia','Julien','Léa','Mehdi','Chloé','Bruno','Inès','Yann','Laura','Hugo','Sarah','Marco','Elodie','Samir','Jessica','Dylan'];
const TRAITS=[
  {n:'Flemmard',decay:.15,coffee:.3,react:.8,smart:1},
  {n:'Malin',decay:.11,coffee:.2,react:.7,smart:1.6},
  {n:'Trouillard',decay:.07,coffee:.15,react:1.3,smart:1},
  {n:'Bosseur',decay:.06,coffee:.12,react:1.5,smart:.8},
  {n:'Fêtard',decay:.12,coffee:.45,react:1,smart:1},
];
const SHIRTS=['#e4572e','#3a86ff','#8338ec','#2ec4b6','#ff9f1c','#ef476f','#06d6a0','#118ab2','#f15bb5','#9b5de5','#43aa8b','#f8961e','#577590','#d62828','#7209b7','#4d908e'];
const SKINS=['#f1c27d','#e0ac69','#c68642','#8d5524','#ffdbac','#d4a373'];
const HAIRS=['#2b1d14','#4a3121','#7a4b2a','#151515','#b8860b','#8b2e16','#5a5a5a'];
const namePool=shuffle(NAMES);
const ACT_ICON={game:'🎮',video:'📺',phone:'📱',sleep:'💤'};
const ACT_TXT={game:'en train de jouer',video:'devant YouTube',phone:'sur son téléphone',sleep:'en train de dormir',coffee:'à la pause café'};

function hire(){
  const cube=HIRE_ORDER.find(c=>!c.emp);if(!cube)return null;
  const i=G.emps.length;
  const e={name:namePool.pop()||('Stagiaire '+(i+1)),trait:pick(TRAITS),shirt:SHIRTS[i%SHIRTS.length],skin:pick(SKINS),hair:pick(HAIRS),
    cube,x:cube.seat.x,y:cube.seat.y,a:cube.face,state:'slack',act:pick(['phone','game','video','sleep']),
    fear:0,react:1,rr:false,path:[],pi:0,hurry:false,coffeeT:0,spot:null,savings:0,earned:0,skill:rand(.85,1.2),
    prot:{paroi:false,ecran:false,leurre:false,miroir:false,whatsapp:false,casque:false},
    caught:{boss:0,chef:0,camera:0,soft:0,shout:0,absence:0},shouts:0,
    pend:0,pendT:0,alertT:0,shopT:rand(2,4),watched:false,ph:Math.random()*10,iconT:0,icon:''};
  cube.emp=e;G.emps.push(e);return e;
}
const atDesk=e=>e.state==='work'||e.state==='slack';
const isAway=e=>e.state==='toCoffee'||e.state==='coffee';
function mobileNear(p,R){
  for(const b of B)if(Math.hypot(b.x-p.x,b.y-p.y)<R)return true;
  for(const c of G.chefs)if(Math.hypot(c.x-p.x,c.y-p.y)<R)return true;
  return false;
}
function seenObs(p){for(const o of G.obs)if(canSee(o,p))return o;return null;}
function seenBy(p){const o=seenObs(p);return o?o.kind:null;}
function float(x,y,txt,col,life=1.1){G.floats.push({x,y,txt,col,t:0,life});if(NET.role==='host')NET.fx.push(['f',Math.round(x),Math.round(y),txt,col,life]);}
function flash(e,ic){e.icon=ic;e.iconT=1.4;}
function earn(b){G.money+=b;G.total+=b;G.dayCA+=b;G.incAcc+=b;}

function catchEmp(e,src,how,bi=0){
  const what=e.state==='slack'?ACT_TXT[e.act]:ACT_TXT.coffee;
  e.fear=src==='soft'?.85:src==='chef'?.6:src==='camera'?.7:1;e.rr=false;e.alertT=1.4;
  if(how==='act')e.caught[src]++;else e.caught.absence++;
  G.catches++;G.ds.catches++;
  if(how==='act'&&src!=='soft'&&src!=='shout'){ // les voisins se passent le mot
    let warned=0;
    for(const o of G.emps){if(o===e||o.state!=='slack')continue;if(Math.hypot(o.x-e.x,o.y-e.y)<150){o.state='work';o.fear=Math.max(o.fear,.15);o.rr=false;flash(o,'🤫');warned++;}}
    if(warned)toastOnce('gossip',`🤫 Ses voisins se sont passé le mot : ils font semblant de bosser… mais pas longtemps.`,'staff');
  }
  if(e.prot.whatsapp&&!G.jammer)G.waAlert[e.cube.zone]=Math.max(G.waAlert[e.cube.zone],2.5);
  if(e.state==='slack')e.state='work';
  if(how==='act'){
    float(e.x,e.y-40,{camera:'📹 Pris !',chef:'👔 Pris !',soft:'🖥️ Pris !',shout:'Pris !',boss:'Pris !'}[src],'#ff5f5f');
    if(src==='camera')toastOnce('cam',`📹 Une caméra a surpris <b>${e.name}</b> ${what}`,'bad');
    else if(src==='chef')toastOnce('chef',`👔 Le chef adjoint a surpris <b>${e.name}</b> ${what}`,'bad');
  }else{
    float(e.cube.seat.x,e.cube.seat.y-40,how==='decoy'?'🧍 Démasqué !':'👀 Absent !','#ff5f5f');
    const who=src==='boss'?`{S${bi}}`:src==='camera'?'Une caméra a':src==='chef'?'Le chef adjoint a':'On a';
    toastOnce('abs-'+how,how==='decoy'?`🧍 {S${bi}} démasqué le leurre en carton de <b>${e.name}</b> : retour au bureau !`:`👀 ${who} remarqué la chaise vide de <b>${e.name}</b> : retour au bureau !`,'bad');
  }
}
function sendCoffee(e){
  const free=SPOTS.filter(s=>!s.occ);if(!free.length)return false;
  const s=pick(free);s.occ=e;e.spot=s;
  const hx=e.cube.zone==='L'?596:684;
  e.path=[e.cube.front,e.cube.hall,{x:hx,y:430},{x:335,y:430},{x:335,y:500},...(s.v||[]),{x:s.x,y:s.y}];
  e.pi=0;e.state='toCoffee';e.hurry=false;return true;
}
function startSlack(e){
  if(Math.random()<e.trait.coffee*(evActive('flemme')?2:1)&&sendCoffee(e))return;
  const soft=G.soft>0&&!e.prot.ecran;
  e.act=weightedBy([['game',soft?.2:2],['video',soft?.2:2],['phone',1.6],['sleep',1]],x=>x[1])[0];
  e.state='slack';
}
function goBack(e,hurry){
  if(e.spot){e.spot.occ=null;e.spot=null;}
  const k=Math.min(e.pi,e.path.length);
  e.path=e.path.slice(0,k).reverse().concat([e.cube.seat]);e.pi=0;e.state='back';e.hurry=hurry;
}
function walk(e,dt){
  let rem=(e.hurry?185:85)*dt;
  while(rem>0&&e.pi<e.path.length){
    const t=e.path[e.pi],dx=t.x-e.x,dy=t.y-e.y,d=Math.hypot(dx,dy);
    if(d<=rem){e.x=t.x;e.y=t.y;rem-=d;e.pi++;}
    else{e.x+=dx/d*rem;e.y+=dy/d*rem;e.a=Math.atan2(dy,dx);rem=0;}
  }
  if(e.pi>=e.path.length){
    if(e.state==='toCoffee'){e.state='coffee';e.coffeeT=rand(7,13);e.a=rand(-Math.PI,Math.PI);}
    else{e.state='work';e.a=e.cube.face;e.x=e.cube.seat.x;e.y=e.cube.seat.y;e.rr=false;}
  }
}
function produce(e,dt){
  const v=G.baseVal*e.skill*dt,mine=v*.3,b=(v-mine)*(evActive('ceo')?2:1);
  earn(b);e.savings+=mine;e.earned+=mine;G.wages+=mine;
  e.pend+=b;e.pendT+=dt;
  if(e.pendT>1.4){float(e.x+rand(-6,6),e.y-30,'+'+Math.round(e.pend),evActive('ceo')?'#ff7ad9':'#e0a400',1);e.pend=0;e.pendT=0;}
}
function empShop(e,dt){
  e.shopT-=dt;if(e.shopT>0)return;e.shopT=rand(2,4);
  for(const it of PROT){
    if(e.prot[it.k]||(it.day&&G.day<it.day)||!it.want(e)||(it.k==='paroi'?G.ban.paroi:G.ban.gadget)>0)continue;
    if(e.savings>=it.p){
      e.savings-=it.p;e.prot[it.k]=true;G.empSpent+=it.p;
      if(it.k==='paroi'){e.cube.wallA=0;rebuild();}
      const I=ITEMS[it.k];
      flash(e,I.ic);G.pops.push({e,k:it.k,t:0});if(NET.role==='host')NET.fx.push(['p',G.emps.indexOf(e),it.k]);
      G.feed.unshift({k:it.k,name:e.name,when:`Jour ${G.day} · ${clock()}`,p:it.p});G.feed.length=Math.min(G.feed.length,10);G.feedNew=1;
      G.ds.buys.push({k:it.k,name:e.name});
      toast(`🛒 <b>${e.name}</b> ${I.buy} ${I.ic} <span class="mut">(${fmt(it.p)} · ${I.vs})</span>`,'staff');
    }
    return; // il économise pour sa priorité
  }
}
function decayMul(){const nb=G.busy.slice(0,B.length).filter(Boolean).length;return (B.length>1?1+.3*nb:(nb?1.6:1))*(evActive('match')?2:1)*(evActive('flemme')?1.6:1);}
function aboutToBeSeen(e){ // le rétroviseur montre qui arrive : il se remet au travail juste avant d'être vu
  for(const o of G.obs){if(o.kind==='camera')continue;if(canSee({x:o.x,y:o.y,a:o.a,range:o.range+35,half:o.half+.5},e))return true;}
  return false;
}
const bossZone=b=>b.y<456?(b.x<640?'L':'R'):null;
function updWA(dt){
  G.waToastT=Math.max(0,G.waToastT-dt);
  for(const z of ['L','R'])G.waAlert[z]=Math.max(0,G.waAlert[z]-dt);
  for(const b of B){
  const bz=bossZone(b);
  if(bz&&bz!==b.lastZone&&!G.jammer){
    const owners=G.emps.filter(e=>e.prot.whatsapp&&e.cube.zone===bz);
    if(owners.length>=2){
      G.waAlert[bz]=2.5;
      for(const e of owners)if(atDesk(e))flash(e,'📲');
      if(G.waToastT<=0){toast(`📲 « Le boss arrive ! » — alerte WhatsApp dans l'open space ${bz==='L'?'A':'B'}`,'staff');G.waToastT=15;}
    }
  }
  b.lastZone=bz;
  }
  if(G.jammer)G.waAlert={L:0,R:0};
}
function updEmp(e,dt){
  e.alertT=Math.max(0,e.alertT-dt);e.iconT=Math.max(0,e.iconT-dt);
  const ko=seenObs(e),k=ko?ko.kind:null;e.watched=!!k;
  // contrôle d'absence : chaise vide repérée
  let abs=null,how='absence',absBi=0;
  if(isAway(e)&&!k){
    const seat=e.cube.seat;
    if(e.prot.leurre){
      const bo=G.obs.find(o=>o.kind==='boss'&&Math.hypot(o.x-seat.x,o.y-seat.y)<110&&canSee(o,seat));
      if(bo){abs='boss';how='decoy';absBi=bo.bi;}
    }else{const ao=seenObs(seat);if(ao){abs=ao.kind;absBi=ao.bi||0;}}
  }
  const nearM=e.prot.miroir&&aboutToBeSeen(e);
  const wary=atDesk(e)&&(nearM||(e.prot.whatsapp&&!G.jammer&&G.waAlert[e.cube.zone]>0));
  if(wary&&e.state==='slack'){e.state='work';e.rr=false;flash(e,nearM?'🪞':'📲');}
  if(k){
    if(e.state==='slack')catchEmp(e,k,'act',ko.bi||0);
    else if(isAway(e)){catchEmp(e,k,'act',ko.bi||0);goBack(e,true);}
    else if(e.state==='work'&&e.fear<.25)e.fear=Math.min(.25,e.fear+1.2*dt);
  }else{
    if(abs){catchEmp(e,abs,how,absBi);goBack(e,true);}
    e.fear=Math.max(0,e.fear-e.trait.decay*1.3*M().decay*G.diff*decayMul()*dt);
  }
  switch(e.state){
    case 'work':
      produce(e,dt);
      if(!k&&!wary&&e.fear<=0){
        if(!e.rr){e.rr=true;e.react=rand(.3,1.2)*e.trait.react*M().react/G.diff;}
        e.react-=dt;if(e.react<=0){e.rr=false;startSlack(e);}
      }else e.rr=false;
      break;
    case 'toCoffee':case 'back':walk(e,dt);break;
    case 'coffee':e.coffeeT-=dt;if(e.coffeeT<=0)goBack(e,false);break;
  }
  empShop(e,dt);
}

// ================= Chefs, caméras, logiciel, actions =================
const CHEF_STOPS={L:[168,300,432,556].map(x=>({x,y:AY})),R:[716,848,980,1112].map(x=>({x,y:AY}))};
function addChef(zone){
  G.chefs.push({zone,x:zone==='L'?596:684,y:330,a:-Math.PI/2,ta:-Math.PI/2,stops:CHEF_STOPS[zone],si:zone==='L'?3:0,dir:zone==='L'?-1:1,phase:'walk',lookT:0,li:0});
}
function updChef(c,dt){
  if(c.brk>0){c.brk-=dt;if(c.brk<=0)c.breakT=rand(24,34);return;}
  c.breakT=(c.breakT===undefined?rand(18,28):c.breakT)-dt;
  if(c.breakT<=0){c.brk=8;toastOnce('chefbreak','👔📱 Ton chef adjoint fait lui aussi des pauses téléphone… pendant ce temps, il ne surveille rien.','staff');return;}
  if(c.phase==='walk'){
    const t=c.stops[c.si],dx=t.x-c.x,dy=t.y-c.y,d=Math.hypot(dx,dy),sp=95*dt;
    if(d<=sp){c.x=t.x;c.y=t.y;c.phase='look';c.li=0;c.lookT=1.2;c.ta=-Math.PI/2;}
    else{c.x+=dx/d*sp;c.y+=dy/d*sp;c.ta=Math.atan2(dy,dx);}
  }else{
    c.lookT-=dt;
    if(c.lookT<=0){
      c.li++;
      if(c.li===1){c.ta=Math.PI/2;c.lookT=1.2;}
      else{c.phase='walk';let n=c.si+c.dir;if(n<0||n>=c.stops.length){c.dir*=-1;n=c.si+c.dir;}c.si=n;}
    }
  }
  c.a=lerpA(c.a,c.ta,7*dt);
}
function addCam(x,y,a0){G.cams.push({x,y,a0,a:a0,ph:Math.random()*TAU});}
function doScan(){
  G.scanFlash=.6;
  for(const e of G.emps){
    if(e.state==='slack'&&(e.act==='game'||e.act==='video')){
      if(e.prot.ecran)flash(e,'🛡️');
      else{const w=ACT_TXT[e.act];catchEmp(e,'soft','act');toastOnce('soft',`🖥️ Le logiciel a surpris <b>${e.name}</b> ${w}`,'bad');}
    }
  }
}
function ring(x,y,max){G.rings.push({x,y,r:12,max});if(NET.role==='host')NET.fx.push(['r',Math.round(x),Math.round(y),Math.round(max)]);}
function doShout(){if(NET.role==='guest'){if(!G.paused&&!(meB().cd>0))netSend({k:'shout'});}else shout(ME);}
function shout(i=ME){
  const b=B[i];if(!b||G.paused||b.cd>0)return;
  const R=210*(G.mega?1.5:1);G.shoutMax=G.mega?7:10;b.cd=G.shoutMax;
  ring(b.x,b.y,R);
  float(b.x,b.y-40,'AU BOULOT !','#ffc83d',1.4);
  for(const e of G.emps){
    if(Math.hypot(e.x-b.x,e.y-b.y)>R)continue;
    e.shouts++;
    if(e.prot.casque){flash(e,'🎧');continue;}
    if(e.state==='slack')catchEmp(e,'shout','act');
    else if(isAway(e)){catchEmp(e,'shout','act');goBack(e,true);}
    else if(e.state==='work')e.fear=Math.max(e.fear,.8);
  }
}
function fouille(){
  const n={};
  for(const e of G.emps)for(const k of ['ecran','leurre','miroir','whatsapp','casque'])if(e.prot[k]){e.prot[k]=false;n[k]=(n[k]||0)+1;float(e.x,e.y-40,'🔍','#fff');}
  G.ban.gadget=60;
  toast(`🔍 Fouille des bureaux : ${Object.keys(n).map(k=>`${n[k]} ${ITEMS[k].ic}`).join(', ')} confisqué(s), interdits pendant 60 s`,'good');
}
function openSpace(){
  let n=0;
  for(const e of G.emps)if(e.prot.paroi){e.prot.paroi=false;n++;float(e.cube.cx,e.cube.seat.y-40,'🔨💨','#fff');}
  G.ban.paroi=60;rebuild();toast(`🔨 Open space obligatoire : ${n} paroi(s) démontée(s), interdites pendant 60 s`,'good');
}

// ================= Tâches du patron =================
const TDEF=[
  {id:'call',ic:'📞',n:'Appel d’un gros client',steps:[{z:'desk',h:6}],dl:26,rw:180,w:3,assist:true},
  {id:'sign',ic:'✍️',n:'Contrats à signer',steps:[{z:'desk',h:5}],dl:30,rw:150,w:3,assist:true},
  {id:'meet',ic:'🤝',n:'Réunion de direction',steps:[{z:'meet',h:9}],dl:36,rw:320,w:2},
  {id:'print',ic:'🖨️',n:'Rapport à imprimer puis présenter',steps:[{z:'printer',h:2},{z:'meet',h:3}],dl:38,rw:260,w:2},
  {id:'visio',ic:'📊',n:'Visio avec les actionnaires',steps:[{z:'desk',h:11}],dl:42,rw:550,w:1.2,minDay:2},
  {id:'leak',ic:'💧',n:'La machine à café fuit !',steps:[{z:'coffee',h:3}],dl:22,rw:130,w:1.5,minDay:2},
];
function spawnTask(){
  const pool=TDEF.filter(d=>(!d.minDay||G.day>=d.minDay)&&!G.tasks.some(t=>t.d.id===d.id));
  if(!pool.length)return;
  const d=weightedBy(pool,x=>x.w),dl=d.dl*(1-.05*(G.day-1));
  G.tasks.push({d,step:0,prog:0,left:dl,max:dl,aT:0,done:false});
  toast(`📋 Nouvelle tâche : ${d.ic} <b>${d.n}</b> → ${ZONES[d.steps[0].z].n}${G.assist&&d.assist?' (ton assistante s’en charge)':''}`,'task');
}
function taskReward(t){return Math.round(t.d.rw*(1+.25*(G.day-1)));}
function completeTask(t,byAssist,bi=0){
  t.done=true;const r=taskReward(t);earn(r);G.conf=Math.min(100,G.conf+4);G.ds.done++;
  const z=ZONES[t.d.steps[t.d.steps.length-1].z];
  float(byAssist?904:B[bi].x,byAssist?520:B[bi].y-44,`✅ +${r}`,'#37d67a',1.6);
  toast(`✅ ${byAssist?'Ton assistante a terminé':'Tâche terminée'} : ${t.d.ic} ${t.d.n} <b>+${fmt(r)}</b>`,'good');
}
function failTask(t){
  const pn=Math.round(20*M().pen);t.done=true;G.conf-=pn;G.ds.miss++;
  toast(`❌ Tâche ratée : ${t.d.ic} ${t.d.n} — les actionnaires perdent confiance (−${pn} %)`,'bad');
  {const z=ZONES[t.d.steps[Math.min(t.step,t.d.steps.length-1)].z];float(z.x,z.y-30,`❌ −${pn} %`,'#ff5f5f',1.6);}
  if(G.conf<=0)gameOver('tasks');
}
function updTasks(dt){
  G.taskT-=dt;
  if(G.taskT<=0){if(G.tasks.length<(G.duo?4:3))spawnTask();G.taskT=rand(15,22)*M().task*(G.duo?.7:1)*(1-.06*(G.day-1));}
  G.busy=[null,null];
  const used=new Set();
  B.forEach((b,i)=>{
    let cur=null;
    for(const t of G.tasks){
      if(used.has(t)||(G.assist&&t.d.assist))continue;
      const z=ZONES[t.d.steps[t.step].z];
      if(Math.hypot(b.x-z.x,b.y-z.y)<z.r&&(!cur||t.left<cur.left))cur=t;
    }
    if(cur){used.add(cur);G.busy[i]=cur;}
  });
  G.busy.forEach((cur,i)=>{
    if(!cur)return;
    cur.prog+=dt;
    if(cur.prog>=cur.d.steps[cur.step].h){
      cur.step++;cur.prog=0;
      if(cur.step>=cur.d.steps.length){completeTask(cur,false,i);G.busy[i]=null;}
      else toast(`${cur.d.ic} Étape suivante : va dans ${ZONES[cur.d.steps[cur.step].z].n}`,'task');
    }
  });
  for(const t of G.tasks){
    if(t.done)continue;
    if(G.assist&&t.d.assist){t.aT+=dt;if(t.aT>=7){completeTask(t,true);continue;}}
    t.left-=dt;if(t.left<=0)failTask(t);
    if(G.over)return;
  }
  G.tasks=G.tasks.filter(t=>!t.done);
}

// ================= Événements =================
function planEvents(){
  const n=G.day===1?1:G.day<=3?2:3;
  const ids=shuffle(G.day===1?['match','bday']:['match','bday','ceo','panne','flemme']).slice(0,n);
  const slots=shuffle([[20,45],[55,85],[95,120]]).slice(0,n);
  return ids.map((id,i)=>({at:rand(slots[i][0],slots[i][1]),id}));
}
function fireEvent(id){
  if(id==='match'){G.events.push({id,left:22,txt:'⚽ Match de foot sur les téléphones : ils glandent 2× plus vite'});toast('⚽ <b>Match de foot</b> en direct : tes employés ont la tête ailleurs pendant 22 s','bad');}
  else if(id==='ceo'){G.events.push({id,left:20,txt:'👑 Visite du PDG du groupe : chaque franc gagné compte double'});toast('👑 <b>Le PDG du groupe</b> passe : tes gains comptent double pendant 20 s !','good');}
  else if(id==='panne'){G.events.push({id,left:20,txt:'🔌 Panne de courant : caméras et logiciel espion coupés'});toast('🔌 <b>Panne de courant</b> : caméras et logiciel espion hors service pendant 20 s','bad');}
  else if(id==='flemme'){G.events.push({id,left:25,txt:'🥱 Coup de mou général : ils glandent plus vite et filent au café'});toast('🥱 <b>Coup de mou général</b> après le repas : 25 s de flemme collective','bad');}
  else if(id==='bday'){
    const cands=shuffle(G.emps.filter(e=>atDesk(e)&&!e.watched));
    const hero=pick(G.emps);let n=0;
    for(const e of cands){if(n>=5)break;if(sendCoffee(e)){e.rr=false;n++;}}
    toast(`🎂 C'est l'<b>anniversaire de ${hero.name}</b> : ${n} employé(s) filent à la pause café !`,'bad');
  }
}
function updEvents(dt){
  for(const ev of G.evPlan)if(!ev.fired&&G.dayT>=ev.at){ev.fired=true;fireEvent(ev.id);}
  for(const ev of G.events)ev.left-=dt;
  G.events=G.events.filter(e=>e.left>0);
}

// ================= Journées =================
function startDay(){
  G.dayT=0;G.dayCA=0;G.ds={done:0,miss:0,catches:0,buys:[],prodSum:0,prodN:0,pay:0};
  G.tasks=[];G.taskT=6;G.events=[];G.evPlan=planEvents();G.ban={paroi:0,gadget:0};G.waAlert={L:0,R:0};
  G.diff=1+.2*(G.day-1);G.rings=[];G.floats=[];G.pops=[];G.shoutCD=0;G.hourT=0;G.hourWork=0;
  for(const s of SPOTS)s.occ=null;
  for(const e of G.emps){Object.assign(e,{spot:null,x:e.cube.seat.x,y:e.cube.seat.y,a:e.cube.face,state:'slack',act:pick(['phone','game','video','sleep']),fear:0,rr:false,path:[],pi:0,alertT:0});}
  B.forEach((b,i)=>{b.x=B.length>1?(i?680:600):640;b.y=340;b.a=-Math.PI/2;b.cd=0;b.lastZone=null;});G.busy=[null,null];
}
const prodThr=()=>.25+.04*(G.day-1);
function hourTick(){
  const prod=G.hourWork/Math.max(.001,G.hourT);G.lastProd=prod;G.hourT=0;G.hourWork=0;
  G.ds.prodSum+=prod;G.ds.prodN++;
  const pay=payRate(),tot=payTotal();
  G.money-=tot;G.wages+=tot;G.ds.pay+=tot;for(const e of G.emps)e.savings+=pay;
  float(B[0].x,B[0].y-52,`💸 −${tot} salaires`,'#ff9a3c',1.3);
  const thr=prodThr();
  if(prod<thr){
    const p=Math.round(3*M().pen);G.conf-=p;
    toast(`📉 Productivité de ${Math.round(prod*100)} % sur la dernière heure (minimum ${Math.round(thr*100)} %) : −${p} % de confiance`,'bad');
    if(G.conf<=0)gameOver('prod');
  }else if(prod>=.7)G.conf=Math.min(100,G.conf+2);
}
function endDay(){
  G.paused=true;keys.clear();if(G.placing)cancelPlacement();
  G.daysDone++;
  const q=quota(),ok=G.dayCA>=q,great=G.dayCA>=q*1.3,pen=M().pen,qp=Math.round(45*pen),op=Math.round(20*pen),debt=G.money<0;
  if(ok)G.daysOk++;
  if(!ok)G.conf-=qp;else if(great)G.conf=Math.min(100,G.conf+8);
  if(debt)G.conf-=op;
  if(G.conf<=0){gameOver(debt&&ok?'debt':'quota');return;}
  if(G.day>=DAYS){victory();return;}
  const ds=G.ds,avg=ds.prodN?ds.prodSum/ds.prodN:0;
  const body=`<h1>🌆 Fin du jour ${G.day}</h1><p class="sub">18h00 — tout le monde rentre chez soi.</p>
  <div class="stats">
    <div class="${ok?'ok':'ko'}"><b>${fmt(G.dayCA)}</b>Chiffre du jour · objectif ${fmt(q)}<br>${ok?(great?'✅ Objectif explosé : +8 % de confiance':'✅ Objectif atteint'):`❌ Raté : −${qp} % de confiance`}</div>
    <div class="${debt?'ko':''}"><b>${fmt(G.money)}</b>Trésorerie${debt?`<br>❌ Découvert : −${op} % de confiance`:''}</div>
    <div><b>${fmt(ds.pay)}</b>Salaires versés aujourd’hui</div>
    <div class="${avg>=.6?'ok':avg<.45?'ko':''}"><b>${Math.round(avg*100)} %</b>Productivité moyenne</div>
    <div><b>${ds.done} ✅ · ${ds.miss} ❌</b>Tâches réussies / ratées</div>
    <div><b>${ds.catches}</b>Flagrants délits</div>
    <div class="${G.conf>50?'ok':'ko'}"><b>${Math.round(G.conf)} %</b>Confiance des actionnaires</div>
    <div><b>${fmtPts(computeScore(false))}</b>Score provisoire</div>
  </div>
  <h2>🛒 Ce que tes employés ont acheté aujourd’hui</h2>
  ${ds.buys.length?`<div class="buys">${ds.buys.map(b=>`<span>${thumbS('g_'+b.k,ITEMS[b.k].ic)}<b>${esc(b.name)}</b> · ${ITEMS[b.k].n}</span>`).join('')}</div>`:'<p class="sub">Rien : ils ne se sentent pas encore assez surveillés.</p>'}
  <h2>Demain</h2><ul>
    <li>Objectif : <b>${fmt(quota(G.day+1))}</b></li>
    <li>Plus de tâches, plus d’imprévus (${G.day+1<=3?2:3} événements), et tes employés reprennent leurs mauvaises habitudes plus vite.</li>
    ${G.day===1?'<li>🆕 Tes employés découvrent le 🧍 <b>leurre en carton</b> (contre les contrôles de chaise vide) et le 📲 <b>groupe WhatsApp</b> (ils se préviennent quand tu approches).</li><li>🆕 Nouvelles tâches (📊 visio, 💧 fuite) et nouveaux imprévus (🔌 panne de courant, 🥱 coup de mou, 👑 visite du PDG).</li>':''}
  </ul>`;
  showOverlay(body+`<div class="cta"><button class="btn" id="nextBtn">Commencer le jour ${G.day+1}</button></div>`);
  if(NET.role==='host')netSend({k:'ov',html:body+`<p class="sub" style="margin-top:16px">⏳ En attente que <b>${esc(ACC.pseudo)}</b> lance le jour ${G.day+1}…</p>`});
  $('#nextBtn').onclick=()=>{
    G.day++;startDay();hideOverlay();G.paused=false;last=performance.now();
    toast(`☀️ Jour ${G.day} — 9h00. Objectif : ${fmt(quota())}`);
    if(NET.role==='host'){netSend({k:'hide'});if(B[1])netSend({k:'reset',x:B[1].x,y:B[1].y,a:B[1].a});sendSnap(true);}
  };
}
function computeScore(won){return Math.max(0,Math.round(G.total+2000*G.daysOk+(won?Math.max(0,G.conf)*100:0)));}
const scoreMode=()=>(G.duo?'duo_':'')+G.mode;
const MODE_LABEL=m=>(m.startsWith('duo_')?'Duo ':'')+MODES[m.replace('duo_','')].n;
function statsBlock(){
  const m=Math.floor(G.t/60),s=Math.floor(G.t%60);
  return `<div class="stats">
    <div><b>${M().ic} ${M().n}${G.duo?' · duo':''}</b>Difficulté</div>
    <div><b>${Math.min(5,G.daysDone)} / 5</b>Journées terminées (${G.daysOk} objectif${G.daysOk>1?'s':''} atteint${G.daysOk>1?'s':''})</div>
    <div><b>${m} min ${String(s).padStart(2,'0')}</b>Temps de jeu</div>
    <div><b>${fmt(G.total)}</b>Chiffre d’affaires total</div>
    <div><b>${G.catches}</b>Flagrants délits</div>
    <div><b>${G.emps.length}</b>Employés</div>
    <div><b>${fmt(G.wages)}</b>Salaires versés</div>
    <div><b>${fmt(G.empSpent)}</b>Dépensés par tes employés pour se protéger</div>
  </div>`;
}
function gameOver(reason){
  if(G.over)return;
  G.over=true;G.paused=true;keys.clear();if(G.placing)cancelPlacement();
  const why={quota:'Les actionnaires n’ont pas digéré un chiffre d’affaires aussi faible.',tasks:'Trop de tâches ignorées : les actionnaires ont perdu confiance.',prod:'La productivité s’est effondrée : les actionnaires ont craqué.',debt:'L’entreprise est à découvert : les actionnaires ont tiré la prise.'}[reason];
  finish(false,`<h1>📦 ${G.duo?'Vous êtes':'Tu es'} <span>viré${G.duo?'s':''}</span> !</h1><p class="sub">${why} Jour ${G.day}, ${clock()}.</p>`);
}
function victory(){
  if(G.over)return;
  G.over=true;G.paused=true;keys.clear();
  finish(true,`<h1>🏆 Entrée en <span>bourse</span> !</h1><p class="sub">5 jours tenus avec ${Math.round(G.conf)} % de confiance des actionnaires. Les employés, eux, ont surtout appris à se cacher.</p>`);
}
function finish(won,head){
  const score=computeScore(won);
  const r={k:'end',head,stats:statsBlock(),score,days:Math.min(5,G.daysDone),won,mode:scoreMode(),
    detail:`CA ${fmt(G.total)} + ${G.daysOk} × 2’000${won?` + confiance ${Math.round(Math.max(0,G.conf))} × 100`:''}`};
  if(NET.role==='host'){netSend(r);setTimeout(()=>netSend(r),1200);}
  showEnd(r);
}
function showEnd(r){
  G.over=true;G.paused=true;NET.lastEnd=r;
  showOverlay(`${r.head}
  <div class="scorebox"><div><small>Score · ${MODE_LABEL(r.mode)}</small><b>${fmtPts(r.score)}</b><span>${r.detail}</span></div><div class="subres" id="subRes">${r.subHtml||''}</div></div>
  <h2>Bilan</h2>${r.stats}
  <div class="cta"><button class="btn" id="restartBtn">Rejouer</button>${API.online?'<button class="btn ghost" id="endLb">🏆 Classement</button>':''}</div>`);
  $('#restartBtn').onclick=()=>location.reload();
  const lb=$('#endLb');if(lb)lb.onclick=()=>showBoard(r.mode,()=>showEnd(r));
  if(!r.sent){r.sent=true;submitScore(r);}
}
async function submitScore(r){
  const set=h=>{r.subHtml=h;const el=$('#subRes');if(el)el.innerHTML=h;};
  if(!API.online){set('<span class="mut">Classement indisponible : le serveur n’est pas encore configuré.</span>');return;}
  if(!ACC.token){set('<span class="mut">Score non enregistré : tu joues sans compte.</span>');return;}
  set('Envoi du score…');
  try{
    const res=await API.submit(ACC.token,r.mode,r.score,r.days,r.won,G.duo?NET.partner:null);
    const rk=res&&res.rank;
    set(`✅ Score enregistré. Tu es <b>${rk===1?'🥇 1er':rk+'e'}</b> du classement ${MODE_LABEL(r.mode)}.<br><span class="mut">Ton record : ${fmtPts(res&&res.best)}</span>`);
  }catch(e){set('❌ '+esc(errMsg(e)));}
}

// ================= Boutique du patron =================
const SHOP=[
  {id:'cam',sec:'surv',ic:'📹',n:'Caméra',d:()=>'Balaye une zone en continu. Tu la poses où tu veux.',c:'🧱 Paroi',max:5,p:l=>Math.round(250*1.75**l/10)*10,go(cost){startPlacement(cost);}},
  {id:'soft',sec:'surv',ic:'🖥️',n:'Logiciel espion',d:l=>l<1?'Scanne tous les écrans toutes les 6 s.':'Mise à jour : un scan toutes les 3 s.',c:"🛡️ Protection d'écran",max:2,p:l=>[600,1100][l],
    go(){G.soft++;G.scanT=G.soft===1?6:3;toast(G.soft===1?'🖥️ Logiciel espion installé sur tous les postes':'🖥️ Logiciel mis à jour : scans plus fréquents','good');}},
  {id:'chef',sec:'surv',ic:'👔',n:'Chef adjoint',d:l=>l<1?'Patrouille dans l’open space A. Coûte 3 salaires et fait ses pauses.':'Un 2e chef pour l’open space B.',c:'🪞 Rétroviseur · 🧱 Paroi',max:2,p:l=>[900,1700][l],
    go(){addChef(G.chefs.length===0?'L':'R');toast('👔 Un chef adjoint commence sa patrouille','good');}},
  {id:'jam',sec:'surv',ic:'📡',n:'Brouilleur de réseau',d:()=>'Coupe le groupe WhatsApp « Le boss arrive ».',max:1,p:()=>600,go(){G.jammer=1;G.waAlert={L:0,R:0};toast('📡 Brouilleur activé : plus de WhatsApp au bureau','good');}},
  {id:'range',sec:'boss',ic:'👓',n:'Lunettes',d:()=>'+25 % de portée de vue.',max:2,p:l=>[200,500][l]},
  {id:'angle',sec:'boss',ic:'📐',n:'Vision grand angle',d:()=>'+20° de champ de vision.',max:2,p:l=>[220,520][l]},
  {id:'speed',sec:'boss',ic:'☕',n:'Double expresso',d:()=>'+25 % de vitesse de marche.',max:2,p:l=>[150,380][l]},
  {id:'mega',sec:'boss',ic:'📢',n:'Mégaphone',d:()=>'Coup de gueule : rayon +50 %, recharge plus rapide.',c:'🎧 Casque anti-bruit',max:1,p:()=>350,go(){G.mega=1;}},
  {id:'assist',sec:'boss',ic:'👩‍💼',n:'Assistante de direction',d:()=>'Gère seule les appels 📞 et les signatures ✍️.',max:1,p:()=>1200,go(){G.assist=1;toast('👩‍💼 Ton assistante s’installe : elle gère les appels et les signatures','good');}},
  {id:'hire',sec:'corp',ic:'🧑‍💼',n:'Embaucher',d:()=>'Plus de chiffre… et plus de monde à surveiller.',max:16-START_EMPS,p:l=>Math.round(260*1.33**l/10)*10,
    go(){const e=hire();if(e){e.state='work';e.fear=.7;toast(`🧑‍💼 <b>${e.name}</b> (${e.trait.n}) rejoint l’équipe`,'good');}}},
  {id:'fouille',sec:'corp',ic:'🔍',n:'Fouille des bureaux',d:()=>'Confisque tous leurs gadgets (sauf les parois) et les interdit 60 s.',max:99,p:l=>Math.round(450*1.5**l/10)*10,
    ok:()=>G.emps.some(e=>['ecran','leurre','miroir','whatsapp','casque'].some(k=>e.prot[k])),no:'Rien à confisquer pour l’instant.',go:fouille},
  {id:'open',sec:'corp',ic:'🔨',n:'Open space obligatoire',d:()=>'Démonte toutes les parois et les interdit pendant 60 s.',max:99,p:l=>Math.round(500*1.5**l/10)*10,
    ok:()=>G.emps.some(e=>e.prot.paroi),no:'Aucune paroi installée pour l’instant.',go:openSpace},
];
const SECS={surv:'Surveillance',boss:'Patron',corp:'Entreprise'};
let shopCat='all';
function buildShop(){
  const cats=$('#shopCats'),n=s=>SHOP.filter(x=>s==='all'||x.sec===s).length;
  cats.innerHTML=[['all','Tout'],...Object.entries(SECS)].map(([k,l])=>`<button class="chip${shopCat===k?' on':''}" data-c="${k}">${l}<i>${n(k)}</i></button>`).join('');
  cats.querySelectorAll('.chip').forEach(b=>b.onclick=()=>{shopCat=b.dataset.c;buildShop();});
  const box=$('#shop');box.innerHTML='';
  for(const sec of Object.keys(SECS)){
    if(shopCat!=='all'&&shopCat!==sec)continue;
    const s=document.createElement('section');s.innerHTML=`<h4>${SECS[sec]}</h4><div class="cards"></div>`;box.appendChild(s);
    const grid=s.querySelector('.cards');
    for(const it of SHOP.filter(x=>x.sec===sec)){
      const b=document.createElement('button');b.className='card';
      b.innerHTML=`<span class="thumb">${TH[it.id]?`<img src="${TH[it.id]}" alt="" draggable="false">`:`<span class="em">${it.ic}</span>`}<span class="lv"></span><span class="price"></span></span><span class="card-n">${it.n}</span><span class="card-s"></span>${it.c?`<span class="card-v">Contré par ${it.c}</span>`:''}`;
      b.onclick=()=>{buy(it);b.blur();};
      it.el=b;it.elLv=b.querySelector('.lv');it.elD=b.querySelector('.card-s');it.elP=b.querySelector('.price');grid.appendChild(b);
    }
  }
  refreshShop();
}
function setTxt(el,t){if(el&&el.textContent!==t)el.textContent=t;}
function refreshShop(){
  for(const it of SHOP){
    if(!it.el)continue;
    const l=G.lv[it.id]||0,maxed=l>=it.max,price=maxed?0:it.p(l),okc=!it.ok||it.ok();
    const can=!maxed&&okc&&G.money>=price&&!G.placing&&!G.paused;
    it.el.disabled=!can;it.el.classList.toggle('maxed',maxed);it.el.classList.toggle('afford',can);
    setTxt(it.elP,maxed?'MAX':fmt(price));
    setTxt(it.elLv,it.max>1&&it.max<99?`${l}/${it.max}`:'');
    setTxt(it.elD,!okc&&!maxed?it.no:it.d(l));
  }
  // outils flottants : coup de gueule et caméra
  const mcd=(meB()&&meB().cd)||0,sb=$('#shoutBtn');
  sb.disabled=G.paused||mcd>0;sb.querySelector('.cd i').style.width=((1-mcd/G.shoutMax)*100)+'%';
  const ci=SHOP[0],cl=G.lv.cam||0,cmax=cl>=ci.max,cp=cmax?0:ci.p(cl);
  $('#camBtn').disabled=!G.placing&&(cmax||G.money<cp||G.paused);$('#camBtn').classList.toggle('on',!!G.placing);
  setTxt($('#camLbl'),cmax?'Caméras max':`Caméra · ${fmt(cp)}`);
}
function buy(it,remote){
  if(NET.role==='guest'&&!remote){
    if(G.paused)return;
    if(it.id==='cam'){const l=G.lv.cam||0;if(G.placing||l>=it.max||G.money<it.p(l))return;startPlacement(0);G.placing.remote=true;}
    else netSend({k:'buy',id:it.id});
    return;
  }
  const l=G.lv[it.id]||0;if(l>=it.max||(!remote&&G.placing)||G.paused)return;
  const price=it.p(l);if(G.money<price||(it.ok&&!it.ok()))return;
  G.money-=price;G.lv[it.id]=l+1;if(it.go)it.go(price);refreshShop();
}

// ================= Pose de caméra =================
const hintBan=document.createElement('div');hintBan.className='banner';hintBan.hidden=true;$('#banners').appendChild(hintBan);
const evBan=document.createElement('div');evBan.style.display='contents';$('#banners').appendChild(evBan);
function showHint(t){hintBan.innerHTML=`<span class="dot" style="background:#ff4646"></span><span>${t}</span><button class="btn" type="button">Annuler</button>`;hintBan.querySelector('button').onclick=()=>cancelPlacement();hintBan.hidden=false;}
function hideHint(){hintBan.hidden=true;}
function startPlacement(cost){G.placing={stage:1,x:mouse.x,y:mouse.y,cost};showHint(VIEW==='2d'?'📹 Clique sur le sol pour poser la caméra · Échap pour annuler':'🗺️ Plan ouvert : clique où poser la caméra · Échap pour annuler');}
function placeValid(x,y){
  if(x<34||x>W-34||y<34||y>H-34)return false;
  for(const r of WALLS.concat(FURN,CUBES.map(c=>c.desk)))if(x>r.x-8&&x<r.x+r.w+8&&y>r.y-8&&y<r.y+r.h+8)return false;
  return true;
}
function placeClick(p){
  const P=G.placing;
  if(P.stage===1){
    if(!placeValid(p.x,p.y)){toast('Impossible de poser une caméra ici','bad');return;}
    P.x=p.x;P.y=p.y;P.stage=2;showHint('🎯 Oriente la caméra puis clique pour valider');
  }else{
    let a=Math.atan2(p.y-P.y,p.x-P.x);if(Math.hypot(p.x-P.x,p.y-P.y)<6)a=Math.atan2(300-P.y,640-P.x);
    if(P.remote){netSend({k:'cam',x:Math.round(P.x),y:Math.round(P.y),a:Math.round(a*100)/100});G.placing=null;hideHint();return;}
    addCam(P.x,P.y,a);G.placing=null;hideHint();toast('📹 {S0} installé une caméra : elle balaye sa zone en continu','good');
  }
}
function cancelPlacement(){
  if(!G.placing)return;
  if(G.placing.remote){G.placing=null;hideHint();return;}
  G.lv.cam--;G.money+=G.placing.cost;G.placing=null;hideHint();toast('Pose annulée, caméra remboursée');
}

// ================= Entrées =================
const keys=new Set();
const mouse={x:640,y:300,in:false,type:'mouse',cx:0,cy:0,sx:0,sy:0};
// vue à la première personne : cap et hauteur du regard (la souris capturée les pilote)
const FPS={yaw:0,pitch:-.12,locked:false,bob:0,ph:0};
addEventListener('keydown',e=>{
  if(e.target&&/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))return;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code))e.preventDefault();
  if(e.code==='Space'&&!e.repeat)doShout();
  if(e.code==='Escape')cancelPlacement();
  if(EDITION==='top'){
    if(e.code==='Digit2'||e.code==='Numpad2')setView('2d');
    if(e.code==='Digit3'||e.code==='Numpad3')setView('3d');
  }
  keys.add(e.code);
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',()=>keys.clear());
let drag=null;
// position du pointeur -> point du plan (rayon lancé sur le sol en 3D)
function toLogical(ev){
  const r=wrap.getBoundingClientRect(),px=ev.clientX-r.left,py=ev.clientY-r.top;
  if(EV()==='fps'&&O3){if(FPS.locked)return{x:mouse.x,y:mouse.y};mouse.sx=px;mouse.sy=py;const p=O3.pick(px,py);return p||{x:mouse.x,y:mouse.y};}
  mouse.sx=px;mouse.sy=py;
  if(EV()==='3d'&&O3){const p=O3.pick(px,py);return p||{x:mouse.x,y:mouse.y};}
  return{x:(px-view.ox)/view.s,y:(py-view.oy)/view.s};
}

function collide(e){
  for(let it=0;it<3;it++){
    for(const r of SOLIDS){
      const nx=clamp(e.x,r.x,r.x+r.w),ny=clamp(e.y,r.y,r.y+r.h);
      const dx=e.x-nx,dy=e.y-ny,d2=dx*dx+dy*dy;
      if(d2>=e.r*e.r)continue;
      if(d2>1e-4){const d=Math.sqrt(d2),p=e.r-d;e.x+=dx/d*p;e.y+=dy/d*p;}
      else{
        const l=e.x-r.x,rt=r.x+r.w-e.x,t=e.y-r.y,b=r.y+r.h-e.y,m=Math.min(l,rt,t,b);
        if(m===l)e.x=r.x-e.r;else if(m===rt)e.x=r.x+r.w+e.r;else if(m===t)e.y=r.y-e.r;else e.y=r.y+r.h+e.r;
      }
    }
  }
}
function updBoss(dt){
  const b=meB();
  let mx=0,my=0;
  if(keys.has('KeyW')||keys.has('ArrowUp'))my--;
  if(keys.has('KeyS')||keys.has('ArrowDown'))my++;
  if(keys.has('KeyA')||keys.has('ArrowLeft'))mx--;
  if(keys.has('KeyD')||keys.has('ArrowRight'))mx++;
  if(mx||my){
    const l=Math.hypot(mx,my);mx/=l;my/=l;
    if(EV()==='fps'&&O3){const c=Math.cos(FPS.yaw),sn=Math.sin(FPS.yaw);[mx,my]=[-mx*sn-my*c,mx*c-my*sn];} // Z avance, Q/D en pas de côté
    else if(EV()==='3d'&&O3)[mx,my]=O3.inputDir(mx,my);
    G.touchT=null;
  }
  else if(G.touchT){
    const dx=G.touchT.x-b.x,dy=G.touchT.y-b.y,d=Math.hypot(dx,dy);
    if(d>8){mx=dx/d;my=dy/d;}else if(!G.touchHold)G.touchT=null;
  }
  let moving=false;
  if(mx||my){
    const sp=165*(1+.25*(G.lv.speed||0))*dt,ox=b.x,oy=b.y;
    b.x+=mx*sp;b.y+=my*sp;collide(b);moving=true;
    if(G.touchT&&!G.touchHold&&Math.hypot(b.x-ox,b.y-oy)<sp*.15)G.touchT=null;
  }
  let ta=null;
  if(mouse.in&&mouse.type==='mouse')ta=Math.atan2(mouse.y-b.y,mouse.x-b.x);
  else if(moving)ta=Math.atan2(my,mx);
  if(VIEW==='fps'&&O3)b.a=Math.atan2(Math.sin(FPS.yaw),Math.cos(FPS.yaw));
  else if(ta!==null)b.a=lerpA(b.a,ta,22*dt);
}

// ================= Boucle =================
function update(dt){
  G.t+=dt;G.dayT+=dt;
  updBoss(dt);
  updTasks(dt);if(G.over)return;
  updEvents(dt);
  for(const c of G.chefs)updChef(c,dt);
  for(const c of G.cams)c.a=c.a0+.8*Math.sin(G.t*TAU/6.5+c.ph);
  G.obs=[...B.map((b,i)=>G.busy[i]?null:bossObs(b,i)).filter(Boolean),...G.chefs.filter(c=>!(c.brk>0)).map(chefObs),...(evActive('panne')?[]:G.cams.map(camObs))];
  updWA(dt);
  for(const e of G.emps)updEmp(e,dt);
  if(G.soft&&!evActive('panne')){G.scanT-=dt;if(G.scanT<=0){G.scanT=G.soft===1?6:3;doScan();}}
  G.scanFlash=Math.max(0,G.scanFlash-dt);for(const b of B)b.cd=Math.max(0,(b.cd||0)-dt);
  G.ban.paroi=Math.max(0,G.ban.paroi-dt);G.ban.gadget=Math.max(0,G.ban.gadget-dt);
  for(const c of CUBES)if(c.emp&&c.emp.prot.paroi&&c.wallA<1)c.wallA=Math.min(1,c.wallA+dt*2.2);
  for(const r of G.rings)r.r+=dt*r.max*2.4;
  G.rings=G.rings.filter(r=>r.r<r.max);
  for(const f of G.floats){f.t+=dt;f.y-=22*dt;}
  G.floats=G.floats.filter(f=>f.t<f.life);
  for(const p of G.pops)p.t+=dt;
  G.pops=G.pops.filter(p=>p.t<3);
  G.rateT+=dt;
  if(G.rateT>=1){const inst=G.incAcc/G.rateT;G.rate=G.rate*.5+inst*.5;G.incAcc=0;G.rateT=0;}
  G.hourT+=dt;G.hourWork+=(G.emps.filter(e=>e.state==='work').length/Math.max(1,G.emps.length))*dt;
  if(G.hourT>=HOUR){hourTick();if(G.over)return;}
  if(G.dayT>=DAY_LEN)endDay();
}
let last=performance.now();
function frame(now){
  requestAnimationFrame(frame);
  const dt=Math.min(.05,(now-last)/1000);last=now;
  try{
    if(EV()==='fps'&&O3)fpsPre(dt);
    if(!G.paused){if(NET.role==='guest'&&NET.started)guestUpdate(dt);else update(dt);}
    netTick(dt);
    render(now/1000);
  }catch(err){console.error(err);}
}

// ================= Vues : maquette 3D et plan 2D =================
const app=$('#app'),cv3=$('#c3'),labelsEl=$('#labels');
let O3=null,VIEW='3d',TH={};
// pose de caméra : en 3D comme en vue patron, on ouvre le plan 2D en grand le temps de la poser et de l'orienter
let mapOpen=false;
function EV(){return mapOpen?'2d':VIEW;}
function applyViewClasses(){const ev=EV();for(const k of ['3d','2d','fps'])app.classList.toggle('view-'+k,ev===k);app.classList.toggle('map-open',mapOpen);}
function setMapOpen(v){
  if(mapOpen===v)return;mapOpen=v;
  if(v&&document.pointerLockElement)document.exitPointerLock();
  applyViewClasses();resize();
}
try{if(createOffice3D)O3=createOffice3D({canvas:cv3,W,H,WALLS,FURN,CUBES,ZONES,SPOTS,rayDist});}catch(e){console.warn('Maquette 3D indisponible :',e);O3=null;}
if(EDITION==='fps')VIEW='fps';
else try{const v=localStorage.getItem('patron.view');if(v==='2d'||v==='3d')VIEW=v;}catch(_){}
if(!O3)VIEW='2d';
const view={s:1,dpr:1,ox:0,oy:0,w:1,h:1};
const VIEW_TIPS={
  '3d':'ZQSD pour marcher (par rapport à la vue), la souris dirige ton regard. Clic droit + glisser pour tourner, molette pour zoomer.',
  '2d':'ZQSD pour marcher, la souris dirige ton regard. Touche 3 pour revenir à la maquette.',
  fps:'Clique dans la vue pour regarder avec la souris. ZQSD pour marcher, A / E (Q / E en QWERTY) pour tourner, Échap libère la souris.',
};
function setView(v){
  if(EDITION==='top'&&v==='fps')return;           // la vue patron est réservée à la V2
  if(EDITION==='fps'&&O3&&v!=='fps')v='fps';       // la V2 ne quitte la vue patron que si la 3D ne démarre pas
  if((v==='3d'||v==='fps')&&!O3){toast('La maquette 3D ne démarre pas sur cet appareil : tu joues sur le plan 2D.','bad');v='2d';}
  if(v==='fps'&&VIEW!=='fps'){const b=meB();FPS.yaw=b?b.a:-Math.PI/2;FPS.pitch=-.12;}
  if(v!=='fps'&&document.pointerLockElement)document.exitPointerLock();
  VIEW=v;applyViewClasses();
  if(O3)O3.setMode(v);
  document.querySelectorAll('#viewSeg button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
  if(EDITION==='top')try{localStorage.setItem('patron.view',v);}catch(_){}
  setTxt($('#toolTip'),VIEW_TIPS[v]);
  resize();
}
// avant chaque image en vue patron : touches de rotation, balancement de la marche, cible du regard sous le viseur
function fpsPre(dt){
  const b=meB();if(!b)return;
  if(!G.paused){if(keys.has('KeyQ'))FPS.yaw-=2.4*dt;if(keys.has('KeyE'))FPS.yaw+=2.4*dt;}
  const moving=!G.paused&&['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].some(k=>keys.has(k));
  if(moving){FPS.ph+=dt*9;FPS.bob=Math.sin(FPS.ph*2)*.025;}else FPS.bob*=.85;
  let tx=b.x+Math.cos(FPS.yaw)*300,ty=b.y+Math.sin(FPS.yaw)*300;
  const p=O3.pick(view.w/2,view.h/2);
  if(p){const d=Math.hypot(p.x-b.x,p.y-b.y);if(d>30&&d<900){tx=p.x;ty=p.y;}}
  mouse.x=tx;mouse.y=ty;mouse.in=true;mouse.type='mouse';
  if(FPS.locked){mouse.sx=view.w/2;mouse.sy=view.h/2;}
}
// ce que le patron voit vraiment : dans le champ de la vue et sans mur entre lui et le point
function seenFPS(x,y){
  const b=meB();if(!b)return true;
  const dx=x-b.x,dy=y-b.y,d=Math.hypot(dx,dy);
  if(d<20)return true;if(d>1150)return false;
  return rayDist(b.x,b.y,dx/d,dy/d,d)>=d-16;
}
let fovKey='';
function updFovMask(){
  const b=meB();if(!b)return;
  const half=bossObs(b,ME).half,hf=O3.hfov,w=Math.max(0,Math.round(view.w/2*(1-Math.tan(half)/Math.tan(hf/2))));
  if(String(w)!==fovKey){fovKey=String(w);$('#fovL').style.width=w+'px';$('#fovR').style.width=w+'px';}
}
let PC={};
function readTheme(){
  const cs=getComputedStyle(document.documentElement),g=k=>cs.getPropertyValue(k).trim();
  const dark=matchMedia('(prefers-color-scheme: dark)').matches;
  PC={paper:g('--paper'),ink:g('--plan-ink'),grid:g('--plan-grid'),grid2:g('--plan-grid2'),wall:g('--plan-wall'),stage:g('--stage'),dark,
    fill:dark?'#1f2b31':'#ffffff',fill2:dark?'#27363c':'#f1efe9'};
  if(O3)O3.setBackground(PC.stage||'#e4e8e5');
}
function resize(){
  const r=wrap.getBoundingClientRect();view.w=r.width;view.h=r.height;view.dpr=Math.min(2,window.devicePixelRatio||1);
  if(EV()!=='2d'&&O3){
    O3.resize(r.width,r.height,Math.min(1.5,view.dpr));
    if(EV()!=='fps')return;
    // vue patron : le plan sert de mini-carte en bas à gauche
    const mw=Math.max(170,Math.min(300,r.width*.24)),ms=mw/W;
    view.s=ms;view.ox=14;view.oy=Math.round(r.height-66-H*ms);
    cv.style.width=Math.floor(W*ms)+'px';cv.style.height=Math.floor(H*ms)+'px';cv.style.left=view.ox+'px';cv.style.top=view.oy+'px';
    cv.width=Math.round(W*ms*view.dpr);cv.height=Math.round(H*ms*view.dpr);
    bg.width=cv.width;bg.height=cv.height;drawBG(ms*view.dpr);
    return;
  }
  const padT=66,padB=62,padX=18;
  const s=Math.max(.15,Math.min((r.width-2*padX)/W,(r.height-padT-padB)/H));
  view.s=s;view.ox=Math.round((r.width-W*s)/2);view.oy=Math.round(padT+Math.max(0,(r.height-padT-padB-H*s)/2));
  cv.style.width=Math.floor(W*s)+'px';cv.style.height=Math.floor(H*s)+'px';cv.style.left=view.ox+'px';cv.style.top=view.oy+'px';
  cv.width=Math.round(W*s*view.dpr);cv.height=Math.round(H*s*view.dpr);
  bg.width=cv.width;bg.height=cv.height;drawBG(s*view.dpr);
}
// position à l'écran (par rapport à la scène) d'un point du plan, h = hauteur en mètres
const _pp={x:0,y:0,vis:true};
function proj(x,y,h){
  if(EV()!=='2d'&&O3)return O3.project(x,y,h,_pp);
  _pp.x=view.ox+x*view.s;_pp.y=view.oy+(y-h*15)*view.s;_pp.vis=true;return _pp;
}
const initials=n=>{const p=String(n||'?').trim().split(/\s+/);return (p.length>1?p[0][0]+p[1][0]:p[0].slice(0,2)).toUpperCase();};
const seatedAt=e=>e.cube&&atDesk(e)&&Math.hypot(e.x-e.cube.seat.x,e.y-e.cube.seat.y)<6;

// ---------- plan 2D, façon plan d'architecte ----------
function drawBG(k){
  const c=bx;c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,bg.width,bg.height);c.setTransform(k,0,0,k,0,0);
  c.fillStyle=PC.paper;c.fillRect(0,0,W,H);
  c.lineWidth=1;c.strokeStyle=PC.grid;c.beginPath();
  for(let x=24;x<W;x+=25){c.moveTo(x,0);c.lineTo(x,H);}for(let y=24;y<H;y+=25){c.moveTo(0,y);c.lineTo(W,y);}c.stroke();
  c.strokeStyle=PC.grid2;c.beginPath();
  for(let x=24;x<W;x+=100){c.moveTo(x,0);c.lineTo(x,H);}for(let y=24;y<H;y+=100){c.moveTo(0,y);c.lineTo(W,y);}c.stroke();
  // pièces
  c.fillStyle=PC.dark?'rgba(210,173,130,.12)':'rgba(210,173,130,.2)';c.fillRect(24,472,416,304);
  c.strokeStyle=PC.dark?'rgba(210,173,130,.14)':'rgba(150,110,70,.12)';c.beginPath();for(let y=490;y<776;y+=18){c.moveTo(24,y);c.lineTo(440,y);}c.stroke();
  c.fillStyle='rgba(127,179,164,.16)';c.fillRect(456,472,368,304);
  c.fillStyle='rgba(127,159,192,.16)';c.fillRect(840,472,416,304);
  // zones des open spaces, comme les zones d'équipe du planner
  const zone=(x0,y0,x1,y1,fill,line)=>{c.fillStyle=fill;c.fillRect(x0,y0,x1-x0,y1-y0);c.setLineDash([8,5]);c.strokeStyle=line;c.lineWidth=1.8;c.strokeRect(x0,y0,x1-x0,y1-y0);c.setLineDash([]);};
  zone(34,32,624,396,'rgba(225,120,108,.1)','rgba(217,119,111,.85)');
  zone(656,32,1246,396,'rgba(143,114,181,.1)','rgba(143,114,181,.85)');
  // tapis
  c.fillStyle='rgba(166,58,70,.2)';rr(c,900,560,300,190,8);c.fill();c.strokeStyle='rgba(214,178,91,.9)';c.lineWidth=2;rr(c,908,568,284,174,6);c.stroke();
  c.fillStyle='rgba(224,180,76,.22)';c.beginPath();c.arc(150,668,75,0,TAU);c.fill();
  // postes
  c.lineJoin='round';
  for(const cu of CUBES){
    const d=cu.desk,back=cu.row===1?d.y:d.y+d.h;
    planChair(c,cu.seat.x,cu.seat.y+(cu.row===1?6:-6),cu.face);
    c.fillStyle=PC.fill;c.strokeStyle=PC.ink;c.lineWidth=1.3;c.fillRect(d.x,d.y,d.w,d.h);c.strokeRect(d.x,d.y,d.w,d.h);
    c.strokeStyle='#8fb294';c.lineWidth=3.2;c.beginPath();c.moveTo(d.x+2,back);c.lineTo(d.x+d.w-2,back);c.stroke();
    const kb=cu.kb;c.strokeStyle=PC.ink;c.lineWidth=1;c.strokeRect(kb.x,kb.y,kb.w,kb.h);
    c.beginPath();c.arc(d.x+d.w-10,d.y+d.h/2,4,0,TAU);c.stroke();
  }
  for(const f of FURN)drawFurnPlan(c,f);
  planChair(c,904,552,-Math.PI/2);planChair(c,1050,694,-Math.PI/2,1.2);
  // étagère du café
  c.fillStyle=PC.fill2;c.strokeStyle=PC.ink;c.lineWidth=1.2;c.fillRect(388,482,45,16);c.strokeRect(388,482,45,16);
  // murs et vitres
  c.fillStyle=PC.wall;for(const r of WALLS)c.fillRect(r.x,r.y,r.w,r.h);
  c.strokeStyle=PC.dark?'#6fc0d8':'#5fa3bb';c.lineWidth=4;c.beginPath();
  for(let x=64;x<W-120;x+=118){c.moveTo(x,12);c.lineTo(x+84,12);}
  for(let y=64;y<H-120;y+=118){c.moveTo(12,y);c.lineTo(12,y+84);}
  c.stroke();
}
function planChair(c,x,y,face,k=1){
  c.save();c.translate(x,y);c.rotate(face);
  c.fillStyle=PC.fill2;c.strokeStyle=PC.ink;c.lineWidth=1.1;
  rr(c,-10*k,-10*k,20*k,20*k,5*k);c.fill();c.stroke();
  rr(c,-15*k,-9*k,5*k,18*k,2.5*k);c.fill();c.stroke();
  c.restore();
}
function planPlant(c,x,y,r){
  c.fillStyle=PC.fill;c.strokeStyle=PC.ink;c.lineWidth=1.1;c.beginPath();c.arc(x,y,r*.6,0,TAU);c.fill();c.stroke();
  for(let i=0;i<7;i++){const a=i*TAU/7;c.fillStyle=i%2?'#3f9b4f':'#5cb469';c.beginPath();c.ellipse(x+Math.cos(a)*r*.55,y+Math.sin(a)*r*.55,r*.45,r*.22,a,0,TAU);c.fill();}
  c.fillStyle='#4aa85a';c.beginPath();c.arc(x,y,r*.3,0,TAU);c.fill();
}
function drawFurnPlan(c,f){
  const {x,y,w,h}=f,F=PC.fill;
  c.lineWidth=1.2;c.strokeStyle=PC.ink;
  const box=(X,Y,Wd,Hd,fill=F,r=3)=>{c.fillStyle=fill;rr(c,X,Y,Wd,Hd,r);c.fill();c.stroke();};
  const line=(x1,y1,x2,y2,lw=1.2)=>{c.lineWidth=lw;c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke();c.lineWidth=1.2;};
  switch(f.t){
    case 'coffee':box(x,y,w,h,'rgba(157,191,168,.55)');box(x+5,y+6,22,18,PC.dark?'#3a3f46':'#4a4f57',3);break;
    case 'water':c.fillStyle=F;c.beginPath();c.arc(x+w/2,y+h/2,w/2,0,TAU);c.fill();c.stroke();c.fillStyle='rgba(124,196,255,.75)';c.beginPath();c.arc(x+w/2,y+h/2,w/2-5,0,TAU);c.fill();break;
    case 'sofa':box(x,y,w,h,'rgba(58,141,132,.38)',8);line(x+6,y+h-11,x+w-6,y+h-11);for(let i=1;i<3;i++)line(x+i*w/3,y+4,x+i*w/3,y+h-11);break;
    case 'table':box(x,y,w,h,'rgba(226,196,156,.65)',8);break;
    case 'babyfoot':box(x,y,w,h,'rgba(122,76,42,.35)',4);c.fillStyle='rgba(46,139,87,.6)';c.fillRect(x+6,y+6,w-12,h-12);for(let i=1;i<6;i++)line(x+i*w/6,y-6,x+i*w/6,y+h+6);break;
    case 'plant':planPlant(c,x+w/2,y+h/2,w/2);break;
    case 'meeting':
      for(let i=0;i<5;i++){planChair(c,x+30+i*45,y-14,Math.PI/2,.8);planChair(c,x+30+i*45,y+h+14,-Math.PI/2,.8);}
      planChair(c,x-14,y+h/2,0,.8);planChair(c,x+w+14,y+h/2,Math.PI,.8);
      box(x,y,w,h,'rgba(226,196,156,.65)',44);box(x+95,y+38,50,26,PC.dark?'#3a3f46':'#4a4f57',3);break;
    case 'bossdesk':box(x,y,w,h,'rgba(109,70,48,.45)',4);line(x+w/2-26,y+h-16,x+w/2+26,y+h-16,3.5);c.fillStyle='#d6b25b';c.fillRect(x+w/2-18,y+h-8,36,5);break;
    case 'assistdesk':box(x,y,w,h,F,3);line(x+w/2-15,y+8,x+w/2+15,y+8,3);break;
    case 'printer':box(x,y,w,h,PC.fill2,4);box(x+8,y+7,w-16,h-20,F,2);break;
  }
}
function drawCone(o,col,a0){
  const n=Math.max(10,Math.ceil(o.half*2/.028));
  ctx.beginPath();ctx.moveTo(o.x,o.y);
  for(let i=0;i<=n;i++){const a=o.a-o.half+2*o.half*i/n,dx=Math.cos(a),dy=Math.sin(a),d=rayDist(o.x,o.y,dx,dy,o.range);ctx.lineTo(o.x+dx*d,o.y+dy*d);}
  ctx.closePath();
  const g=ctx.createRadialGradient(o.x,o.y,0,o.x,o.y,o.range);
  g.addColorStop(0,`rgba(${col},${a0})`);g.addColorStop(.7,`rgba(${col},${a0*.55})`);g.addColorStop(1,`rgba(${col},.03)`);
  ctx.fillStyle=g;ctx.fill();
}
function drawMonitor2(cu,t){
  const e=cu.emp,m=cu.mon,y=cu.row===1?m.y-1:m.y+m.h-5;
  let col=PC.dark?'#3a4650':'#b9c0c6';
  if(e){
    if(e.prot.ecran)col='#1b1f26';else if(e.state==='work')col='#2f6fe0';
    else if(e.state==='slack'&&e.act==='game')col=`hsl(${(t*160)%360},85%,58%)`;else if(e.state==='slack'&&e.act==='video')col='#ff2d2d';else col='#0c1a2e';
  }
  ctx.fillStyle=col;rr(ctx,m.x,y,m.w,6,2);ctx.fill();
  if(e&&e.prot.ecran){ctx.font=`9px ${EMOJI}`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('🛡️',m.x+m.w/2,y+3);}
  if(G.soft&&G.scanFlash>0){ctx.strokeStyle=`rgba(70,220,255,${G.scanFlash/.6})`;ctx.lineWidth=2.5;ctx.strokeRect(m.x-3,y-3,m.w+6,12);}
  if(e&&e.prot.miroir){ctx.fillStyle=e.icon==='🪞'&&e.iconT>0&&Math.floor(t*12)%2?'#ffffff':'#9fc4d6';ctx.strokeStyle=PC.ink;ctx.lineWidth=1;ctx.beginPath();ctx.arc(m.x+m.w+7,y+3,5,0,TAU);ctx.fill();ctx.stroke();}
  if(e&&e.prot.whatsapp){const d=cu.desk,lit=e.icon==='📲'&&e.iconT>0&&Math.floor(t*10)%2;ctx.fillStyle='#111';rr(ctx,d.x+5,d.y+d.h/2-7,9,14,2);ctx.fill();ctx.fillStyle=lit?'#9dffb9':'#25d366';ctx.fillRect(d.x+6.5,d.y+d.h/2-5,6,10);}
}
function drawParoi(cu){
  ctx.save();ctx.globalAlpha=cu.wallA;ctx.lineCap='round';ctx.beginPath();
  for(const s of cu.segs){ctx.moveTo(s[0],s[1]);ctx.lineTo(s[2],s[3]);}
  ctx.strokeStyle='#5f8a72';ctx.lineWidth=7;ctx.stroke();ctx.strokeStyle='#a8c6ab';ctx.lineWidth=3.5;ctx.stroke();ctx.restore();
}
function avatar(x,y,r,fill,txt,o={}){
  if(o.ring){ctx.strokeStyle=o.ring;ctx.lineWidth=3;ctx.beginPath();ctx.arc(x,y,r+4.5,0,TAU);ctx.stroke();}
  ctx.fillStyle='rgba(0,0,0,.18)';ctx.beginPath();ctx.arc(x+1,y+2,r,0,TAU);ctx.fill();
  if(o.dir!==undefined){const a=o.dir;ctx.fillStyle=fill;ctx.beginPath();ctx.moveTo(x+Math.cos(a)*(r+7),y+Math.sin(a)*(r+7));ctx.lineTo(x+Math.cos(a+.55)*r*.9,y+Math.sin(a+.55)*r*.9);ctx.lineTo(x+Math.cos(a-.55)*r*.9,y+Math.sin(a-.55)*r*.9);ctx.fill();}
  ctx.fillStyle=fill;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
  ctx.strokeStyle=o.dash?'#7a5528':'#ffffff';ctx.lineWidth=2;if(o.dash)ctx.setLineDash([3,2]);ctx.stroke();ctx.setLineDash([]);
  ctx.save();ctx.shadowColor='rgba(0,0,0,.4)';ctx.shadowBlur=2;
  ctx.fillStyle='#fff';ctx.font=`800 ${Math.round(r*(txt.length>2?.62:.78))}px Figtree,system-ui,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(txt,x,y+.5);ctx.restore();
  if(o.phones){ctx.strokeStyle='#e23b3b';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x,y,r+1.5,-2.5,-.64);ctx.stroke();}
}
function drawCam(c,t){
  ctx.save();ctx.translate(c.x,c.y);
  ctx.fillStyle='rgba(0,0,0,.18)';ctx.beginPath();ctx.arc(1.5,2.5,9,0,TAU);ctx.fill();
  circ(ctx,0,0,8.5,'#2a2f38');
  ctx.rotate(c.a);ctx.fillStyle='#f2f2f0';rr(ctx,0,-4.5,13,9,2);ctx.fill();circ(ctx,13,0,3.2,'#2a2f38');ctx.rotate(-c.a);
  circ(ctx,-3,-3,2.2,evActive('panne')?'#333':Math.floor(t*2)%2?'#ff3b3b':'#5a1010');
  ctx.restore();
}
function drawGhost(){
  const P=G.placing;let x,y,a,ok=true;
  if(P.stage===1){if(!mouse.in)return;x=mouse.x;y=mouse.y;a=Math.atan2(300-y,640-x);ok=placeValid(x,y);}
  else{x=P.x;y=P.y;a=Math.atan2(mouse.y-y,mouse.x-x);}
  drawCone({x,y,a,range:250,half:24*DEG},ok?'255,70,70':'120,120,120',ok?.3:.15);
  ctx.globalAlpha=.85;drawCam({x,y,a},performance.now()/1000);ctx.globalAlpha=1;
  if(!ok){ctx.strokeStyle='#ff3b3b';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(x-9,y-9);ctx.lineTo(x+9,y+9);ctx.moveTo(x+9,y-9);ctx.lineTo(x-9,y+9);ctx.stroke();}
}
function tasksByZone(){
  const byZone={};
  for(const tk of G.tasks){if(tk.done||!tk.d.steps[tk.step])continue;const z=tk.d.steps[tk.step].z;(byZone[z]=byZone[z]||[]).push(tk);}
  return byZone;
}
function drawZones2(t){
  const byZone=tasksByZone();
  for(const z in byZone){
    const Z=ZONES[z],list=byZone[z],urgent=list.some(tk=>tk.left<10),assistOnly=list.every(tk=>G.assist&&tk.d.assist);
    const pul=1+Math.sin(t*5)*.05;
    ctx.save();
    ctx.fillStyle=assistOnly?'rgba(138,92,246,.13)':urgent?'rgba(224,60,60,.16)':'rgba(28,111,98,.13)';
    ctx.strokeStyle=assistOnly?'rgba(138,92,246,.85)':urgent?'rgba(224,60,60,.9)':'rgba(28,111,98,.85)';
    ctx.lineWidth=2.5;ctx.setLineDash([7,5]);ctx.lineDashOffset=-t*20;
    ctx.beginPath();ctx.arc(Z.x,Z.y,Z.r*pul,0,TAU);ctx.fill();ctx.stroke();ctx.restore();
  }
}
function drawJammer(t){
  if(!G.jammer)return;
  const x=640,y=266;
  for(let i=0;i<3;i++){const r=((t*30+i*14)%42);ctx.strokeStyle=`rgba(255,90,90,${1-r/42})`;ctx.lineWidth=2;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.stroke();}
  ctx.fillStyle='#2a2f38';rr(ctx,x-9,y-6,18,12,3);ctx.fill();ctx.strokeStyle='#2a2f38';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x+5,y-6);ctx.lineTo(x+8,y-16);ctx.stroke();
  circ(ctx,x-3,y,2,Math.floor(t*3)%2?'#ff3b3b':'#5a1010');
}
function render2D(t){
  const k=view.s*view.dpr;
  ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,cv.width,cv.height);ctx.drawImage(bg,0,0);
  ctx.setTransform(k,0,0,k,0,0);
  for(const cu of CUBES)drawMonitor2(cu,t);
  drawZones2(t);
  const obs=G.obs.length?G.obs:(!G.started?[bossObs()]:[]);
  for(const o of obs)drawCone(o,o.kind==='boss'?(o.bi===ME?'255,178,30':'79,147,255'):o.kind==='chef'?'255,138,42':'255,70,70',o.kind==='boss'?.36:.24);
  for(const cu of CUBES)if(cu.emp&&cu.emp.prot.paroi)drawParoi(cu);
  for(const cu of CUBES)if(cu.emp&&cu.emp.prot.leurre&&!atDesk(cu.emp)&&cu.emp.state!=='back')avatar(cu.seat.x,cu.seat.y,11,'#c49a64',initials(cu.emp.name),{dash:true});
  if(G.placing)drawGhost();
  drawJammer(t);
  for(const r of G.rings){ctx.strokeStyle=`rgba(255,190,40,${1-r.r/r.max})`;ctx.lineWidth=4;ctx.beginPath();ctx.arc(r.x,r.y,r.r,0,TAU);ctx.stroke();}
  for(const c of G.cams)drawCam(c,t);
  if(G.assist)avatar(904,552,11,'#b48cff','AS');
  for(const e of G.emps){
    if(!e.cube)continue;let y=e.y;
    if(e.state==='toCoffee'||e.state==='back')y+=Math.sin(t*(e.hurry?24:15)+(e.ph||0))*1.2;
    avatar(e.x,y,11,e.shirt,initials(e.name),{ring:hoverE===e?'#1c8f7e':e.watched?'#ee8a1e':null,phones:e.prot.casque});
  }
  G.chefs.forEach(c=>avatar(c.x,c.y,12,'#6b2b3a','CH',{dir:c.a}));
  B.forEach((b,i)=>{
    avatar(b.x,b.y,14,i?'#2b2350':'#1f2d44',i===ME?'TOI':initials(NET.partner||'Associé'),{dir:b.a,ring:i===ME?'#ee8a1e':'#4f93ff'});
    const tk=G.busy[i],st=tk&&tk.d.steps[tk.step];
    if(st){const p=clamp(tk.prog/st.h,0,1);ctx.strokeStyle='rgba(0,0,0,.2)';ctx.lineWidth=4;ctx.beginPath();ctx.arc(b.x,b.y,22,0,TAU);ctx.stroke();
      ctx.strokeStyle='#2fbf6b';ctx.beginPath();ctx.arc(b.x,b.y,22,-Math.PI/2,-Math.PI/2+TAU*p);ctx.stroke();}
  });
}

// ---------- étiquettes HTML (les mêmes en 2D et en 3D) ----------
const LB=new Map();let LBF=0,uid=0;
function L(key,cls,html,x,y,h,dx=0,dy=0,style=''){
  let o=LB.get(key);
  if(!o){const el=document.createElement('div');labelsEl.appendChild(el);o={el,k:''};LB.set(key,o);}
  const k=cls+'|'+style+'|'+html;
  if(o.k!==k){o.el.innerHTML=`<div class="${cls}"${style?` style="${style}"`:''}>${html}</div>`;o.k=k;}
  o.f=LBF;const p=proj(x,y,h);
  if(!p.vis){o.el.style.display='none';return;}
  o.el.style.display='';o.el.style.transform=`translate3d(${(p.x+dx).toFixed(1)}px,${(p.y+dy).toFixed(1)}px,0)`;
}
function renderLabels(t){
  LBF++;
  const is3=EV()!=='2d'&&O3,fps=EV()==='fps'&&O3,see=(x,y)=>!fps||seenFPS(x,y);
  // pièces (pas en vue patron : on y est)
  if(!fps)for(const [z,x,dot,name] of [['L',330,'#d9776f','Open space A'],['R',980,'#8f72b5','Open space B']]){
    let n=0,wk=0;for(const e of G.emps)if(e.cube&&e.cube.zone===z){n++;if(e.state==='work')wk++;}
    L('room'+z,'tag',`<b><i class="dot" style="background:${dot}"></i>${name}</b><span>${wk} / ${n} au travail</span>`,x,442,0);
  }
  if(!fps){
    const brk=G.emps.filter(isAway).length;
    L('roomC','tag',`<b>Pause café</b><span>${brk?brk+' en pause':'personne'}</span>`,215,598,0);
    L('roomM','tag','<b>Salle de réunion</b>',640,752,0);
    L('roomB','tag','<b>Bureau du patron</b>',1150,500,0);
  }
  // employés : étiquette de poste, bulle d'activité ou jauge
  G.emps.forEach((e,i)=>{
    if(!e.cube||!e.name)return;
    const gear=ORDER.filter(k=>e.prot[k]).map(k=>ITEMS[k].ic).join('');
    if(!see(e.x,e.y)&&!see(e.cube.cx,e.cube.stripY))return;
    L('seat'+i,'seat'+(hoverE===e?' hov':''),`${esc(e.name)}${gear?`<i>${gear}</i>`:''}`,e.cube.cx,e.cube.stripY,0);
    const seated=seatedAt(e),h=seated?1.52:2.0;
    let ic=null,cls='bub';
    if(e.alertT>0){ic='❗';cls='bub alert';}else if(e.iconT>0)ic=e.icon;else if(e.state==='slack')ic=ACT_ICON[e.act];else if(isAway(e))ic='☕';else if(e.state==='back'&&e.hurry)ic='💦';
    if(ic)L('b'+i,cls,ic,e.x,e.y,is3?h:0,is3?0:15*view.s+2,is3?0:-2);
    else if(e.state==='work'&&e.fear>0){const w=Math.max(10,Math.round(e.fear*20)*5);L('b'+i,'fear',`<i style="width:${w}%;background:${e.fear>.5?'#2fbf6b':'#e8b000'}"></i>`,e.x,e.y,is3?h:0,is3?0:18*view.s+8,is3?-4:-8);}
  });
  // patrons, chefs, assistante
  B.forEach((b,i)=>{
    if(fps&&(i===ME||!see(b.x,b.y)))return;
    if(is3)L('who'+i,'who',i===ME?'TOI':esc(NET.partner||'Associé'),b.x,b.y,2.28,0,0,`background:${i===ME?'#ee8a1e':'#3a86ff'}`);
    const tk=G.busy[i],st=tk&&tk.d.steps[tk.step];
    if(st){const p=clamp(tk.prog/st.h,0,1),q=Math.round(p*20)*5;
      L('busy'+i,'busy',`<span class="pie" style="background:conic-gradient(#2fbf6b ${q*3.6}deg,var(--line) 0)"><span style="background:var(--panel);border-radius:50%;width:16px;height:16px;display:grid;place-items:center">${tk.d.ic}</span></span>${q} %`,b.x,b.y,is3?2.75:2.4);}
  });
  if(is3)G.chefs.forEach((c,i)=>{if(!see(c.x,c.y))return;L('chef'+i,'who','Chef',c.x,c.y,2.2,0,0,'background:#6b2b3a');if(c.brk>0)L('chefb'+i,'bub','📱',c.x,c.y,2.55);});
  else G.chefs.forEach((c,i)=>{if(c.brk>0)L('chefb'+i,'bub','📱',c.x,c.y,1.9);});
  if(G.assist&&see(904,552)){
    if(is3)L('asw','who','Assistante',904,552,1.75,0,0,'background:#8a5cf6');
    const tk=G.tasks.find(x=>x.d.assist);
    if(tk)L('asb','bub',tk.d.ic,904,552,is3?2.1:1.9);
  }
  // zones de tâches
  const byZone=tasksByZone();
  for(const z in byZone){
    const Z=ZONES[z];
    const html=byZone[z].map(tk=>`<div class="${G.assist&&tk.d.assist?'as':tk.left<10?'hot':''}"><span class="em">${tk.d.ic}</span>${Math.ceil(tk.left)} s</div>`).join('');
    if(is3)L('zone'+z,'zone-b',html,Z.x,Z.y,1.25);else L('zone'+z,'zone-b',html,Z.x,Z.y-Z.r,0,0,-4);
  }
  // achats des employés
  for(const p of G.pops){
    const e=p.e,I=ITEMS[p.k];if(!e.cube||!see(e.cube.cx,e.cube.seat.y))continue;p.id=p.id||++uid;
    const al=p.t>2.4?Math.max(0,1-(p.t-2.4)/.6):1;
    const html=`${thumbS('g_'+p.k,I.ic)}<div><small>🛒 NOUVEL ACHAT</small><b>${esc(e.name)} · ${I.n}</b></div>`;
    if(is3)L('pop'+p.id,'pop',html,e.cube.cx,e.cube.seat.y,2.45,0,0,`opacity:${al.toFixed(2)}`);
    else L('pop'+p.id,'pop',html,e.cube.cx,e.cube.seat.y+(e.cube.row===1?62:-66),0,0,0,`opacity:${al.toFixed(2)}`);
  }
  // textes flottants
  for(const f of G.floats){
    if(fps){const b=meB(),y0=f.y+22*f.t;if(!see(f.x,y0+34)||(b&&Math.hypot(f.x-b.x,y0+34-b.y)<70))continue;}
    f.id=f.id||++uid;const a=1-Math.max(0,(f.t-f.life*.6)/(f.life*.4)),st=`color:${f.col};opacity:${a.toFixed(2)}`;
    if(is3){const y0=f.y+22*f.t;L('f'+f.id,'flt',esc(f.txt),f.x,y0+34,2.15+f.t*.9,0,0,st);}
    else L('f'+f.id,'flt',esc(f.txt),f.x,f.y,0,0,0,st);
  }
  for(const [k,o] of LB){if(o.f!==LBF){if(/^(f|pop)\d/.test(k)){o.el.remove();LB.delete(k);}else o.el.style.display='none';}}
}
function render(t){
  setMapOpen(!!G.placing&&VIEW!=='2d'&&!!O3);
  if(EV()!=='2d'&&O3){
    if(EV()==='3d'&&mouse.in&&mouse.type==='mouse'&&!drag){const p=O3.pick(mouse.sx,mouse.sy);if(p){mouse.x=p.x;mouse.y=p.y;}}
    O3.frame(t,RS);
    if(EV()==='fps'){render2D(t);updFovMask();}
  }else render2D(t);
  renderLabels(t);
}
const RS={get fps(){return VIEW==='fps'?FPS:null;},get myObs(){const b=meB();return b?bossObs(b,ME):null;},get G(){return G;},B,get ME(){return ME;},evActive,atDesk,get hoverE(){return hoverE;},mouse,placeValid:(x,y)=>placeValid(x,y),bossObs:()=>bossObs()};

// ================= Interface =================
const thumbS=(id,ic)=>TH[id]?`<img src="${TH[id]}" alt="">`:`<span class="ph em">${ic}</span>`;
function toast(html,cls='',remote){
  if(NET.role==='host'&&!remote)NET.fx.push(['t',html,cls]);
  const d=document.createElement('div');d.className='toast'+(cls?' t-'+cls:'');d.innerHTML=`<span class="dot"></span><span>${fillWho(html)}</span>`;
  const Lg=$('#log');Lg.appendChild(d);while(Lg.children.length>3)Lg.firstChild.remove();
  setTimeout(()=>{d.classList.add('out');setTimeout(()=>d.remove(),450);},4500);
}
const seenToasts=new Set();
function toastOnce(key,html,cls){if(seenToasts.has(key))return;seenToasts.add(key);toast(html,cls);}
function hud(){
  setTxt($('#day'),`Jour ${G.day} / ${DAYS}`);setTxt($('#clock'),clock());
  const mo=$('#money');setTxt(mo,fmt(G.money));mo.classList.toggle('neg',G.money<0);setTxt($('#rate'),'+'+fmt(G.rate)+' / s');
  setTxt($('#pay'),fmt(payTotal()));
  const pr=G.hourT>1?G.hourWork/G.hourT:G.lastProd,pe=$('#prodPct');setTxt(pe,Math.round(pr*100)+' %');
  pe.className=pr<prodThr()?'bad':pr>=.7?'ok':'mid';
  setTxt($('#prodMin'),`(minimum ${Math.round(prodThr()*100)} %)`);
  setTxt($('#prod'),`${G.emps.filter(e=>e.state==='work').length} / ${G.emps.length}`);
  setTxt($('#catches'),String(G.catches));
  const q=quota(),pc=Math.min(1,G.dayCA/q);
  const cf=$('#caFill');cf.style.width=(pc*100)+'%';cf.style.background=pc>=1?'var(--good)':'var(--accent)';
  setTxt($('#caTxt'),`${fmt(G.dayCA)} / ${fmt(q)}`);
  const c=clamp(G.conf,0,100),cfl=$('#confFill');cfl.style.width=c+'%';cfl.style.background=c>60?'var(--good)':c>30?'var(--select)':'var(--danger)';
  setTxt($('#confTxt'),`${Math.round(c)} %`);
  setTxt($('#modePill'),`${M().ic} ${M().n}${G.duo?' · duo':''}`);
  const pb=$('#pauseBtn span');setTxt(pb,G.duo?'Aide':'Pause');
  // ce qui mérite l'attention, comme « 2 things to check »
  const w=[];
  const hot=G.tasks.filter(t=>t.left<10&&!(G.assist&&t.d.assist)).length;
  if(hot)w.push(`${hot} tâche${hot>1?'s':''} bientôt ratée${hot>1?'s':''}`);
  if(G.started&&G.hourT>3&&pr<prodThr())w.push('productivité trop basse');
  if(G.money<0)w.push('trésorerie à découvert');
  const wh=w.length?`<svg class="ic" style="width:16px;height:16px"><use href="#i-warn"/></svg>${w.join(' · ')}`:'';
  const sw=$('#statusWarn');if(sw.dataset.h!==wh){sw.innerHTML=wh;sw.dataset.h=wh;}
  setTxt($('#teamN'),String(G.emps.length));
  const fn=$('#feedN');setTxt(fn,G.feed.length?String(G.feed.length):'');fn.classList.toggle('hot',!!G.feedNew&&TAB!=='feed');
  renderBanners();
}
let lastBan='';
function renderBanners(){
  const lines=[];
  if(EV()==='fps'&&!FPS.locked&&G.started&&!G.over&&overlay.classList.contains('hidden'))lines.push(['#1c8f7e','🖱️ Clique dans la vue pour regarder avec la souris · ZQSD pour marcher · Échap libère la souris']);
  if(G.busy[ME])lines.push(['#b48cff','🤫 Tu es occupé : personne ne te voit… et ils le savent']);
  if(B.length>1&&G.busy[1-ME])lines.push(['#4f93ff',`📋 ${esc(NET.partner||'Ton associé')} est occupé(e) : un regard en moins`]);
  for(const ev of G.events)lines.push([ev.id==='ceo'?'#4fd38c':'#ff6b57',`${ev.txt} · <b>${Math.ceil(ev.left)} s</b>`]);
  const html=lines.map(([c,t])=>`<div class="banner"><span class="dot" style="background:${c}"></span><span>${t}</span></div>`).join('');
  if(html!==lastBan){evBan.innerHTML=html;lastBan=html;}
}
let lastTasks='';
function renderTasks(){
  const ds=G.ds||{done:0,miss:0};
  let html=`<div class="guide-h"><b>Tâches</b><span>${ds.done} faite${ds.done>1?'s':''} · ${ds.miss} ratée${ds.miss>1?'s':''}</span></div><div class="guide-bar"><i style="display:block;height:100%;border-radius:4px;background:var(--accent);width:${Math.min(100,G.dayT/DAY_LEN*100).toFixed(1)}%"></i></div>`;
  if(!G.tasks.length)html+=`<div class="empty">Aucune tâche pour l’instant : profites-en pour surveiller !</div>`;
  else html+='<ol>'+G.tasks.map(tk=>{
    const st=tk.d.steps[Math.min(tk.step,tk.d.steps.length-1)],z=ZONES[st.z],p=tk.left/tk.max,assist=G.assist&&tk.d.assist,doing=G.busy.includes(tk),mine=G.busy[ME]===tk;
    const cls=assist?'as':doing?'doing':tk.left<10?'hot':'';
    const col=assist?'var(--violet)':p>.5?'var(--good)':p>.25?'var(--select)':'var(--danger)';
    const sub=assist?`👩‍💼 Ton assistante s’en occupe (${Math.round(clamp(tk.aT/7,0,1)*100)} %)`:
      doing?`${mine?'En cours':esc(NET.partner||'Ton associé')+' s’en occupe'}… ${tk.prog.toFixed(1)} / ${st.h} s`:
      `→ ${z.n} · ${st.h} s sur place${tk.d.steps.length>1?` · étape ${tk.step+1}/${tk.d.steps.length}`:''} · +${fmt(taskReward(tk))}`;
    return `<li class="${cls}"><span class="em-ic em">${tk.d.ic}</span><div class="tk"><b>${tk.d.n}</b><p>${sub}</p><div class="bar"><i style="width:${((assist?clamp(tk.aT/7,0,1):p)*100).toFixed(1)}%;background:${col}"></i></div></div><span class="t">${Math.ceil(tk.left)} s</span></li>`;
  }).join('')+'</ol>';
  if(html!==lastTasks){$('#tasks').innerHTML=html;lastTasks=html;}
}
function stLabel(e){
  if(e.state==='work')return['w','💼 Travaille'];
  if(e.state==='slack')return['s',{game:'🎮 Joue en cachette',video:'📺 Regarde YouTube',phone:'📱 Sur son téléphone',sleep:'💤 Fait la sieste'}[e.act]];
  if(e.state==='back')return e.hurry?['w','💦 Retourne bosser en courant']:['s','🚶 Revient de la pause'];
  return['s','☕ Pause café'];
}
// onglets du panneau latéral (comme Layout / Seating / Moves)
let TAB='shop';
function setTab(t){
  TAB=t;document.querySelectorAll('#tabs button').forEach(b=>b.classList.toggle('on',b.dataset.tab===t));
  for(const k of ['shop','team','feed'])$('#pane-'+k).hidden=k!==t;
  lastFeed='';lastStats='';renderEmps();if(t==='feed')setTimeout(()=>{G.feedNew=0;},1800);
}
document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>{setTab(b.dataset.tab);b.blur();});
let lastEmp='',lastFeed='',lastStats='';
function renderEmps(){
  if(TAB==='team'){
    const wk=G.emps.filter(e=>e.state==='work').length,away=G.emps.filter(isAway).length,eq=G.emps.filter(e=>ORDER.some(k=>e.prot[k])).length;
    const sh=`<div><b>${wk}</b><span>au travail</span></div><div><b>${away}</b><span>en pause</span></div><div><b>${eq}</b><span>équipé${eq>1?'s':''}</span></div>`;
    if(sh!==lastStats){$('#teamStats').innerHTML=sh;lastStats=sh;}
    // lignes mises à jour sur place : le survol reste stable pendant que les chiffres bougent
    const box=$('#emps');
    while(box.children.length<G.emps.length){
      const r=document.createElement('button');r.className='person';r.dataset.i=box.children.length;
      r.innerHTML='<span class="avatar"></span><span class="person-t"><b><span class="nm"></span><small></small></b><span class="st"></span></span><span class="person-r"><span class="deskno" title="Économies"></span><span class="gear"></span></span>';
      box.appendChild(r);
    }
    while(box.children.length>G.emps.length)box.lastChild.remove();
    G.emps.forEach((e,i)=>{
      const r=box.children[i];r.hidden=!e.name;if(!e.name)return;
      const [cls,lab]=stLabel(e),av=r.querySelector('.avatar'),st=r.querySelector('.st');
      if(av.style.background!==e.shirt)av.style.background=e.shirt;setTxt(av,initials(e.name));
      setTxt(r.querySelector('.nm'),e.name);setTxt(r.querySelector('small'),e.trait.n);
      setTxt(st,lab);if(st.className!=='st '+cls)st.className='st '+cls;
      setTxt(r.querySelector('.deskno'),fmt(e.savings));setTxt(r.querySelector('.gear'),ORDER.filter(k=>e.prot[k]).map(k=>ITEMS[k].ic).join(''));
      r.classList.toggle('on',hoverE===e);
    });
  }
  if(TAB==='feed'){
    const fh=G.feed.length?G.feed.map((f,i)=>`<li class="${i===0&&G.feedNew?'new':''}">${thumbS('g_'+f.k,ITEMS[f.k].ic)}<div><b>${esc(f.name)}</b> ${ITEMS[f.k].buy}<small>${f.when} · ${fmt(f.p)} · ${ITEMS[f.k].vs}</small></div></li>`).join('')
      :'<li class="empty">Aucun achat pour l’instant. Attrape-les et ils s’équiperont…</li>';
    if(fh!==lastFeed){$('#feed').innerHTML=fh;lastFeed=fh;}
  }
}
// survol d'un employé : dans la liste ou sur la maquette
let hoverE=null,panelHover=null;const tip=$('#tip');
$('#emps').addEventListener('mouseover',ev=>{const b=ev.target.closest('.person');panelHover=b?G.emps[+b.dataset.i]||null:null;});
$('#emps').addEventListener('mouseleave',()=>{panelHover=null;});
const _hp={x:0,y:0,vis:true};
function findHover(){
  if(!mouse.in||mouse.type!=='mouse'||G.placing||drag)return null;
  if(EV()!=='2d'&&O3){
    let best=null,bd=EV()==='fps'?46:30;
    for(const e of G.emps){if(!e.cube||(EV()==='fps'&&!seenFPS(e.x,e.y)))continue;const p=O3.project(e.x,e.y,seatedAt(e)?1.05:1.15,_hp);const d=Math.hypot(p.x-mouse.sx,p.y-mouse.sy);if(d<bd){bd=d;best=e;}}
    if(best)return best;
  }else{
    let best=null,bd=18;
    for(const e of G.emps){const d=Math.hypot(e.x-mouse.x,e.y-mouse.y);if(d<bd){bd=d;best=e;}}
    if(best)return best;
  }
  if(EV()==='fps')for(const c of CUBES)if(c.emp&&seenFPS(c.cx,c.stripY)&&mouse.x>=c.area.x&&mouse.x<=c.area.x+c.area.w&&mouse.y>=c.area.y&&mouse.y<=c.area.y+c.area.h)return c.emp;
  if(EV()!=='fps')for(const c of CUBES)if(c.emp&&mouse.x>=c.area.x&&mouse.x<=c.area.x+c.area.w&&mouse.y>=c.area.y&&mouse.y<=c.area.y+c.area.h)return c.emp;
  return null;
}
let lastTip='';
function updTip(){
  hoverE=panelHover||findHover();
  if(!hoverE||!hoverE.name){tip.hidden=true;lastTip='';return;}
  const e=hoverE,[cls,lab]=stLabel(e),c=e.caught,tot=e.caughtTot!==undefined?e.caughtTot:(c.boss+c.chef+c.camera+c.soft+c.shout+c.absence);
  const items=ORDER.filter(k=>e.prot[k]).map(k=>`<div>${thumbS('g_'+k,ITEMS[k].ic)}<span><b>${ITEMS[k].n}</b><small>${ITEMS[k].d}</small></span></div>`).join('')||'<div class="none">Aucun équipement… pour l’instant.</div>';
  const zone=e.cube?(e.cube.zone==='L'?'Open space A':'Open space B'):'';
  const html=`<div class="insp-h"><span class="avatar" style="background:${e.shirt}">${initials(e.name)}</span><div><h3>${esc(e.name)}</h3><small>${e.trait.n} · ${zone}</small></div></div>
  <div class="insp-b"><div class="state ${cls}">${lab}</div><div class="meta">Économies <b>${fmt(e.savings)}</b> · pris <b>${tot}</b> fois</div><div class="gear-list">${items}</div></div>`;
  if(html!==lastTip){tip.innerHTML=html;lastTip=html;}
  tip.hidden=false;
}
const overlay=$('#overlay'),card=$('#card');
function showOverlay(html){if(document.pointerLockElement)document.exitPointerLock();card.innerHTML=html;overlay.classList.remove('hidden');card.scrollTop=0;}
function hideOverlay(){overlay.classList.add('hidden');}
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtPts=n=>String(Math.round(n||0)).replace(/\B(?=(\d{3})+(?!\d))/g,'’')+' pts';
const r1=v=>Math.round(v*10)/10,r2=v=>Math.round(v*100)/100;
function rulesHTML(){
  const m=M(),tp=Math.round(20*m.pen),qp=Math.round(45*m.pen);
  return `  <h2>Comment jouer</h2>
  <ul>
    <li>Déplace-toi avec <kbd>ZQSD</kbd> / <kbd>WASD</kbd> ou les <kbd>flèches</kbd>, ton regard suit la souris. ${EDITION==='fps'?'<kbd>Z</kbd> avance là où tu regardes, <kbd>Q</kbd> / <kbd>D</kbd> font un pas de côté.':'Dans la maquette 3D, « haut » veut dire « vers le fond de la vue ».'} <kbd>Espace</kbd> : coup de gueule (les murs bloquent la vue, pas la voix).</li>
    <li>Un employé dans ton champ de vision se met au travail. <b>Prends-le en flagrant délit</b> et il bossera plus longtemps (la jauge au-dessus de sa tête)… mais ses voisins se passent le mot 🤫. Une <b>chaise vide</b> repérée le fait revenir de sa pause.</li>
    <li>Quand il travaille, il rapporte : <b>70 % pour toi, 30 % pour lui</b>. En plus, tu payes un <b>salaire fixe chaque heure</b> (${fmt(payRate())} par tête, augmenté chaque jour, ×3 pour un chef), qu’il bosse ou non. Avec tout ça, il s’équipe contre toi.</li>
    <li>👥 <b>En duo</b> : deux patrons dans le même bureau, chacun sur son PC. Objectifs ×1,6, tâches plus fréquentes, et la partie ne se met jamais en pause.</li>
    <li>📋 Des <b>tâches</b> tombent sans arrêt (appels, réunions, imprimante…) : va les faire sur place. Pendant ce temps tu ne surveilles personne… et ils le savent.</li>
    <li>Chaque jour (9h → 18h), atteins le <b>chiffre demandé</b>. Tâche ratée −${tp} %, objectif raté −${qp} %, découvert en fin de journée −${Math.round(20*m.pen)} %, productivité trop basse sur une heure −${Math.round(3*m.pen)} % (minimum 25 %, puis +4 points par jour). À 0 % de confiance, tu es viré.</li>
    ${EDITION==='fps'?`<li>👁️ <b>Tu vois par les yeux du patron</b> : clique dans la vue pour regarder avec la souris, <kbd>A</kbd> / <kbd>E</kbd> (<kbd>Q</kbd> / <kbd>E</kbd> en QWERTY) pour tourner au clavier, <kbd>Échap</kbd> pour libérer la souris. Seul le centre de l’écran est surveillé (les côtés assombris ne comptent pas, le Grand angle les éclaircit) et les murs montent jusqu’au plafond. Le plan en bas à gauche te sert de mini-carte.</li>`
    :`<li>Vue : <kbd>3</kbd> maquette 3D, <kbd>2</kbd> plan. Clic droit + glisser pour tourner la maquette, molette pour zoomer (la vue suit alors ton patron).</li>`}
  </ul>
  <h2>La course à l’armement</h2>
  <div class="vs">
    <div class="hd">Toi</div><span></span><div class="hd">Tes employés</div>
    <div class="a">📹 Caméra</div><span>→</span><div class="b">🧱 Paroi autour du bureau</div>
    <div class="a">👔 Chef adjoint · 👀 toi</div><span>→</span><div class="b">🪞 Rétroviseur (se remet au travail juste avant d’être vu, jamais pris)</div>
    <div class="a">🖥️ Logiciel espion</div><span>→</span><div class="b">🛡️ Protection d’écran</div>
    <div class="a">📣 Coup de gueule</div><span>→</span><div class="b">🎧 Casque anti-bruit</div>
    <div class="a">👀 Repérer les chaises vides</div><span>→</span><div class="b">🧍 Leurre en carton (dès le jour 2)</div>
    <div class="a">📡 Brouilleur</div><span>←</span><div class="b">📲 Groupe WhatsApp « Le boss arrive » (dès le jour 2)</div>
    <div class="a">🔍 Fouille · 🔨 Open space</div><span>→</span><div class="b">Confisqués et interdits 60 s… puis ils rachètent</div>
  </div>`;
}
function modesHTML(){return Object.entries(MODES).map(([k,x])=>`<button class="mode${G.mode===k?' sel':''}" data-m="${k}"><b><span class="em">${x.ic}</span>${x.n}</b><small>${x.desc}</small></button>`).join('');}
function bindModes(cb){card.querySelectorAll('.mode').forEach(b=>b.onclick=()=>{G.mode=b.dataset.m;cb();});}

// ---------- Serveur (Supabase) ----------
const CFG=window.PATRON_CONFIG||{};
const API=(()=>{
  if(window.__mockApi)return Object.assign({online:true},window.__mockApi);
  let sb=null;
  try{if(CFG.supabaseUrl&&CFG.supabaseKey&&window.supabase)sb=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseKey,{auth:{persistSession:false,autoRefreshToken:false}});}catch(e){console.error(e);}
  const rpc=async(fn,args)=>{const {data,error}=await sb.rpc(fn,args);if(error)throw new Error(error.message||error.code||'erreur');return data;};
  return {online:!!sb,sb,
    register:(p,w)=>rpc('patron_register',{p_pseudo:p,p_password:w}),
    login:(p,w)=>rpc('patron_login',{p_pseudo:p,p_password:w}),
    me:t=>rpc('patron_me',{p_token:t}),
    logout:t=>rpc('patron_logout',{p_token:t}),
    submit:(t,mode,score,days,won,partner)=>rpc('patron_submit_score',{p_token:t,p_mode:mode,p_score:score,p_days:days,p_won:won,p_partner:partner||null}),
    board:mode=>rpc('patron_leaderboard',{p_mode:mode,p_limit:50}),
  };
})();
const ACC={token:null,pseudo:null};
function loadAcc(){try{const j=JSON.parse(localStorage.getItem('patron.session')||'null');if(j&&j.token){ACC.token=j.token;ACC.pseudo=j.pseudo;}}catch(_){}}
function saveAcc(){try{if(ACC.token)localStorage.setItem('patron.session',JSON.stringify({token:ACC.token,pseudo:ACC.pseudo}));else localStorage.removeItem('patron.session');}catch(_){}}
const ERR={PSEUDO_INVALIDE:'Identifiant invalide : 3 à 16 caractères, sans < > & ".',MDP_INVALIDE:'Mot de passe : au moins 4 caractères.',PSEUDO_PRIS:'Cet identifiant est déjà pris.',
  IDENTIFIANTS_INCORRECTS:'Identifiant ou mot de passe incorrect.',SESSION_EXPIREE:'Ta session a expiré : reconnecte-toi.',TROP_RAPIDE:'Un score vient déjà d’être envoyé il y a quelques secondes.'};
function errMsg(e){const m=String((e&&e.message)||e||'');for(const k in ERR)if(m.includes(k))return ERR[k];return 'Problème de connexion au serveur ('+m.slice(0,90)+').';}
function updAcct(){
  const el=$('#acct');
  el.innerHTML=ACC.pseudo?`<span class="avatar" style="background:var(--accent)">${initials(ACC.pseudo)}</span><b>${esc(ACC.pseudo)}</b>${G.duo&&NET.partner?`<span>avec ${esc(NET.partner)}</span>`:''}`:(API.online?'<span class="mut">Invité</span>':'');
  $('#lbBtn').style.display=API.online?'':'none';
}
// le texte des messages s'adapte à celui qui les lit : {S0} = « Tu as » ou « Kevin a »
const bossName=i=>i===ME?(ACC.pseudo||'Toi'):(NET.partner||'Ton associé');
function fillWho(h){return String(h).replace(/\{S(\d)\}/g,(_,i)=>+i===ME?'Tu as':esc(bossName(+i))+' a');}

// ---------- Connexion ----------
let loginTab='login';
function showLogin(msg){
  showOverlay(`<h1>L'Œil du <span>Patron</span></h1>
  <p class="sub">Connecte-toi pour enregistrer tes scores et jouer en duo avec tes amis.</p>
  <div class="tabs"><button class="tab ${loginTab==='login'?'sel':''}" data-t="login">Se connecter</button><button class="tab ${loginTab==='reg'?'sel':''}" data-t="reg">Créer un compte</button></div>
  <form id="authForm" class="auth" autocomplete="on">
    <label>Identifiant<input id="fPseudo" name="username" autocomplete="username" maxlength="16" required placeholder="ton pseudo"></label>
    <label>Mot de passe<input id="fPass" name="password" type="password" autocomplete="${loginTab==='reg'?'new-password':'current-password'}" maxlength="72" required></label>
    ${loginTab==='reg'?'<label>Confirme le mot de passe<input id="fPass2" type="password" autocomplete="new-password" maxlength="72" required></label><p class="hint">3 à 16 caractères pour l’identifiant, 4 minimum pour le mot de passe. Il est chiffré sur le serveur, mais n’utilise pas un mot de passe important : c’est un jeu entre amis.</p>':''}
    <div class="err" id="authErr">${msg?esc(msg):''}</div>
    <div class="row2"><button class="btn primary big" type="submit" id="authBtn">${loginTab==='reg'?'Créer mon compte':'Se connecter'}</button><button class="btn soft big" type="button" id="guestBtn">Jouer sans compte</button></div>
  </form>`);
  card.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{loginTab=b.dataset.t;showLogin();});
  $('#guestBtn').onclick=()=>{ACC.token=null;ACC.pseudo=null;updAcct();showMenu();};
  $('#authForm').onsubmit=async ev=>{
    ev.preventDefault();
    const p=$('#fPseudo').value.trim(),w=$('#fPass').value,err=$('#authErr');
    if(loginTab==='reg'&&w!==$('#fPass2').value){err.textContent='Les deux mots de passe ne sont pas identiques.';return;}
    const btn=$('#authBtn');btn.disabled=true;err.textContent='';
    try{const r=await(loginTab==='reg'?API.register(p,w):API.login(p,w));ACC.token=r.token;ACC.pseudo=r.pseudo;saveAcc();updAcct();showMenu();}
    catch(e){err.textContent=errMsg(e);btn.disabled=false;}
  };
  setTimeout(()=>{const f=$('#fPseudo');if(f)f.focus();},60);
}

// ---------- Menu principal ----------
function showMenu(){
  G.paused=true;keys.clear();
  const online=API.online,logged=!!ACC.token;
  showOverlay(`<h1>L'Œil du <span>Patron</span>${EDITION==='fps'?' · V2':''}</h1>
  <p class="sub">${logged?`Salut <b>${esc(ACC.pseudo)}</b> ! `:''}${EDITION==='fps'?'Cette fois, tu vois le bureau par les yeux du patron : ce que tu regardes, tu le surveilles. Dès que tu tournes le dos, tes employés glandent.':'Tu es le patron de cette maquette de bureau. Dès que tu tournes le dos, tes employés glandent.'} Tiens 5 journées pour entrer en bourse.</p>
  <div class="three">
    <div><svg class="ic"><use href="#i-eye"/></svg><b>Surveille</b>Un employé dans ton champ de vision se remet au travail. Pris en flagrant délit, il bosse plus longtemps.</div>
    <div><svg class="ic"><use href="#i-target"/></svg><b>Fais tes tâches</b>Appels, réunions, imprimante : pendant que tu y es, plus personne ne te surveille.</div>
    <div><svg class="ic"><use href="#i-swap"/></svg><b>Course à l’armement</b>Caméras, chefs, logiciel espion… Avec leur part, eux s’achètent parois, leurres et rétroviseurs.</div>
  </div>
  <h2>Difficulté</h2><div class="modes-g">${modesHTML()}</div>
  <div class="menu2">
    <div class="box"><h3><svg class="ic"><use href="#i-solo"/></svg>Solo</h3><p>Objectif du jour 1 : <b>${fmt(Math.round(QUOTAS[0]*M().q/50)*50)}</b>.</p><button class="btn primary big" id="goBtn"><svg class="ic"><use href="#i-play"/></svg>Jouer en solo</button></div>
    <div class="box"><h3><svg class="ic"><use href="#i-users"/></svg>Duo en ligne</h3><p>Deux patrons dans le même bureau, chacun sur son PC. Objectifs ×1,6.</p>
      ${online&&logged?`<button class="btn primary big" id="hostBtn">Créer une partie</button><div class="row2"><input id="codeIn" maxlength="4" placeholder="CODE" autocomplete="off" spellcheck="false"><button class="btn soft big" id="joinBtn">Rejoindre</button></div>`
        :`<p class="hint">${online?'Connecte-toi pour jouer en duo.':'Indisponible : le serveur n’est pas encore configuré.'}</p>`}
      <div class="err" id="duoErr"></div></div>
  </div>
  ${!logged&&online?'<p class="hint">Tu joues sans compte : ton score ne sera pas enregistré au classement.</p>':''}
  <details class="rules"><summary>Comment jouer</summary>${rulesHTML()}</details>
  <div class="cta">${online?'<button class="btn ghost first" id="lbBtn2"><svg class="ic"><use href="#i-trophy"/></svg>Classement</button>':''}${EDITION==='fps'?'<a class="btn ghost" href="../"><svg class="ic"><use href="#i-cube"/></svg>Version vue du dessus</a>':'<a class="btn ghost" href="v2/"><svg class="ic"><use href="#i-eye"/></svg>V2 : vue du patron</a>'}${logged?'<button class="btn ghost" id="logoutBtn">Se déconnecter</button>':(online?'<button class="btn ghost" id="loginBtn">Se connecter / créer un compte</button>':'')}</div>`);
  bindModes(showMenu);
  $('#goBtn').onclick=startSolo;
  const hb=$('#hostBtn');if(hb)hb.onclick=hostGame;
  const jb=$('#joinBtn');if(jb){jb.onclick=()=>joinGame($('#codeIn').value);$('#codeIn').onkeydown=e=>{if(e.key==='Enter')joinGame($('#codeIn').value);};}
  const lb=$('#lbBtn2');if(lb)lb.onclick=()=>showBoard(G.mode,showMenu);
  const lo=$('#logoutBtn');if(lo)lo.onclick=()=>{const t=ACC.token;ACC.token=null;ACC.pseudo=null;saveAcc();updAcct();if(t)API.logout(t).catch(()=>{});showLogin();};
  const li=$('#loginBtn');if(li)li.onclick=()=>showLogin();
}
function startSolo(){
  hideOverlay();G.paused=false;G.started=true;last=performance.now();updAcct();
  toast(`☀️ Jour 1 — 9h00. Mode ${M().n}. Tes employés glandent déjà… Objectif : ${fmt(quota())}`);
}
function showHelp(){
  if(!G.started||G.over)return;
  const solo=!G.duo;if(solo)G.paused=true;keys.clear();
  showOverlay(`<h1>${solo?'⏸️ Pause':'❔ Aide'}</h1>${solo?'':'<p class="sub">En duo, la partie continue pendant que tu lis !</p>'}${rulesHTML()}
  <div class="cta"><button class="btn" id="resumeBtn">Reprendre</button>${API.online?'<button class="btn ghost" id="helpLb">🏆 Classement</button>':''}<button class="btn ghost" id="quitBtn">Quitter la partie</button></div>`);
  $('#resumeBtn').onclick=()=>{hideOverlay();if(solo){G.paused=false;last=performance.now();}};
  const lb=$('#helpLb');if(lb)lb.onclick=()=>showBoard(scoreMode(),showHelp);
  $('#quitBtn').onclick=()=>location.reload();
}
$('#helpBtn').onclick=()=>{$('#helpBtn').blur();if(G.started&&!G.over)showHelp();};
$('#lbBtn').onclick=()=>{
  $('#lbBtn').blur();
  if(!G.started)return showBoard(G.mode,showMenu);
  if(G.over)return showBoard(scoreMode(),()=>showEnd(NET.lastEnd));
  if(!G.duo)G.paused=true;
  showBoard(scoreMode(),()=>{hideOverlay();if(!G.duo){G.paused=false;last=performance.now();}});
};

// ---------- Classement ----------
const LB_MODES=['normal','hard','night','duo_normal','duo_hard','duo_night'];
let lbTok=0;
async function showBoard(mode,back){
  const tok=++lbTok;
  const tabs=LB_MODES.map(m=>`<button class="tab ${m===mode?'sel':''}" data-m="${m}">${m.startsWith('duo_')?'👥':'👤'} ${MODES[m.replace('duo_','')].n}</button>`).join('');
  showOverlay(`<h1>🏆 Classement</h1><p class="sub">Le meilleur score de chaque joueur, par difficulté. 👤 solo · 👥 duo.</p>
  <div class="tabs lbt">${tabs}</div><div id="lbBody"><p class="sub">Chargement…</p></div>
  <p class="hint">Score = chiffre d’affaires total + 2’000 par objectif du jour atteint + confiance × 100 en cas de victoire.</p>
  <div class="cta"><button class="btn" id="lbBack">Retour</button><button class="btn ghost" id="lbRefresh">Actualiser</button></div>`);
  card.querySelectorAll('.lbt .tab').forEach(b=>b.onclick=()=>showBoard(b.dataset.m,back));
  $('#lbBack').onclick=()=>back();
  $('#lbRefresh').onclick=()=>showBoard(mode,back);
  const body=()=>tok===lbTok?$('#lbBody'):null;
  if(!API.online){body().innerHTML='<p class="sub">Classement indisponible : le serveur n’est pas encore configuré.</p>';return;}
  try{
    const rows=await API.board(mode);const b=body();if(!b)return;
    if(!rows||!rows.length){b.innerHTML='<p class="sub">Personne n’a encore de score ici. À toi de jouer !</p>';return;}
    b.innerHTML=`<div class="table-wrap"><table class="lb"><thead><tr><th>#</th><th>Joueur</th><th class="r">Score</th><th>Jours</th><th class="r">Parties</th><th>Date</th></tr></thead><tbody>${rows.map(r=>{
      const me=ACC.pseudo&&String(r.pseudo).toLowerCase()===ACC.pseudo.toLowerCase(),rk=+r.rank;
      return `<tr class="${me?'me':''}"><td>${rk===1?'🥇':rk===2?'🥈':rk===3?'🥉':rk}</td><td><b>${esc(r.pseudo)}</b>${r.partner?` <span class="mut">avec ${esc(r.partner)}</span>`:''}${me?' <span class="mut">(toi)</span>':''}</td><td class="r">${fmtPts(r.score)}</td><td>${r.won?'🏆 5/5':`${r.days}/5`}</td><td class="r">${r.games}</td><td class="mut">${new Date(r.played_at).toLocaleDateString('fr-CH',{day:'2-digit',month:'2-digit'})}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }catch(e){const b=body();if(b)b.innerHTML=`<p class="err">${esc(errMsg(e))}</p>`;}
}

// ---------- Duo en ligne ----------
const NET={role:null,code:'',ch:null,partner:'',fx:[],snapT:0,posT:0,peers:[],started:false,ended:false,lastPeerT:0,lastSnapAt:0,lastGuestMsg:0,roN:-1,roT:0,feedKey:'',ovDay:0,lastEnd:null,joinT:0};
function netSend(m){try{if(NET.ch)NET.ch.send(m);}catch(e){console.error(e);}}
function openChan(code,role){
  const pres={pseudo:ACC.pseudo,role,id:Math.random().toString(36).slice(2,9)};
  const onMsg=m=>{try{onNet(m);}catch(e){console.error(e);}};
  const onPeers=list=>{NET.peers=(list||[]).filter(x=>x&&x.id!==pres.id);onPeersChange();};
  if(window.__mockNet)return window.__mockNet.open(code,onMsg,onPeers,pres);
  const ch=API.sb.channel('patron-duo-'+code,{config:{broadcast:{self:false},presence:{key:pres.id}}});
  ch.on('broadcast',{event:'m'},({payload})=>onMsg(payload));
  ch.on('presence',{event:'sync'},()=>{const st=ch.presenceState();onPeers(Object.values(st).flat());});
  ch.subscribe(async st=>{
    if(st==='SUBSCRIBED'){try{await ch.track(pres);}catch(e){console.error(e);}}
    else if(st==='CHANNEL_ERROR'||st==='TIMED_OUT'){if(!NET.started)renderLobby('Connexion au salon impossible ('+st+'). Réessaie dans un instant.');}
  });
  return {send:m=>ch.send({type:'broadcast',event:'m',payload:m}),leave:()=>{try{API.sb.removeChannel(ch);}catch(_){}}};
}
function randCode(){const A='ABCDEFGHJKLMNPQRSTUVWXYZ';let c='';for(let i=0;i<4;i++)c+=A[(Math.random()*A.length)|0];return c;}
function hostGame(){NET.role='host';NET.code=randCode();NET.peers=[];NET.ch=openChan(NET.code,'host');renderLobby();}
function joinGame(code){
  code=String(code||'').toUpperCase().replace(/[^A-Z]/g,'');
  if(code.length!==4){const e=$('#duoErr');if(e)e.textContent='Le code fait 4 lettres.';return;}
  NET.role='guest';NET.code=code;NET.peers=[];NET.ch=openChan(code,'guest');renderLobby();
  clearTimeout(NET.joinT);
  NET.joinT=setTimeout(()=>{if(!NET.started&&NET.role==='guest'&&!NET.peers.some(x=>x.role==='host'))renderLobby('Aucune partie trouvée avec ce code. Vérifie-le avec ton associé.');},9000);
}
function leaveLobby(){if(NET.ch)NET.ch.leave();clearTimeout(NET.joinT);Object.assign(NET,{role:null,ch:null,code:'',peers:[],partner:''});showMenu();}
function renderLobby(msg){
  if(NET.started||!NET.role)return;
  const host=NET.role==='host',other=NET.peers.find(x=>x.role===(host?'guest':'host'));
  const extra=NET.peers.filter(x=>x.role==='guest').length>1&&host;
  showOverlay(`<h1>👥 Partie en duo</h1>
  ${host?`<p class="sub">Donne ce code à ton associé, il le tape dans « Rejoindre » :</p><div class="code">${NET.code}</div>`:`<p class="sub">Salon <b>${esc(NET.code)}</b></p>`}
  <div class="players"><div>👤 <b>${esc(ACC.pseudo)}</b> <span class="mut">(toi · ${host?'hôte':'invité'})</span></div>${other?`<div>👤 <b>${esc(other.pseudo)}</b> <span class="mut">(${host?'invité':'hôte'})</span> ✅</div>`:`<div class="mut">⏳ ${host?'En attente de ton associé…':'Recherche de l’hôte…'}</div>`}</div>
  ${extra?'<p class="hint">Plus de deux joueurs dans le salon : seul le premier invité jouera.</p>':''}
  ${host?`<h2>Difficulté</h2><div class="modes-g">${modesHTML()}</div><p class="hint">Objectif du jour 1 en duo : ${fmt(Math.round(QUOTAS[0]*M().q*1.6/50)*50)}</p>`
    :(other?`<p class="sub">⏳ En attente que <b>${esc(other.pseudo)}</b> choisisse la difficulté et lance la partie…</p>`:'')}
  <div class="err">${msg?esc(msg):''}</div>
  <div class="cta">${host?`<button class="btn" id="startDuo" ${other?'':'disabled'}>Lancer la partie</button>`:''}<button class="btn ghost" id="leaveBtn">Quitter le salon</button></div>`);
  if(host){bindModes(()=>renderLobby(msg));const sd=$('#startDuo');if(sd&&other)sd.onclick=()=>startDuoHost(other.pseudo);}
  $('#leaveBtn').onclick=leaveLobby;
}
function onPeersChange(){
  const other=NET.peers.find(x=>x.role===(NET.role==='host'?'guest':'host'));
  if(other)NET.lastPeerT=performance.now();
  if(!NET.started){if(NET.role)renderLobby();return;}
}
function startDuoHost(partner){
  NET.partner=partner;NET.started=true;G.duo=true;
  B[1]={x:680,y:340,a:-Math.PI/2,r:14,cd:0};
  startDay();
  hideOverlay();G.started=true;G.paused=false;last=performance.now();updAcct();
  NET.lastPeerT=performance.now();
  netSend({k:'start',mode:G.mode,host:ACC.pseudo,guest:partner});
  toast(`☀️ Jour 1 — 9h00. Duo avec <b>${esc(partner)}</b>. Objectif : ${fmt(quota())}`);
  sendSnap(true);
}
function startDuoGuest(m){
  if(NET.started)return;
  clearTimeout(NET.joinT);
  NET.started=true;G.duo=true;G.mode=m.mode;NET.partner=m.host||'Hôte';ME=1;
  B[1]={x:680,y:340,a:-Math.PI/2,r:14,cd:0};
  G.emps.length=0;for(const c of CUBES){c.emp=null;c.wallA=0;}G.chefs=[];G.cams=[];G.tasks=[];G.feed=[];rebuild();
  hideOverlay();G.started=true;G.paused=false;last=performance.now();updAcct();
  NET.lastSnapAt=NET.lastPeerT=performance.now();
}
function onNet(m){
  if(!m||!m.k)return;
  if(NET.role==='host'){
    if(!NET.started)return;
    NET.lastGuestMsg=performance.now();
    const b=B[1];
    if(m.k==='pos'){if(b&&isFinite(m.x)&&isFinite(m.y)){b.x=clamp(+m.x,0,W);b.y=clamp(+m.y,0,H);b.a=+m.a||0;}}
    else if(m.k==='shout')shout(1);
    else if(m.k==='buy'){
      const it=SHOP.find(x=>x.id===m.id);if(!it||it.id==='cam')return;
      const before=G.lv[it.id]||0;buy(it,true);
      if((G.lv[it.id]||0)>before)toast(`🛒 {S1} acheté : ${it.ic} ${it.n}`,'good');
    }else if(m.k==='cam'){
      const it=SHOP.find(x=>x.id==='cam'),l=G.lv.cam||0;
      if(!G.paused&&l<it.max&&G.money>=it.p(l)&&placeValid(+m.x,+m.y)){G.money-=it.p(l);G.lv.cam=l+1;addCam(+m.x,+m.y,+m.a||0);toast('📹 {S1} installé une caméra','good');}
    }
  }else if(NET.role==='guest'){
    if(m.k==='start')startDuoGuest(m);
    else if(m.k==='snap'){if(!NET.started)startDuoGuest(m);if(!NET.ended)applySnap(m);}
    else if(!NET.started)return;
    else if(m.k==='ov'){G.paused=true;keys.clear();NET.ovDay=G.day;if(G.placing)cancelPlacement();showOverlay(m.html);}
    else if(m.k==='hide'){if(!G.over){hideOverlay();G.paused=false;NET.ovDay=0;last=performance.now();}}
    else if(m.k==='reset'){const b=B[1];if(b){b.x=m.x;b.y=m.y;b.a=m.a;}}
    else if(m.k==='end'){if(!NET.ended){NET.ended=true;showEnd(m);}}
  }
}
const ST=['work','slack','toCoffee','coffee','back'],AC=['game','video','phone','sleep'];
const protBits=e=>ORDER.reduce((b,k,i)=>b|(e.prot[k]?1<<i:0),0);
function sendSnap(force){
  if(NET.role!=='host'||!NET.started)return;
  const ro=force||G.emps.length!==NET.roN||G.t-NET.roT>3;
  if(ro){NET.roN=G.emps.length;NET.roT=G.t;}
  const fk=G.feed.length+'|'+(G.feed[0]?G.feed[0].when+G.feed[0].name+G.feed[0].k:'');
  const feed=(fk!==NET.feedKey||ro)?G.feed:undefined;NET.feedKey=fk;
  netSend({k:'snap',mode:G.mode,host:ACC.pseudo,day:G.day,dayT:r2(G.dayT),ca:Math.round(G.dayCA),conf:r1(G.conf),money:Math.round(G.money),total:Math.round(G.total),rate:Math.round(G.rate),
    hw:[r2(G.hourT),r2(G.hourWork)],lp:r2(G.lastProd),lv:G.lv,soft:G.soft,jam:G.jammer,as:G.assist,mega:G.mega,sf:r2(G.scanFlash),
    b0:[r1(B[0].x),r1(B[0].y),r2(B[0].a)],cd:B.map(b=>r1(b.cd||0)),
    ro:ro?G.emps.map(e=>[e.name,e.trait.n,e.shirt,e.skin,e.hair,r2(e.ph)]):undefined,
    e:G.emps.map(e=>[CUBES.indexOf(e.cube),r1(e.x),r1(e.y),r2(e.a),ST.indexOf(e.state),AC.indexOf(e.act),r2(e.fear),protBits(e),r1(e.alertT),e.iconT>0?e.icon:'',r1(e.iconT),Math.round(e.savings),e.watched?1:0,e.hurry?1:0,Object.values(e.caught).reduce((a,v)=>a+v,0)]),
    ch:G.chefs.map(c=>[r1(c.x),r1(c.y),r2(c.a),c.brk>0?1:0]),cm:G.cams.map(c=>[r1(c.x),r1(c.y),r2(c.a)]),
    tk:G.tasks.map(t=>[t.d.id,t.step,r2(t.prog),r1(t.left),r1(t.max),r2(t.aT)]),bz:G.busy.map(t=>t?G.tasks.indexOf(t):-1),
    ev:G.events.map(e=>[e.id,r1(e.left),e.txt]),ban:[r1(G.ban.paroi),r1(G.ban.gadget)],feed,fx:NET.fx.splice(0)});
}
function applySnap(m){
  NET.lastSnapAt=performance.now();
  Object.assign(G,{day:m.day,dayT:m.dayT,dayCA:m.ca,conf:m.conf,money:m.money,total:m.total,rate:m.rate,soft:m.soft,jammer:m.jam,assist:m.as,mega:m.mega,scanFlash:m.sf,lastProd:m.lp,hourT:m.hw[0],hourWork:m.hw[1]});
  G.lv=m.lv||{};G.ban={paroi:m.ban[0],gadget:m.ban[1]};if(m.mode)G.mode=m.mode;
  if(G.paused&&NET.ovDay&&m.day>NET.ovDay&&!G.over){hideOverlay();G.paused=false;NET.ovDay=0;last=performance.now();}
  const b0=B[0];b0.tx=m.b0[0];b0.ty=m.b0[1];b0.a=m.b0[2];b0.cd=m.cd[0]||0;if(B[1])B[1].cd=m.cd[1]||0;
  if(m.ro)m.ro.forEach((r,i)=>{
    let e=G.emps[i];
    if(!e)e=G.emps[i]={caught:{},prot:{},x:0,y:0,a:0,fear:0,state:'slack',act:'phone',icon:'',iconT:0,alertT:0,savings:0,cube:null};
    Object.assign(e,{name:r[0],trait:{n:r[1]},shirt:r[2],skin:r[3],hair:r[4],ph:r[5]});
  });
  let rb=false;
  m.e.forEach((a,i)=>{
    const e=G.emps[i];if(!e||!e.name)return;
    const cube=CUBES[a[0]];if(!cube)return;
    if(e.cube!==cube){if(e.cube&&e.cube.emp===e)e.cube.emp=null;e.cube=cube;cube.emp=e;e.x=a[1];e.y=a[2];rb=true;}
    e.tx=a[1];e.ty=a[2];e.a=a[3];e.state=ST[a[4]]||'work';e.act=AC[a[5]]||'phone';e.fear=a[6];
    ORDER.forEach((k,j)=>{const v=!!(a[7]&(1<<j));if(k==='paroi'&&v!==!!e.prot.paroi){rb=true;if(v)cube.wallA=0;}e.prot[k]=v;});
    e.alertT=a[8];e.icon=a[9];e.iconT=a[10];e.savings=a[11];e.watched=!!a[12];e.hurry=!!a[13];e.caughtTot=a[14];
  });
  if(rb)rebuild();
  G.chefs=m.ch.map((c,i)=>{const o=G.chefs[i]||{x:c[0],y:c[1]};o.tx=c[0];o.ty=c[1];o.a=c[2];o.brk=c[3]?1:0;return o;});
  G.cams=m.cm.map(c=>({x:c[0],y:c[1],a:c[2],a0:c[2]}));
  G.tasks=m.tk.map(a=>({d:TDEF.find(d=>d.id===a[0]),step:a[1],prog:a[2],left:a[3],max:a[4],aT:a[5]})).filter(t=>t.d);
  G.busy=[0,1].map(i=>{const j=m.bz[i];return j>=0?(G.tasks[j]||null):null;});
  G.events=m.ev.map(e=>({id:e[0],left:e[1],txt:e[2]}));
  if(m.feed){G.feed=m.feed;G.feedNew=1;}
  for(const f of m.fx||[])playFx(f);
}
function playFx(f){
  if(f[0]==='f')G.floats.push({x:f[1],y:f[2],txt:f[3],col:f[4],t:0,life:f[5]});
  else if(f[0]==='t')toast(f[1],f[2],true);
  else if(f[0]==='p'){const e=G.emps[f[1]];if(e&&e.cube)G.pops.push({e,k:f[2],t:0});}
  else if(f[0]==='r')G.rings.push({x:f[1],y:f[2],r:12,max:f[3]});
}
function guestUpdate(dt){
  G.t+=dt;updBoss(dt);
  const k=Math.min(1,dt*12);
  const sm=o=>{if(!o||o.tx===undefined)return;const d=Math.hypot(o.tx-o.x,o.ty-o.y);if(d>90){o.x=o.tx;o.y=o.ty;}else{o.x+=(o.tx-o.x)*k;o.y+=(o.ty-o.y)*k;}};
  G.emps.forEach(sm);G.chefs.forEach(sm);sm(B[0]);
  for(const c of CUBES)if(c.emp&&c.emp.prot.paroi&&c.wallA<1)c.wallA=Math.min(1,c.wallA+dt*2.2);
  G.obs=[...B.map((b,i)=>G.busy[i]?null:bossObs(b,i)).filter(Boolean),...G.chefs.filter(c=>!(c.brk>0)).map(chefObs),...(evActive('panne')?[]:G.cams.map(camObs))];
  for(const r of G.rings)r.r+=dt*r.max*2.4;G.rings=G.rings.filter(r=>r.r<r.max);
  for(const f of G.floats){f.t+=dt;f.y-=22*dt;}G.floats=G.floats.filter(f=>f.t<f.life);
  for(const p of G.pops)p.t+=dt;G.pops=G.pops.filter(p=>p.t<3);
  NET.posT+=dt;if(NET.posT>=.066){NET.posT=0;const b=B[1];netSend({k:'pos',x:r1(b.x),y:r1(b.y),a:r2(b.a)});}
}
function netTick(dt){
  if(!NET.started||NET.ended)return;
  const now=performance.now();
  if(NET.peers.some(x=>x.role===(NET.role==='host'?'guest':'host')))NET.lastPeerT=now;
  if(NET.role==='host'){
    if(G.over)return;
    NET.snapT+=dt;if(NET.snapT>=(G.paused?1:.1)){NET.snapT=0;sendSnap();}
    if(B.length>1&&now-NET.lastPeerT>7000&&now-NET.lastGuestMsg>7000){
      B.length=1;G.busy=[G.busy[0],null];
      toast(`🔌 <b>${esc(NET.partner)}</b> a quitté la partie : tu continues seul (objectifs du duo).`,'bad');
    }
  }else if(!G.over&&now-NET.lastSnapAt>9000&&now-NET.lastPeerT>7000){
    NET.ended=true;G.paused=true;
    showOverlay(`<h1>🔌 Partie interrompue</h1><p class="sub"><b>${esc(NET.partner)}</b> (l’hôte) a quitté la partie ou la connexion est perdue. Aucun score n’est enregistré.</p><div class="cta"><button class="btn" id="backMenu">Retour au menu</button></div>`);
    $('#backMenu').onclick=()=>location.reload();
  }
}

// ---------- Démarrage ----------
async function boot(){
  loadAcc();updAcct();
  if(!API.online){showMenu();return;}
  if(!ACC.token){showLogin();return;}
  showOverlay(`<h1>L'Œil du <span>Patron</span></h1><p class="sub">Connexion…</p>`);
  try{const r=await API.me(ACC.token);ACC.pseudo=r.pseudo;saveAcc();updAcct();showMenu();}
  catch(e){
    if(String(e&&e.message).includes('SESSION')){ACC.token=null;ACC.pseudo=null;saveAcc();updAcct();showLogin(errMsg(e));}
    else{updAcct();showMenu();toast('⚠️ '+esc(errMsg(e)),'bad');}
  }
}

// ================= Démarrage =================
// écouteurs de la scène (après la création de la maquette)
for(const el of [cv,cv3]){
  el.addEventListener('pointermove',ev=>{
    if(EV()==='fps'&&FPS.locked){FPS.yaw+=ev.movementX*.0025;FPS.pitch=clamp(FPS.pitch-ev.movementY*.002,-1.05,.6);return;}
    if(drag&&O3){O3.rotate(-(ev.clientX-drag.x)*.008);O3.tilt((ev.clientY-drag.y)*.005);drag.x=ev.clientX;drag.y=ev.clientY;return;}
    const p=toLogical(ev);mouse.x=p.x;mouse.y=p.y;mouse.in=true;mouse.type=ev.pointerType;mouse.cx=ev.clientX;mouse.cy=ev.clientY;
    if(G.touchHold&&ev.pointerType!=='mouse')G.touchT=p;
  });
  el.addEventListener('pointerleave',()=>{if(!drag)mouse.in=false;});
  el.addEventListener('contextmenu',ev=>ev.preventDefault());
  el.addEventListener('pointerdown',ev=>{
    if(ev.button===2||ev.button===1){if(EV()==='3d'&&O3){drag={x:ev.clientX,y:ev.clientY};try{el.setPointerCapture(ev.pointerId);}catch(_){}}ev.preventDefault();return;}
    const p=toLogical(ev);mouse.x=p.x;mouse.y=p.y;mouse.in=true;mouse.type=ev.pointerType;
    if(G.paused)return;
    if(EV()==='fps'&&!FPS.locked&&ev.pointerType==='mouse'&&!G.placing&&el===cv3){try{const r=cv3.requestPointerLock();if(r&&r.catch)r.catch(()=>{});}catch(_){}return;}
    if(G.placing){placeClick(p);return;}
    if(ev.pointerType!=='mouse'){G.touchT=p;G.touchHold=true;try{el.setPointerCapture(ev.pointerId);}catch(_){}}
  });
  el.addEventListener('wheel',ev=>{if(EV()!=='3d'||!O3)return;ev.preventDefault();O3.zoomBy(ev.deltaY<0?1.12:1/1.12);},{passive:false});
}
addEventListener('pointerup',()=>{G.touchHold=false;drag=null;});
document.addEventListener('pointerlockchange',()=>{FPS.locked=document.pointerLockElement===cv3;});
document.querySelectorAll('#viewSeg button').forEach(b=>b.onclick=()=>{setView(b.dataset.v);b.blur();});
document.querySelectorAll('#nav button').forEach(b=>b.onclick=()=>{
  b.blur();if(!O3)return;
  const n=b.dataset.n;
  if(n==='rl')O3.rotate(Math.PI/4);else if(n==='rr')O3.rotate(-Math.PI/4);else if(n==='zi')O3.zoomBy(1.3);else if(n==='zo')O3.zoomBy(1/1.3);else O3.reset();
});
$('#shoutBtn').onclick=()=>{doShout();$('#shoutBtn').blur();};
$('#camBtn').onclick=()=>{const it=SHOP.find(s=>s.id==='cam');if(G.placing)cancelPlacement();else buy(it);$('#camBtn').blur();};
for(let i=0;i<START_EMPS;i++)hire();
rebuild();startDay();
readTheme();
// vignettes 3D de la boutique et de l'équipement, rendues une fois avec les mêmes modèles que la maquette
if(O3){try{TH=O3.thumbs([...SHOP.map(s=>s.id),...ORDER.map(k=>'g_'+k)]);}catch(e){console.warn('Vignettes 3D indisponibles :',e);TH={};}}
buildShop();
// boutons de vue : 2D / 3D en vue du dessus, aucun en V2 (vue patron uniquement)
{const fb=document.querySelector('#viewSeg button[data-v="fps"]');if(fb)fb.remove();if(EDITION==='fps')document.querySelector('.hud-view').hidden=true;}
setView(VIEW);
new ResizeObserver(()=>resize()).observe(wrap);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{readTheme();resize();});
$('#pauseBtn').onclick=()=>{$('#pauseBtn').blur();if(G.started&&!G.over)showHelp();};
setInterval(()=>{hud();refreshShop();renderTasks();updTip();},150);
setInterval(renderEmps,300);
hud();refreshShop();renderTasks();renderEmps();
{const b=$('#boot');if(b)b.remove();}
boot();
requestAnimationFrame(frame);
if(/[?&]debug/.test(location.search)){
window.__G=G;window.__boss=boss;window.__O3=O3;window.__setView=setView;window.__FPS=FPS;window.__ZONES=ZONES;window.__B=B;window.__NET=NET;
window.__sim={update,startDay,addCam,addChef,hire,shout(){const w=G.paused;G.paused=false;shout();G.paused=w;},openSpace,fouille,buyId(id){const it=SHOP.find(x=>x.id===id);const w=G.paused;G.paused=false;buy(it);G.paused=w;},price(id){const it=SHOP.find(x=>x.id===id),l=G.lv[id]||0;return l>=it.max?Infinity:it.p(l);},quota,MODES};
}
})();
