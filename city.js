(()=>{"use strict";
const root=document.createElement('div');root.style.cssText='position:fixed;inset:0;z-index:999;background:#05090c;color:#d5e4e4;font:16px Georgia,serif;touch-action:none';
root.innerHTML='<canvas style="width:100%;height:100%;object-fit:cover"></canvas><div style="position:absolute;top:14px;left:16px;right:16px;text-shadow:0 1px 4px #000"></div><div style="position:absolute;bottom:8px;left:0;right:0;text-align:center"></div>';
document.body.append(root);const [cv,hud,pad]=root.children,g=cv.getContext('2d'),W=cv.width=960,H=cv.height=540,HZ=250,F=520;
const keys={};let x=0,z=0,a=0,t=0,last=performance.now(),got=0,done=false,text='The city was erased. Follow the signal to the lighthouse. Find three notes on the way.',until=9;
const notes=[[-3,18,'“Adrian, don’t look at the clocks.”'],[3.2,38,'“Every clock here keeps a different year.”'],[-2.5,58,'“The lift under the lighthouse goes down to us.”']].map(([x,z,s])=>({x,z,s,on:true}));
const rnd=n=>{const v=Math.sin(n*127.1)*43758.5;return v-Math.floor(v)};
const cam=(px,py,pz)=>{const dx=px-x,dz=pz-z;return[dx*Math.cos(a)-dz*Math.sin(a),py,dx*Math.sin(a)+dz*Math.cos(a)]};
const pr=([cx,cy,cz])=>[W/2+cx/cz*F,HZ-(cy-1.7)/cz*F];
function poly(pts,fill){let c=pts.map(p=>cam(...p)),o=[];c.forEach((p,i)=>{const q=c[(i+1)%c.length],A=p[2]>.3,B=q[2]>.3;if(A)o.push(p);if(A!=B){const k=(.3-p[2])/(q[2]-p[2]);o.push(p.map((v,j)=>v+(q[j]-v)*k))}});if(o.length<3)return;g.beginPath();o.map(pr).forEach((p,i)=>i?g.lineTo(...p):g.moveTo(...p));g.fillStyle=fill;g.fill()}
const fog=(d,r,gr,b)=>{const k=Math.min(.92,Math.max(0,d/55));return`rgb(${r+(92-r)*k|0},${gr+(122-gr)*k|0},${b+(130-b)*k|0})`};
function glow(px,py,r,c){const q=g.createRadialGradient(px,py,0,px,py,r);q.addColorStop(0,c);q.addColorStop(1,'transparent');g.fillStyle=q;g.fillRect(px-r,py-r,r*2,r*2)}
function building(side,i){const z0=i*8,z1=z0+7.4,X=side*6,h=7+rnd(i+side*9)*6,d=z0-z;if(d<-10||d>60)return;
poly([[X,0,z0],[X+side*4,0,z0],[X+side*4,h,z0],[X,h,z0]],fog(d,14,20,24));
poly([[X,0,z0],[X,0,z1],[X,h,z1],[X,h,z0]],fog(d,22,30,35));
for(let y=1;y<=h;y+=2.3)poly([[X-side*.15,y+1.7,z0],[X-side*.15,y+1.7,z1],[X-side*.15,y+1.9,z1],[X-side*.15,y+1.9,z0]],fog(d,40,50,54));
for(let y=1.1,r=0;y<h-1.5;y+=2.3,r++)for(let k=0;k<4;k++){const w=z0+.7+k*1.7,lit=rnd(i*31+r*7+k+side)>.87;const q=[[X-side*.02,y,w],[X-side*.02,y,w+.8],[X-side*.02,y+1.2,w+.8],[X-side*.02,y+1.2,w]];poly(q,lit?fog(d*.5,230,185,110):fog(d,6,10,13))}}
function lamp(px,pz){const c=cam(px,3.6,pz);if(c[2]<1||c[2]>55)return;const [sx,sy]=pr(c),[,by]=pr(cam(px,0,pz));g.strokeStyle='#070a0c';g.lineWidth=60/c[2];g.beginPath();g.moveTo(sx,by);g.lineTo(sx,sy);g.stroke();glow(sx,sy,420/c[2],'rgba(255,215,150,.7)');g.fillStyle='#ffdca0';g.fillRect(sx,by,1,(by-sy)*.6)}
function scene(){let q=g.createLinearGradient(0,0,0,HZ);q.addColorStop(0,'#0a1217');q.addColorStop(1,'#6f8f96');g.fillStyle=q;g.fillRect(0,0,W,HZ);
for(let i=0;i<26;i++)glow((rnd(i)*1400+t*6)%1300-170,rnd(i+50)*170,90+rnd(i+9)*120,'rgba(10,18,24,.3)');
const c=cam(0,0,84);if(c[2]>1){const s=F/c[2],[px,by]=pr(c);g.fillStyle=fog(c[2]*.6,8,13,17);g.fillRect(px-7*s,by-4*s,14*s,4*s);g.beginPath();g.moveTo(px-2*s,by);g.lineTo(px-1.2*s,by-17*s);g.lineTo(px+1.2*s,by-17*s);g.lineTo(px+2*s,by);g.fill();g.fillRect(px-1.6*s,by-18*s,3.2*s,s);g.fillRect(px-.9*s,by-20*s,1.8*s,2*s);
const ly=by-19*s,sw=Math.sin(t*.6)*500;g.fillStyle='rgba(220,240,235,.13)';g.beginPath();g.moveTo(px,ly);g.lineTo(px+sw,ly-30);g.lineTo(px+sw,ly+70);g.fill();glow(px,ly,6*s+20,'#f4fff8')}
q=g.createLinearGradient(0,HZ,0,H);q.addColorStop(0,'#526b70');q.addColorStop(.35,'#122126');q.addColorStop(1,'#03070a');g.fillStyle=q;g.fillRect(0,HZ,W,H-HZ);
for(let i=10;i>=0;i--){building(-1,i);building(1,i);if(i%2){lamp(-4.8,i*8+4)}else lamp(4.8,i*8+4)}
const s=cam(5.6,4.5,26);if(s[2]>1&&s[2]<50){const[px,py]=pr(s),u=F/s[2];glow(px,py,u*3,'rgba(255,60,50,.45)');g.fillStyle=Math.random()<.03?'#511':'#ff6a5c';g.font=`bold ${u*.7|0}px Georgia`;g.textAlign='center';[...'HOTEL'].forEach((l,i)=>g.fillText(l,px,py+(i-2)*u*.75));g.textAlign='left'}
for(const n of notes)if(n.on){const c=cam(n.x,.5+Math.sin(t*2)*.1,n.z);if(c[2]>.5&&c[2]<40){const[px,py]=pr(c),u=F/c[2];glow(px,py,u,'rgba(255,220,140,.6)');g.fillStyle='#e8ddba';g.fillRect(px-u*.15,py-u*.2,u*.3,u*.4)}}
g.strokeStyle='rgba(170,210,215,.16)';g.lineWidth=1;for(let i=0;i<70;i++){const y=HZ+6+rnd(i)**2*280,px=(rnd(i+7)*W+Math.sin(t+i)*30);g.beginPath();g.moveTo(px,y);g.lineTo(px+20+(y-HZ)*.2,y);g.stroke()}
g.beginPath();for(let i=0;i<220;i++){const px=rnd(i+3)*W,py=(rnd(i+80)*H+t*700)%H;g.moveTo(px,py);g.lineTo(px-4,py+15)}g.stroke()}
function tv(){const near=notes.filter(n=>n.on).map(n=>Math.hypot(n.x-x,n.z-z)),d=Math.min(...near,Math.abs(78-z)),sig=Math.max(.1,1-d/22),bx=590,by=345+Math.sin(t*(keys.w?9:1.5))*4;
g.strokeStyle='#161b1c';g.lineWidth=5;g.beginPath();g.moveTo(bx+30,by);g.lineTo(bx-25,by-110);g.stroke();g.fillStyle='#14120f';g.fillRect(bx,by,330,200);g.strokeStyle='#5b5140';g.lineWidth=3;g.strokeRect(bx,by,330,200);
g.fillStyle=`rgb(${30+sig*60},${50+sig*90},${46+sig*80})`;g.fillRect(bx+18,by+18,230,160);g.globalAlpha=sig;g.fillStyle='#08100e';g.beginPath();g.arc(bx+133,by+75,24,0,7);g.fill();g.fillRect(bx+93,by+100,80,78);g.globalAlpha=1;
g.fillStyle='rgba(220,255,240,.25)';for(let i=0;i<60;i++)g.fillRect(bx+18+Math.random()*200,by+18+Math.random()*158,Math.random()*30,1);
g.fillStyle='#050505';for(const y of[55,115]){g.beginPath();g.arc(bx+290,by+y,23,0,7);g.fill()}g.fillStyle='#b9b09a';g.font='14px Georgia';g.fillText('Signal '+(sig*100|0)+'%',bx+255,by+170);
g.fillStyle='#2a211c';g.beginPath();g.ellipse(bx,by+140,32,62,.3,0,7);g.fill();g.fillRect(bx-70,by+165,80,90)}
function loop(n){if(done)return;const dt=Math.min(.05,(n-last)/1000);last=n;t+=dt;a+=((keys.d||keys.arrowright?1:0)-(keys.a||keys.arrowleft?1:0))*1.5*dt;
const v=((keys.w||keys.arrowup?1:0)-(keys.s||keys.arrowdown?1:0))*(keys.shift?6:3.5)*dt;x=Math.max(-4.5,Math.min(4.5,x+Math.sin(a)*v));z=Math.max(0,Math.min(78,z+Math.cos(a)*v));
for(const m of notes)if(m.on&&Math.hypot(m.x-x,m.z-z)<1.6){m.on=false;got++;text=m.s;until=t+6}
if(z>=77){if(got<3){text='The lift needs all three notes.';until=t+3}else{done=true;root.remove();return}}
scene();tv();hud.textContent=`The Upper City · Notes ${got}/3 · W/S walk, A/D turn, Shift run${t<until?' — '+text:''}`;requestAnimationFrame(loop)}
for(const[k,l]of[['a','◀'],['w','Walk'],['s','Back'],['d','▶']]){const b=document.createElement('button');b.textContent=l;b.style.cssText='padding:12px 20px;margin:4px;background:#0a1418cc;color:#d5e4e4;border:1px solid #5d7d84';b.onpointerdown=()=>keys[k]=true;b.onpointerup=b.onpointerleave=b.onpointercancel=()=>keys[k]=false;pad.append(b)}
for(const e of['keydown','keyup'])addEventListener(e,ev=>{if(done)return;ev.stopImmediatePropagation();ev.preventDefault();keys[ev.key.toLowerCase()]=e=='keydown'},true);
requestAnimationFrame(loop)})();
