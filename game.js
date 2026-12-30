const $=i=>document.getElementById(i),cv=$('c'),g=cv.getContext('2d'),W=480;let H=270;
const size=()=>{H=Math.round(W*innerHeight/innerWidth);cv.width=W;cv.height=H};size();onresize=size;
let MAP,lv=0;
const NAMES=["Listening Station","The Coast","The Underground City"];
const STATION=["############","#S...#....X#","#....#.....#","#..........#","#..#####...#","#......#.M.#","#......#...#","############"];
const COAST=["################","#S.....#.......#","#..##..#..###..#","#..##.....#M#..#","#......#..#P#..#","####.###.......#","#......#...R...#","#..##..#..##...#","#......#..##..X#","################"];
const CITY=["####################","#S...#.......#....M#","#....#..A....#.....#","#....#.......P.....#","##.######.####.....#","#...........########","#.a..##..L..#.....##","#....##.....#..T..##","#..M.##.....P.....##","######..a...#.....##","#.......#####...####","#..A..#.....#......#","#..M..P..a.....A...#","####################"];
const LEVELS=[STATION,COAST,CITY];
const F=[["Radio off",""],["88.1","Hidden messages and memories"],["91.7","Unseen creatures"],["103.4","Doors from the past"],["107.9","What has not happened yet"]];
let p,things,foes,freq,mem,ammo,life,noise,trail,t,on=false,keys={},msgT=0,voiceAt,voice=0,cd=0,AC,hum,vol;
function say(s,d=5){$('msg').textContent=s;msgT=d}
function beep(f,d=.2,v=.08){if(!AC)return;const o=AC.createOscillator(),a=AC.createGain();o.type='sawtooth';o.frequency.value=f;a.gain.setValueAtTime(v,AC.currentTime);a.gain.exponentialRampToValueAtTime(.001,AC.currentTime+d);o.connect(a).connect(AC.destination);o.start();o.stop(AC.currentTime+d)}
function panel(h,btns){on=false;keys={};const e=$('panel');e.style.display='flex';e.innerHTML=h+'<div></div>';btns.forEach(([n,fn])=>{const b=document.createElement('button');b.textContent=n;b.onclick=fn;e.lastChild.append(b)})}
const play=()=>{$('panel').style.display='none';on=true};
function reset(){MAP=LEVELS[lv];things=[];foes=[];MAP.forEach((r,y)=>[...r].forEach((c,x)=>{const o={x:x+.5,y:y+.5,c};if(c=='S')p={x:o.x,y:o.y,a:.6};if('MaTX'.includes(c))things.push(o);if('LAR'.includes(c))foes.push({...o,h:{...o},stun:0})}));
if(lv==2)foes.push({c:'R',x:-9,y:-9,stun:0});freq=0;mem=0;ammo=8;life=100;noise=null;trail=[];t=0;voiceAt=40;voice=0}
const solid=(x,y)=>{const c=(MAP[y|0]||'')[x|0];return c===undefined||c=='#'||(c=='P'&&freq!=3)};
function move(o,dx,dy){const r=.2;if(!solid(o.x+dx+Math.sign(dx)*r,o.y))o.x+=dx;if(!solid(o.x,o.y+dy+Math.sign(dy)*r))o.y+=dy}
function sees(a,b){const n=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)*10);for(let i=1;i<n;i++)if(solid(a.x+(b.x-a.x)*i/n,a.y+(b.y-a.y)*i/n))return false;return true}
const rel=o=>{let a=Math.atan2(o.y-p.y,o.x-p.x)-p.a;return Math.atan2(Math.sin(a),Math.cos(a))};
const seen=f=>f.c!='A'||freq==2;
function tune(n){if(solid(p.x,p.y)||((MAP[p.y|0][p.x|0]=='P')&&n!=3))return say('You cannot retune while standing inside a remembered door.');freq=n;beep(200+n*130,.25);if(n)say(F[n][0]+' MHz. '+F[n][1]+'. Something can hear this.')}
function fire(){if(cd>0)return;if(!ammo)return say('The signal pistol is empty.');ammo--;cd=.5;noise={x:p.x,y:p.y};beep(80,.3,.2);
const f=foes.filter(f=>seen(f)&&Math.abs(rel(f))<.18&&sees(p,f)).sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
if(f){f.stun=6;say(f.c=='R'?'The Repeater stutters and loses your rhythm.':'It recoils. Run.',3);if(f.c=='R')trail=[]}}
function use(){if(voice>0){voice=0;life-=35;noise={x:p.x,y:p.y};return say('You answered. Your own voice says: "Thank you for the memory."')}
const o=things.find(o=>Math.hypot(o.x-p.x,o.y-p.y)<.9);if(!o)return;
if(o.c=='X'){if(!mem)return say(lv?'The lift needs a key. Search the doors of the past (103.4).':'Find the signal first. Tune to 88.1.');lv++;return lv==1?card('The Coast','The signal comes from a pumping station by the sea. No two clocks here agree.','Go outside'):card('The Descent','The lift is on no plan. Floor 1: 2031. Floor 9: 1998. Floor 40: 1974. Halfway down, your own voice asks you to answer. You stay silent.','Open the doors')}
if(o.c=='a'){ammo+=5;drop(o);say('Five signal rounds.')}
else if(o.c=='M'){if(freq!=1&&lv!=1)return say('Static clings to something here. Another frequency might show it.');drop(o);mem++;if(lv<2)return say(lv?'A brass lift key, stamped 1974. The lift is at the far end.':'"Please stop remembering us." Then Elena: "Come to the coast." Use the door.',8);say(['Elena: "Adrian, I have been hiding something from you. I had to."','Your own recording, dated 1974: "If you are listening to this, I have not been born yet."','Elena: "The city built your memories to bring you here. One of them is real."'][mem-1],9)}
else if(mem<3)say('The transmitter needs three memories. You carry '+mem+'.');else finale()}
const drop=o=>things.splice(things.indexOf(o),1);
function finale(){panel('<h1>One memory is real</h1><p>Which one do you keep?</p>',["Elena laughing in the rain","My mother calling me home","The first signal I ever traced"].map(m=>[m,()=>ending(m)]))}
function ending(m){const end=(n,s)=>panel(`<h1>${n}</h1><p>${s}</p><p>You kept: ${m}.</p>`,[["Play again",begin]]);
panel('<h1>The transmitter is yours</h1><p>40,000 voices are waiting.</p>',[["Destroy the frequency",()=>end('The Silence','The city is erased with everyone inside it. No one will ever ask you to stop remembering again.')],["Broadcast their memories",()=>end('The Broadcast','Across the world, people wake knowing names they had lost. Doors open. The forgotten begin walking home.')],["Take Elena’s place",()=>end('The Last Frequency','You were always the source. Elena wakes on a shore in 2047. You lean to the microphone: "Please stop remembering us."')]])}
function update(dt){t+=dt;cd-=dt;if((msgT-=dt)<0)$('msg').textContent='';
p.a+=((keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0))*2.3*dt;
const run=keys.shift,v=((keys.w||keys.arrowup?1:0)-(keys.s||keys.arrowdown?1:0))*(run?2.8:1.7)*dt;
move(p,Math.cos(p.a)*v,Math.sin(p.a)*v);if(v&&run||freq)noise={x:p.x,y:p.y};
trail.push({x:p.x,y:p.y,t});const delay=Math.max(3,12-t/30-mem*2);while(trail.length&&t-trail[0].t>delay){const q=trail.shift(),r=foes.find(f=>f.c=='R');if(r&&r.stun<=0){r.x=q.x;r.y=q.y}}
if(lv&&t>voiceAt){voiceAt=t+45;voice=5;say('You hear your own voice: "Adrian? Answer me." (Use answers it.)',5);beep(140,.8)}voice-=dt;
for(const f of foes){if((f.stun-=dt)>0)continue;const d=Math.hypot(p.x-f.x,p.y-f.y);
let to=null,s=0;if(f.c=='L'){to=noise||f.h;s=noise?1.15:.6}if(f.c=='A'){to=d<5&&sees(f,p)?p:f.h;s=.75}
if(to){const a=Math.atan2(to.y-f.y,to.x-f.x),l=Math.hypot(to.x-f.x,to.y-f.y);if(l>.2)move(f,Math.cos(a)*s*dt,Math.sin(a)*s*dt);else if(to==noise)noise=null}
if(d<.6){life-=22*dt;if(Math.random()<dt*4)beep(50,.2,.15)}}
if(life<=0)panel('<h1>Forgotten</h1><p>You no longer remember your own name.</p>',[["Try again",()=>{reset();play()}]]);
$('hud').innerHTML=`${NAMES[lv]} · Clock reads ${1958+(((t/7|0)*37+lv*11)%95)}<br>Identity ${Math.max(0,life|0)}% · Rounds ${ammo} · Memories ${mem}/3<br>${F[freq][0]}${freq?' MHz':''}<br>${lv==0?(mem?'Leave by the door':'Tune to 88.1 and find the signal'):lv==1?(mem?'Reach the lift':'Find the lift key behind a past door (103.4)'):mem<3?'Find the memories on 88.1':'Return to the amber transmitter'}`}
function draw(){const shake=life<35?Math.random()*4-2:0,hz=H/2+shake,tint=[[120,125,130],[150,120,80],[80,140,110],[160,130,100],[110,100,170]][freq];
const grad=(y0,y1,a,b)=>{const q=g.createLinearGradient(0,y0,0,y1);q.addColorStop(0,a);q.addColorStop(1,b);g.fillStyle=q;g.fillRect(0,y0,W,y1-y0)};grad(0,hz,['#1c222b','#27384f','#02141c'][lv],'#030508');grad(hz,H,'#030304',['#2b251e','#2a3032','#17282a'][lv]);
const z=[];for(let i=0;i<W;i+=2){const a=p.a+Math.atan((i-W/2)/(W/1.5)),dx=Math.cos(a),dy=Math.sin(a);let d=.02,c;for(;d<20;d+=.02){const x=p.x+dx*d,y=p.y+dy*d;if(solid(x,y)){c=MAP[y|0][x|0];break}}
const x=p.x+dx*d,y=p.y+dy*d,dist=d*Math.cos(a-p.a),h=H/dist,edge=Math.min(Math.abs(x-Math.round(x)),Math.abs(y-Math.round(y))),u=(x+y)%1,win=u>.3&&u<.7,k=Math.max(.06,1-d/11)*(edge<.03?.5:1);z[i]=z[i+1]=dist;
const tx=Math.abs(x-Math.round(x))<Math.abs(y-Math.round(y))?y:x;g.drawImage(TEX[c=='P'?3:lv],(((tx%1)+1)%1*63)|0,0,1,64,i,hz-h/2,2,h);g.fillStyle=`rgba(3,5,10,${1-k})`;g.fillRect(i,hz-h/2,2,h+1);g.fillStyle=`rgba(${tint},.16)`;g.fillRect(i,hz-h/2,2,h);
if(c=='#'&&win){g.fillStyle=((x|0)*7+(y|0)*3)%5?'#05070a':`rgba(231,180,90,${k})`;g.fillRect(i,hz-h*.25,2,h*.3)}}
[...things,...foes].map(o=>({o,d:Math.hypot(o.x-p.x,o.y-p.y)})).sort((a,b)=>b.d-a.d).forEach(({o,d})=>{const a=rel(o);if(Math.abs(a)>.8||!seen(o)||(o.c=='M'&&freq!=1&&lv!=1))return;const x=W/2+Math.tan(a)*W/1.5,dist=d*Math.cos(a),h=H/dist;if(dist<.2||z[Math.max(0,Math.min(W-1,x|0))]<dist)return;sprite(o,x,hz+h/2,h)});
if(freq==4){const l=foes.find(f=>f.c=='L');if(l){const to=noise||l.h,q={x:(l.x+to.x)/2,y:(l.y+to.y)/2},a=rel(q),d=Math.hypot(q.x-p.x,q.y-p.y);if(Math.abs(a)<.8){g.globalAlpha=.35;sprite(l,W/2+Math.tan(a)*W/1.5,hz+H/d/2,H/d);g.globalAlpha=1}}}
if(freq)for(let i=0;i<220;i++){g.fillStyle='rgba(255,255,255,.1)';g.fillRect(Math.random()*W,Math.random()*H,2,1)}
const L=g.createRadialGradient(W/2,hz,H*.15,W/2,hz,W*.65);L.addColorStop(0,'rgba(255,230,180,.06)');L.addColorStop(1,'rgba(0,0,0,.8)');g.fillStyle=L;g.fillRect(0,0,W,H);
if(lv==1){g.fillStyle='rgba(170,200,230,.35)';for(let i=0;i<90;i++)g.fillRect(Math.random()*W,Math.random()*H,1,9)}
const m=3,ox=W-MAP[0].length*m-8,oy=H*.2;MAP.forEach((r,y)=>[...r].forEach((c,x)=>{g.fillStyle=c=='#'?'#667a':'#0008';g.fillRect(ox+x*m,oy+y*m,m,m)}));
for(const o of things)if(o.c!='a'&&(o.c!='M'||freq==1||lv==1)){g.fillStyle='#e7b45a';g.fillRect(ox+(o.x|0)*m,oy+(o.y|0)*m,m,m)}g.fillStyle='#fff';g.fillRect(ox+p.x*m-1,oy+p.y*m-1,3,3);
g.fillStyle='#e7b45a';g.fillRect(W/2-1,H/2-1,3,3);if(cd>.35){g.fillStyle='rgba(255,220,150,.3)';g.fillRect(0,0,W,H)}}
function sprite(o,x,base,h){const R=(c,dx,y,w,q)=>{g.fillStyle=c;g.fillRect(x+dx*h,base-y*h,w*h,q*h)},O=(c,y,rx,ry)=>{g.fillStyle=c;g.beginPath();g.ellipse(x,base-y*h,rx*h,ry*h,0,0,7);g.fill()};
O('rgba(0,0,0,.5)',0,.2,.035);if(o.c=='X'){R('#6b7178',-.3,.9,.6,.9);R('#15181c',-.26,.86,.25,.86);R('#15181c',.01,.86,.25,.86);R('#e7b45a',-.04,.97,.08,.04)}else if(o.c=='a')R('#8fa36a',-.08,.14,.16,.12);else if(o.c=='M'){O('rgba(231,180,90,.35)',.4,.18,.18);O('#ffe2a0',.4,.06,.06)}else if(o.c=='T'){R('#e7b45a',-.02,.95,.04,.95);R('#e7b45a',-.18,.8,.36,.03);R('#e7b45a',-.12,.62,.24,.03);O('#ff6a4a',.97,.04,.04)}
else{const c=o.c=='L'?'#8d8478':o.c=='R'?'#3b4d6b':'#c9d8d2';const q=g.createLinearGradient(x-h*.15,0,x+h*.15,0);q.addColorStop(0,'#07080a');q.addColorStop(.5,c);q.addColorStop(1,'#07080a');
g.strokeStyle=c;g.lineWidth=h*.035;g.lineCap='round';const w=Math.sin(t*4+o.x)*.04;for(const n of[-1,1]){g.beginPath();g.moveTo(x+n*h*.08,base-h*.6);g.lineTo(x+n*h*.2,base-h*(.45+w*n));g.lineTo(x+n*h*.19,base-h*.18);g.moveTo(x+n*h*.04,base-h*.3);g.lineTo(x+n*h*(.08+w),base);g.stroke()}
O(q,.47,.12,.24);O(q,.77,.085,.11);R(c,-.19,.6,.05,.5);R(c,.14,.6,.05,.5);if(o.c=='L')R('#1a0d0d',-.04,.71,.08,.02);if(o.c=='R'){R('#e9eef5',-.04,.77,.02,.02);R('#e9eef5',.02,.77,.02,.02)}}}
function card(h,s,b){panel(`<h1>${h}</h1><p>${s}</p>`,[[b,()=>{reset();play()}]])}
const TEX=[['#4a5058','#2b3036'],['#6a5548','#2e2622'],['#3d5456','#1c292b'],['#8a6a3a','#3a2a14']].map(([a,b],n)=>{const c=document.createElement('canvas');c.width=c.height=64;const q=c.getContext('2d');q.fillStyle=b;q.fillRect(0,0,64,64);const bw=n==1?32:64,bh=n==1?12:n==2?32:21;q.fillStyle=a;for(let y=0,r=0;y<64;y+=bh,r++)for(let x=-(r%2)*16;x<64;x+=bw)q.fillRect(x+1,y+1,bw-2,bh-2);
for(let i=0;i<500;i++){q.fillStyle=i%2?'#0004':'#fff1';q.fillRect(Math.random()*64,Math.random()*64,2,1+(i%9?0:8))}
if(n==2){q.fillStyle='#05080a';q.fillRect(18,14,28,26);q.fillStyle='#d9a54e';q.fillRect(20,16,11,22);q.fillRect(33,16,11,22)}return c});
function begin(){AC=AC||new AudioContext();lv=0;reset();play();say('Static. Press R until you reach 88.1. Elena: "When you reach the city, don’t look at the clocks. Don’t answer your own voice."',8)}
function key(k){if(!on)return;if(k==' ')fire();if(k=='e')use();if(k=='r')tune((freq+1)%5);if('01234'.includes(k))tune(+k)}
onkeydown=e=>{const k=e.key.toLowerCase();if(on&&(k==' '||k.startsWith('arrow')))e.preventDefault();keys[k]=true;if(!e.repeat)key(k)};onkeyup=e=>keys[e.key.toLowerCase()]=false;onblur=()=>keys={};
document.querySelectorAll('#pad button').forEach(b=>{const k=b.dataset.k;b.onpointerdown=e=>{e.preventDefault();keys[k]=true;key(k)};b.onpointerup=b.onpointerleave=b.onpointercancel=()=>keys[k]=false});
lv=0;reset();let last=performance.now();(function loop(n){const dt=Math.min(.05,(n-last)/1000);last=n;if(on)update(dt);draw();requestAnimationFrame(loop)})(last);
panel('<h1>The Last Frequency</h1><p>2047. A city has been erased from every map and memory. 40,000 people there are still transmitting, and one of them is your wife.</p><p>Walk with W A S D or arrows, Shift to run, Space to fire, E to use, 0 to 4 to tune the radio.</p>',[["Answer the signal",begin]]);