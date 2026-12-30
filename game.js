(()=>{
"use strict";

const $=id=>document.getElementById(id);
const canvas=$("view");
const ctx=canvas.getContext("2d",{alpha:false});
const mapCanvas=$("map");
const mg=mapCanvas.getContext("2d");
const PI=Math.PI,TAU=PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const rand=(a,b)=>a+Math.random()*(b-a);
const choose=a=>a[Math.floor(Math.random()*a.length)];
const mobile=matchMedia("(pointer:coarse)").matches;

let W,H,depth;
function resize(){
 W=mobile?480:960;
 H=Math.round(W*innerHeight/innerWidth);
 H=clamp(H,260,850);
 canvas.width=W;
 canvas.height=H;
 depth=new Float32Array(W);
}
resize();
addEventListener("resize",resize);

let mode="menu",previousScreen="menu";
let player,monster,objects,lockers,events,decoys;
let time=0,last=performance.now();
let nearby=null,hidden=false,activeLocker=null;
let cells=0,logs=0,power=false,trapped=false;
let sonarAge=100,sonarCD=0,sonarOrigin={x:0,y:0};
let danger=0,shake=0,flash=0;
let messageTime=0,storyEvent=null;
let keys={},mapOpen=false,debug=false;
let crouchToggle=false;
let difficulty="normal";
let stats={},scares={},nextClick=0,footstep=0;
let voiceCooldown=0;
let joystick={x:0,y:0},touchLook=null;
let monsterGuideTime=0;
let endingHistory=[];
try{
 endingHistory=JSON.parse(localStorage.getItem("deadSignalEndings")||"[]");
 if(!Array.isArray(endingHistory))endingHistory=[];
}catch(e){}

function updateEndings(){
 $("endingCount").textContent=
 "ENDINGS DISCOVERED: "+endingHistory.length+" / 3";
}
updateEndings();

function show(id){$(id).classList.remove("hidden")}
function hide(id){$(id).classList.add("hidden")}
function formatTime(t){
 return String(Math.floor(t/60)).padStart(2,"0")+":"+
 String(Math.floor(t%60)).padStart(2,"0");
}
function normalize(a){
 return Math.atan2(Math.sin(a),Math.cos(a));
}
function shuffle(arr){
 for(let i=arr.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));
  [arr[i],arr[j]]=[arr[j],arr[i]];
 }
 return arr;
}

/* ==========================================================
   STATION GEOMETRY
========================================================== */

const MW=27,MH=21;
const grid=Array.from({length:MH},()=>Array(MW).fill(1));

function room(x1,y1,x2,y2){
 for(let y=y1;y<=y2;y++)
  for(let x=x1;x<=x2;x++)grid[y][x]=0;
}

const sectors=[
 {x:3.5,y:3.5,name:"CREW QUARTERS"},
 {x:13.5,y:3.5,name:"OBSERVATION"},
 {x:23.5,y:3.5,name:"LABORATORY A"},
 {x:3.5,y:10.5,name:"DOCKING BAY"},
 {x:13.5,y:10.5,name:"CONTAINMENT"},
 {x:23.5,y:10.5,name:"REACTOR"},
 {x:3.5,y:17.5,name:"MAINTENANCE"},
 {x:13.5,y:17.5,name:"HYDROPONICS"},
 {x:23.5,y:17.5,name:"LABORATORY B"}
];

for(const s of sectors){
 let x=Math.floor(s.x),y=Math.floor(s.y);
 room(x-2,y-2,x+2,y+2);
}

for(const y of [3,10,17]){
 room(5,y,11,y+1);
 room(15,y,21,y+1);
}
for(const x of [3,13,23]){
 room(x,5,x+1,8);
 room(x,12,x+1,15);
}

// Machinery islands provide cover.
for(const [x,y] of [
 [2,2],[14,2],[24,4],[12,9],
 [14,11],[22,9],[2,18],[12,18],[24,16]
])grid[y][x]=2;

function wall(x,y){
 let a=Math.floor(x),b=Math.floor(y);
 return a<0||b<0||a>=MW||b>=MH||grid[b][a]!==0;
}

function canStand(x,y,r=.18){
 return !wall(x-r,y-r)&&!wall(x+r,y-r)&&
        !wall(x-r,y+r)&&!wall(x+r,y+r);
}

function lineClear(a,b){
 const d=dist(a,b),n=Math.ceil(d*9);
 for(let i=1;i<n;i++){
  let f=i/n;
  if(wall(a.x+(b.x-a.x)*f,a.y+(b.y-a.y)*f))return false;
 }
 return true;
}
/* ==========================================================
   THE LAST FREQUENCY v0.6
   PERFORMANCE AND GRAPHICS ENGINE
========================================================== */

const ENGINE = {
    version: "0.6",
    targetFPS: 60,
    minWidth: mobile ? 320 : 480,
    maxWidth: mobile ? 600 : 1000,
    adaptiveResolution: true,
    frustumCulling: true,
    occlusionCulling: true,
    lod: true,
    bakedLighting: true,
    showPerformance: false,
    fps: 60,
    frameCount: 0,
    sampleTime: 0,
    renderedSprites: 0,
    culledSprites: 0,
    visibleColumns: 0
};

/* ----------------------------------------------------------
   SEEDED PROCEDURAL GENERATION
---------------------------------------------------------- */

let worldSeed = Math.floor(Math.random() * 2147483647);

function seededRandom() {
    worldSeed = (Math.imul(
        worldSeed, 1664525
    ) + 1013904223) >>> 0;

    return worldSeed / 4294967296;
}

function seededRange(min, max) {
    return min + seededRandom() * (max - min);
}

/* ----------------------------------------------------------
   LEVEL OF DETAIL
---------------------------------------------------------- */

function getLOD(distance) {
    if (!ENGINE.lod) return 0;

    if (distance < 3.5) return 0;
    if (distance < 7) return 1;
    if (distance < 13) return 2;

    return 3;
}

/* ----------------------------------------------------------
   FRUSTUM CULLING
---------------------------------------------------------- */

function insideFrustum(x, y, radius = 0.4) {
    if (!ENGINE.frustumCulling) return true;

    const dx = x - player.x;
    const dy = y - player.y;

    const ca = Math.cos(player.a);
    const sa = Math.sin(player.a);

    const forward = dx * ca + dy * sa;
    const sideways = -dx * sa + dy * ca;

    if (forward < 0.05) return false;

    return Math.abs(sideways) <=
        forward * 0.70 + radius;
}

/* ----------------------------------------------------------
   OCCLUSION CULLING
---------------------------------------------------------- */

function spriteVisible(screenX, radius, distance) {
    if (!ENGINE.occlusionCulling) return true;

    const left = Math.max(
        0, Math.floor(screenX - radius)
    );

    const right = Math.min(
        W - 1, Math.ceil(screenX + radius)
    );

    for (let x = left; x <= right; x++) {
        if (depth[x] > distance - 0.1) {
            return true;
        }
    }

    return false;
}

/* ----------------------------------------------------------
   BAKED LIGHTING
---------------------------------------------------------- */

const bakedLight = new Uint8Array(MW * MH);
const emergencyLight = new Uint8Array(MW * MH);

function bakeStationLighting() {

    const lights = [
        { x: 3.5, y: 3.5, power: 170 },
        { x: 13.5, y: 3.5, power: 125 },
        { x: 23.5, y: 3.5, power: 145 },

        { x: 3.5, y: 10.5, power: 200 },
        { x: 13.5, y: 10.5, power: 110 },
        { x: 23.5, y: 10.5, power: 155 },

        { x: 3.5, y: 17.5, power: 105 },
        { x: 13.5, y: 17.5, power: 140 },
        { x: 23.5, y: 17.5, power: 130 }
    ];

    for (let y = 0; y < MH; y++) {
        for (let x = 0; x < MW; x++) {

            let intensity = 25;

            for (const light of lights) {

                const dx = light.x - x;
                const dy = light.y - y;

                const distanceSquared =
                    dx * dx + dy * dy;

                intensity += light.power /
                    (1 + distanceSquared * 0.24);
            }

            const index = y * MW + x;

            bakedLight[index] = Math.min(
                255, Math.floor(intensity)
            );

            emergencyLight[index] =
                x > 19 && y > 7 && y < 14
                    ? 160
                    : 0;
        }
    }
    bounceLight();
}

function bounceLight(){
    const direct=bakedLight.slice();
    for(let y=1;y<MH-1;y++)for(let x=1;x<MW-1;x++){
        let sum=0;
        for(const k of [-1,1,-MW,MW])sum+=direct[y*MW+x+k];
        bakedLight[y*MW+x]=Math.min(255,direct[y*MW+x]*.85+sum*.06);
    }
}

function sampleBakedLight(x, y) {

    const tx = clamp(Math.floor(x), 0, MW - 1);
    const ty = clamp(Math.floor(y), 0, MH - 1);

    return bakedLight[ty * MW + tx] / 255;
}

bakeStationLighting();

/* ----------------------------------------------------------
   REUSABLE OBJECT POOL
---------------------------------------------------------- */

class ObjectPool {

    constructor(size, factory) {

        this.items = Array.from(
            { length: size },
            factory
        );

        this.cursor = 0;
    }

    acquire() {

        if (this.cursor >= this.items.length) {
            return null;
        }

        return this.items[this.cursor++];
    }

    reset() {
        this.cursor = 0;
    }
}

const spritePool = new ObjectPool(96, () => ({
    x: 0,
    y: 0,
    z: 0,
    lateral: 0,
    type: "",
    lod: 0
}));

const visibleSprites = [];

/* ----------------------------------------------------------
   QUANTIZED PARTICLE DATA
---------------------------------------------------------- */

const PARTICLE_COUNT = mobile ? 44 : 96;

const particleX = new Uint16Array(PARTICLE_COUNT);
const particleY = new Uint16Array(PARTICLE_COUNT);
const particleSpeed = new Uint8Array(PARTICLE_COUNT);
const particleSize = new Uint8Array(PARTICLE_COUNT);

for (let i = 0; i < PARTICLE_COUNT; i++) {

    particleX[i] = Math.floor(
        seededRandom() * 65535
    );

    particleY[i] = Math.floor(
        seededRandom() * 65535
    );

    particleSpeed[i] = Math.floor(
        seededRange(1, 10)
    );

    particleSize[i] = seededRandom() > .85 ? 2 : 1;
}

/* ----------------------------------------------------------
   BATCHED PARTICLE RENDERING
---------------------------------------------------------- */

function drawOptimizedParticles() {

    ctx.save();

    ctx.fillStyle = "rgba(157,220,227,.12)";
    ctx.beginPath();

    for (let i = 0; i < PARTICLE_COUNT; i++) {

        let x = (
            particleX[i] / 65535 * W
            + time * particleSpeed[i] * .4
        ) % W;

        let y = (
            particleY[i] / 65535 * H
            + time * particleSpeed[i]
        ) % H;

        const size = particleSize[i];

        ctx.rect(x, y, size, size);
    }

    ctx.fill();
    ctx.restore();
}

/* ----------------------------------------------------------
   PROCEDURAL TRIM SHEET
---------------------------------------------------------- */

const trimSheet = document.createElement("canvas");

trimSheet.width = 512;
trimSheet.height = 512;

const trim = trimSheet.getContext("2d");

function generateTrimSheet() {

    trim.fillStyle = "#233941";
    trim.fillRect(0, 0, 512, 512);

    // Brushed steel.

    for (let i = 0; i < 5000; i++) {

        const x = seededRandom() * 512;
        const y = seededRandom() * 512;

        trim.fillStyle =
            seededRandom() > .5
                ? "rgba(210,240,245,.045)"
                : "rgba(0,0,0,.065)";

        trim.fillRect(
            x, y,
            seededRandom() * 18 + 1,
            1
        );
    }

    // Industrial panel seams.

    for (let x = 0; x < 512; x += 128) {

        trim.fillStyle = "#0b191f";
        trim.fillRect(x, 0, 5, 512);

        trim.fillStyle = "#48616a";
        trim.fillRect(x + 5, 0, 2, 512);
    }

    // Bolts.

    for (let x = 16; x < 512; x += 64) {
        for (let y = 18; y < 512; y += 96) {

            trim.fillStyle = "#0e1c22";
            trim.beginPath();
            trim.arc(x, y, 4, 0, Math.PI * 2);
            trim.fill();

            trim.fillStyle = "#657b80";
            trim.beginPath();
            trim.arc(x - 1, y - 1, 2, 0, Math.PI * 2);
            trim.fill();
        }
    }

    // Hazard stripe.

    trim.fillStyle = "#a97d30";
    trim.fillRect(0, 376, 512, 32);

    for (let x = -20; x < 540; x += 40) {

        trim.fillStyle = "#202622";

        trim.beginPath();
        trim.moveTo(x, 376);
        trim.lineTo(x + 17, 376);
        trim.lineTo(x + 38, 408);
        trim.lineTo(x + 21, 408);
        trim.closePath();

        trim.fill();
    }

    // Ventilation grilles.

    for (let y = 56; y < 128; y += 9) {

        trim.fillStyle = "#08151c";
        trim.fillRect(0, y, 512, 5);

        trim.fillStyle = "#405961";
        trim.fillRect(0, y + 5, 512, 1);
    }

    // Rust and water staining.

    for (let i = 0; i < 75; i++) {

        const x = seededRandom() * 512;
        const y = seededRandom() * 512;

        trim.fillStyle = "rgba(112,64,28,.13)";

        trim.fillRect(
            x, y,
            seededRange(1, 5),
            seededRange(5, 55)
        );
    }
}

generateTrimSheet();

/* ----------------------------------------------------------
   BILLBOARD IMPOSTORS
---------------------------------------------------------- */

function createImpostor(type) {

    const image = document.createElement("canvas");

    image.width = 64;
    image.height = 128;

    const g = image.getContext("2d");

    if (type === "monster") {

        g.strokeStyle = "#8ca4a1";
        g.lineCap = "round";
        g.lineWidth = 5;

        g.beginPath();

        g.moveTo(26, 48);
        g.lineTo(14, 75);
        g.lineTo(10, 96);

        g.moveTo(38, 48);
        g.lineTo(50, 75);
        g.lineTo(54, 96);

        g.moveTo(29, 78);
        g.lineTo(20, 124);

        g.moveTo(35, 78);
        g.lineTo(44, 124);

        g.stroke();

        g.fillStyle = "#96aca7";

        g.beginPath();
        g.ellipse(32, 25, 9, 16, 0, 0, TAU);
        g.fill();

        g.fillRect(27, 35, 10, 45);

        g.fillStyle = "#182a2b";
        g.fillRect(30, 26, 4, 9);

    } else if (type === "locker") {

        g.fillStyle = "#324e58";
        g.fillRect(10, 8, 44, 120);

        g.strokeStyle = "#709199";
        g.strokeRect(10, 8, 44, 120);

        g.fillStyle = "#0c212a";

        for (let i = 0; i < 6; i++) {
            g.fillRect(18, 20 + i * 6, 28, 3);
        }

        g.fillStyle = "#98c6b6";
        g.fillRect(43, 68, 4, 18);

    } else if (type === "cell") {

        g.fillStyle = "#e1aa36";
        g.fillRect(19, 68, 26, 40);

        g.fillStyle = "#fff09a";
        g.fillRect(24, 75, 16, 24);

        g.fillStyle = "#435458";
        g.fillRect(12, 108, 40, 20);

    } else {

        g.fillStyle = "#253d47";
        g.fillRect(10, 56, 44, 72);

        g.fillStyle = "#69dce8";
        g.fillRect(16, 62, 32, 18);
    }

    return image;
}

const impostors = {
    monster: createImpostor("monster"),
    locker: createImpostor("locker"),
    cell: createImpostor("cell"),
    log: createImpostor("log")
};

/* ----------------------------------------------------------
   ADAPTIVE RESOLUTION
---------------------------------------------------------- */

function setInternalResolution(width) {

    W = Math.floor(width / 2) * 2;

    H = clamp(
        Math.round(W * innerHeight / innerWidth),
        220,
        1100
    );

    canvas.width = W;
    canvas.height = H;

    depth = new Float32Array(W);
}

function updatePerformance(realDelta) {

    if (realDelta <= 0 || realDelta > .25) return;

    ENGINE.frameCount++;
    ENGINE.sampleTime += realDelta;

    if (ENGINE.sampleTime >= 2) {

        ENGINE.fps = Math.round(
            ENGINE.frameCount / ENGINE.sampleTime
        );

        if (
            ENGINE.adaptiveResolution &&
            mode === "playing"
        ) {

            if (
                ENGINE.fps < 43 &&
                W > ENGINE.minWidth
            ) {
                setInternalResolution(
                    Math.max(
                        ENGINE.minWidth,
                        W - 80
                    )
                );

            } else if (
                ENGINE.fps >= 57 &&
                W < ENGINE.maxWidth
            ) {
                setInternalResolution(
                    Math.min(
                        ENGINE.maxWidth,
                        W + 40
                    )
                );
            }
        }

        ENGINE.frameCount = 0;
        ENGINE.sampleTime = 0;
    }
}

/* ----------------------------------------------------------
   PERFORMANCE OVERLAY
---------------------------------------------------------- */

function renderPerformanceOverlay() {

    if (!ENGINE.showPerformance) return;

    ctx.save();

    ctx.fillStyle = "rgba(0,9,14,.88)";
    ctx.fillRect(W - 180, 70, 170, 110);

    ctx.fillStyle = "#82f2cc";

    ctx.font = "11px monospace";
    ctx.textAlign = "left";

    ctx.fillText(
        "ENGINE v" + ENGINE.version,
        W - 170, 87
    );

    ctx.fillText(
        "FPS: " + ENGINE.fps,
        W - 170, 104
    );

    ctx.fillText(
        "RES: " + W + " x " + H,
        W - 170, 121
    );

    ctx.fillText(
        "VISIBLE: " + ENGINE.renderedSprites,
        W - 170, 138
    );

    ctx.fillText(
        "CULLED: " + ENGINE.culledSprites,
        W - 170, 155
    );

    ctx.fillText(
        "COLUMNS: " + ENGINE.visibleColumns,
        W - 170, 172
    );

    ctx.restore();
}

document.addEventListener("keydown", event => {

    if (event.code === "F2" && !event.repeat) {

        event.preventDefault();

        ENGINE.showPerformance =
            !ENGINE.showPerformance;
    }
});


function getArea(){
 let best=Infinity,name="ACCESS CORRIDOR";
 for(const s of sectors){
  let d=dist(player,s);
  if(d<best&&d<3.5){best=d;name=s.name}
 }
 return name;
}

/* ==========================================================
   
/* ==========================================================
   IMMERSIVE HORROR SOUND EFFECTS
   Procedural audio — no external sound downloads required
========================================================== */

const HorrorSFX = (() => {
    let audio = null;
    let master = null;
    let lastStep = 0;

    function init() {
        if (audio) {
            if (audio.state === "suspended") audio.resume();
            return;
        }

        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;

        audio = new AC();
        master = audio.createGain();
        master.gain.value = 0.55;
        master.connect(audio.destination);
    }

    function tone(freq, duration, volume = 0.12, type = "sine", endFreq = null) {
        if (!audio || !master) return;

        const now = audio.currentTime;
        const osc = audio.createOscillator();
        const gain = audio.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);

        if (endFreq) {
            osc.frequency.exponentialRampToValueAtTime(
                Math.max(1, endFreq), now + duration
            );
        }

        gain.gain.setValueAtTime(volume, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(master);

        osc.start(now);
        osc.stop(now + duration);
    }

    function noise(duration, volume = 0.1, filterFreq = 1200) {
        if (!audio || !master) return;

        const length = Math.floor(audio.sampleRate * duration);
        const buffer = audio.createBuffer(1, length, audio.sampleRate);
        const data = buffer.getChannelData(0);

        for (let i = 0; i < length; i++) {
            data[i] = Math.random() * 2 - 1;
        }

        const source = audio.createBufferSource();
        const filter = audio.createBiquadFilter();
        const gain = audio.createGain();

        source.buffer = buffer;
        filter.type = "lowpass";
        filter.frequency.value = filterFreq;

        gain.gain.setValueAtTime(volume, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(
            0.001, audio.currentTime + duration
        );

        source.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        source.start();
    }

    return {
        init,

        setVolume(value) {
            if (master) master.gain.value = value;
        },

        footstep(running = false, crouching = false) {
            if (!audio) return;

            const now = audio.currentTime;
            const interval = crouching ? 0.65 : running ? 0.28 : 0.43;

            if (now - lastStep < interval) return;
            lastStep = now;

            const strength = crouching ? 0.035 : running ? 0.13 : 0.075;

            tone(
                running ? 75 : 105,
                0.09,
                strength,
                "triangle",
                35
            );

            noise(0.055, strength * 0.55, 450);
        },

        pickup() {
            tone(620, 0.12, 0.12, "sine", 900);
            tone(920, 0.2, 0.08, "sine", 1250);
        },

        generator() {
            tone(38, 1.8, 0.22, "sawtooth", 65);
            tone(55, 2.2, 0.12, "triangle", 90);
            noise(1.4, 0.13, 350);
        },

        generatorRunning() {
            tone(48, 0.9, 0.035, "sawtooth", 42);
            tone(96, 0.6, 0.018, "sine", 105);
        },

        switchClick() {
            noise(0.045, 0.12, 2200);
            tone(180, 0.08, 0.07, "square", 80);
        },

        door() {
            noise(0.55, 0.12, 500);
            tone(75, 0.5, 0.11, "sawtooth", 35);
        },

        sonar() {
            tone(1100, 0.65, 0.12, "sine", 180);
            tone(550, 0.8, 0.06, "sine", 90);
        },

        enemy() {
            tone(75, 0.7, 0.12, "sawtooth", 28);
            noise(0.7, 0.1, 280);
        },

        attack() {
            noise(0.3, 0.3, 1800);
            tone(95, 0.4, 0.25, "sawtooth", 25);
        },

        heartbeat() {
            tone(65, 0.16, 0.16, "sine", 35);
            setTimeout(() => tone(55, 0.2, 0.12, "sine", 30), 180);
        },

        flashlight() {
            tone(1100, 0.045, 0.07, "square", 500);
        },

        impact() {
            noise(0.18, 0.22, 900);
            tone(48, 0.25, 0.18, "triangle", 25);
        }
    };
})();

========================================================== */

let audio=null,master=null,ambient=null,muted=false;
let noiseBuffer=null;

function audioInit(){
 if(audio){
  if(audio.state==="suspended")audio.resume().catch(()=>{});
  return;
 }
 try{
  const AC=window.AudioContext||window.webkitAudioContext;
  if(!AC)return;
  audio=new AC();
  master=audio.createGain();
  master.connect(audio.destination);
  applyVolume();

  const compressor=audio.createDynamicsCompressor();
  compressor.connect(master);

  ambient=audio.createGain();
  ambient.gain.value=.045;
  ambient.connect(compressor);

  for(const f of [36,52.7,73.3]){
   const oscillator=audio.createOscillator();
   const gain=audio.createGain();
   oscillator.type="sine";
   oscillator.frequency.value=f;
   gain.gain.value=.27;
   oscillator.connect(gain);
   gain.connect(ambient);
   oscillator.start();
  }

  const lfo=audio.createOscillator();
  const modulation=audio.createGain();
  lfo.frequency.value=.13;
  modulation.gain.value=.012;
  lfo.connect(modulation);
  modulation.connect(ambient.gain);
  lfo.start();

  noiseBuffer=audio.createBuffer(1,audio.sampleRate*2,audio.sampleRate);
  const samples=noiseBuffer.getChannelData(0);
  for(let i=0;i<samples.length;i++)samples[i]=Math.random()*2-1;
 }catch(e){}
}

function applyVolume(){
 if(master)master.gain.value=muted?0:Number($("volume").value)/100;
}
$("volume").oninput=applyVolume;

function panConnect(node,pan=0){
 if(!audio||!master)return;
 if(audio.createStereoPanner){
  const panner=audio.createStereoPanner();
  panner.pan.value=clamp(pan,-1,1);
  node.connect(panner);
  panner.connect(master);
 }else node.connect(master);
}

function tone(f,d=.2,v=.1,type="sine",end=f,pan=0,delay=0){
 if(!audio||muted)return;
 const o=audio.createOscillator(),a=audio.createGain();
 let t=audio.currentTime+delay;
 o.type=type;
 o.frequency.setValueAtTime(f,t);
 o.frequency.exponentialRampToValueAtTime(Math.max(5,end),t+d);
 a.gain.setValueAtTime(.0001,t);
 a.gain.exponentialRampToValueAtTime(v,t+.012);
 a.gain.exponentialRampToValueAtTime(.0001,t+d);
 o.connect(a);
 panConnect(a,pan);
 o.start(t);o.stop(t+d+.02);
}

function noise(d=.2,v=.08,f=1200,pan=0){
 if(!audio||muted||!noiseBuffer)return;
 const n=audio.createBufferSource();
 const filter=audio.createBiquadFilter();
 const a=audio.createGain();
 n.buffer=noiseBuffer;
 filter.type="bandpass";
 filter.frequency.value=f;
 filter.Q.value=.8;
 a.gain.value=v;
 a.gain.exponentialRampToValueAtTime(.0001,audio.currentTime+d);
 n.connect(filter);
 filter.connect(a);
 panConnect(a,pan);
 n.start(0,Math.random()*.7);
 n.stop(audio.currentTime+d);
}

function clickSound(){
 let angle=Math.atan2(monster.y-player.y,monster.x-player.x)-player.a;
 let pan=Math.sin(angle);
 let v=clamp(.25/(dist(player,monster)+.6),.025,.14);
 tone(460,.075,v,"triangle",112,pan);
 tone(330,.065,v*.9,"triangle",90,pan,.14);
 tone(530,.07,v,"triangle",130,pan,.32);
 noise(.13,v*.65,800,pan);
}

function sonarSound(){
 tone(970,1.3,.17,"sine",930);
 tone(485,.85,.075,"sine",470);
 tone(930,.7,.045,"sine",890,0,.4);
}

function say(who,text,duration=4.5,voice=false){
 $("speaker").textContent=who;
 $("line").textContent=text;
 $("message").style.opacity=1;
 messageTime=duration;
 if(voice&&$("voice").checked&&!muted&&"speechSynthesis"in window){
  try{
   speechSynthesis.cancel();
   let u=new SpeechSynthesisUtterance(text);
   u.rate=.9;
   u.pitch=who.includes("ADRIAN")?1.1:who.includes("CITY SIGNAL")?.75:.89;
   u.volume=Number($("volume").value)/100;
   speechSynthesis.speak(u);
  }catch(e){}
 }
}

function radio(text){
 noise(.38,.1,2200);
 say("RADIO // ELENA COLE",text,5.5,true);
}

function scare(id){
 if(scares[id])return;
 scares[id]=true;
 if(!$("noflash").checked)flash=.23;
 if(!$("reduced").checked)shake=.48;
 noise(.8,.14,500);
 tone(105,.65,.22,"sawtooth",28);
}

function stopVoice(){
 if("speechSynthesis"in window)speechSynthesis.cancel();
}

/* ==========================================================
   GAME INITIALIZATION
========================================================== */

function generateStationVariation() {

    // Restore original machinery islands.

    for (let y = 0; y < MH; y++) {
        for (let x = 0; x < MW; x++) {

            if (grid[y][x] === 2) {
                grid[y][x] = 0;
            }
        }
    }

    const candidateGroups = [

        [
            [2, 2],
            [5, 2],
            [5, 4]
        ],

        [
            [12, 2],
            [14, 2],
            [15, 4]
        ],

        [
            [22, 2],
            [24, 2],
            [24, 4]
        ],

        [
            [12, 9],
            [14, 9],
            [12, 11]
        ],

        [
            [22, 9],
            [22, 8],
            [25, 8]
        ],

        [
            [2, 18],
            [5, 18],
            [5, 16]
        ],

        [
            [12, 18],
            [14, 16],
            [12, 16]
        ],

        [
            [24, 16],
            [22, 16],
            [24, 18]
        ]
    ];

    for (const group of candidateGroups) {

        const index = Math.floor(
            seededRandom() * group.length
        );

        const [x, y] = group[index];

        grid[y][x] = 2;
    }

    bakeStationLighting();
}

function reset(){
 bite=null;
worldSeed = Math.floor(
    Math.random() * 4294967295
);

generateStationVariation();

 player={
  x:3.5,y:10.5,a:0,pitch:0,
  noise:0,battery:100,torch:true,
  supplies:3,bob:0,crouching:false,moving:false
 };
 monster={
  x:23.5,y:17.5,state:"dormant",target:null,
  timer:0,active:false,path:[],repath:0,
  goalKey:"",lastSeen:null,wait:0,
  chaseCooldown:0,searchTarget:null
 };

 objects=[
  {x:1.65,y:10.5,type:"pod",name:"ESCAPE POD"},
  {x:24.4,y:10.5,type:"relay",name:"POWER RELAY"},
  {x:22.2,y:11.8,type:"flood",name:"FLOOD CONTROL"},
  {x:13.5,y:10.5,type:"trap",name:"CONTAINMENT CONTROL"},
  {x:24.2,y:9.1,type:"body",name:"PERSONNEL RECORD"}
 ];

 const rooms=shuffle([0,1,2,6,7,8]);
 for(let i=0;i<rooms.length;i++){
  const s=sectors[rooms[i]];
  const pos=choose([
   {x:s.x+.6,y:s.y},
   {x:s.x-.5,y:s.y+.4},
   {x:s.x,y:s.y-.6}
  ]);
  objects.push({
   x:pos.x,y:pos.y,
   type:i<3?"cell":"log",
   name:i<3?"POWER CELL":"VARGA RECORDING",
   done:false
  });
 }

 lockers=[
  {x:1.5,y:4.5},{x:11.5,y:4.4},
  {x:21.5,y:2.1},{x:5.1,y:8.6},
  {x:15.3,y:8.6},{x:25.1,y:11.9},
  {x:1.6,y:16.2},{x:15.3,y:18.5},
  {x:21.5,y:18.5}
 ].map(o=>({...o,type:"locker",name:"HIDE IN LOCKER"}));

 events=[];decoys=[];
 hidden=false;activeLocker=null;
 time=0;cells=0;logs=0;power=false;trapped=false;
 sonarAge=100;sonarCD=0;
 danger=0;shake=0;flash=0;
 nextClick=0;footstep=0;voiceCooldown=0;
 messageTime=0;storyEvent=null;nearby=null;
 crouchToggle=false;mapOpen=false;
 stats={pulses:0,decoys:0,chases:0,ran:false};
 scares={};keys={};
 difficulty=$("difficulty").value;
 joystick={x:0,y:0};
 monsterGuideTime=0;
 $("map").style.display="none";
 $("message").style.opacity=0;
 $("danger").style.opacity=0;
 $("prompt").style.display="none";
 $("damage").style.opacity=0;
 $("flash").style.opacity=0;
 $("debug").style.display=debug?"block":"none";
}

reset();

function capture(){
 if(!mobile&&canvas.requestPointerLock){
  try{
   const r=canvas.requestPointerLock();
   if(r&&r.catch)r.catch(()=>{});
  }catch(e){}
 }
}
function release(){
 if(document.pointerLockElement)document.exitPointerLock();
}

function start(){
 audioInit();stopVoice();reset();mapPinned=false;
 for(let id of ["menu","pauseScreen","endScreen",
 "recordScreen","settingsScreen","helpScreen"])hide(id);
 mode="playing";
 $("hud").style.display="block";
 $("touch").style.display=mobile?"block":"none";
 capture();
 say("CITY SIGNAL","Life signs detected: one. Activate sonar with SPACE.",6,true);
 storyEvent={at:7,action:()=>{
  radio("Adrian? Thank God. I thought I was the only one left.");
 }};
}

function mainMenu(){
 mode="menu";release();stopVoice();reset();
 for(let id of ["pauseScreen","endScreen","recordScreen",
 "settingsScreen","helpScreen"])hide(id);
 $("hud").style.display="none";
 $("touch").style.display="none";
 show("menu");updateEndings();
}

function pause(){
 if(mode!=="playing")return;
 mode="paused";keys={};joystick={x:0,y:0};
 release();show("pauseScreen");
 $("touch").style.display="none";
 if("speechSynthesis"in window)speechSynthesis.pause();
}
function resume(){
 hide("pauseScreen");mode="playing";
 $("touch").style.display=mobile?"block":"none";
 capture();
 if("speechSynthesis"in window)speechSynthesis.resume();
}

function openRecord(title,text,callback=null){
 mode="record";keys={};release();
 $("touch").style.display="none";
 $("recordTitle").textContent=title;
 $("recordText").textContent=text;
 $("recordScreen").afterClose=callback;
 show("recordScreen");
 noise(.3,.09,2000);
}

function closeRecord(){
 if(mode!=="record")return;
 hide("recordScreen");
 mode="playing";
 $("touch").style.display=mobile?"block":"none";
 capture();
 const cb=$("recordScreen").afterClose;
 $("recordScreen").afterClose=null;
 if(cb)cb();
}

function finish(id,title,text){
 if(mode==="ended")return;
 mode="ended";release();stopVoice();
 $("hud").style.display="none";
 $("touch").style.display="none";
 $("map").style.display="none";
 $("damage").style.opacity=0;
 $("flash").style.opacity=0;

 if(id!=="lost"&&!endingHistory.includes(id)){
  endingHistory.push(id);
  try{
   localStorage.setItem("deadSignalEndings",JSON.stringify(endingHistory));
  }catch(e){}
 }

 $("endTag").textContent=id==="lost"?
 "CONNECTION TERMINATED":"ENDING UNLOCKED // "+endingHistory.length+" OF 3";
 $("endTitle").textContent=title;
 $("endText").textContent=text;

 let rating=id==="lost"?"—":
 stats.chases===0&&stats.pulses<12?"S":
 stats.chases<3?"A":stats.chases<6?"B":"C";

 const rows=[
  ["Time",formatTime(time)],
  ["Power cells",cells+" / 3"],
  ["Recordings",logs+" / 3"],
  ["Sonar pulses",stats.pulses],
  ["Decoys used",stats.decoys],
  ["Times chased",stats.chases],
  ["Survival rating",rating]
 ];
 $("results").innerHTML=rows.map(r=>
  `<div class="row"><span>${r[0]}</span><span>${r[1]}</span></div>`
 ).join("");

 show("endScreen");
 if(id==="lost"){
  noise(1,.18,380);
  tone(130,1.4,.2,"sawtooth",23);
 }else{
  tone(210,2,.09,"sine",75);
 }
 updateEndings();
}

/* ==========================================================
   SONAR AND PLAYER INTERACTION
========================================================== */

function emit(x,y,range,kind){
 if(!monster.active||trapped)return;
 events.push({x,y,range,kind,life:1});
}

function scan(){
 if(mode!=="playing"||hidden||sonarCD>0)return;
 sonarOrigin={x:player.x,y:player.y};
 sonarAge=0;sonarCD=3.5;stats.pulses++;
 sonarSound();
 emit(player.x,player.y,22,"sonar");
 mapOpen=true;$("map").style.display="block";
 

 if(stats.pulses===1){
  say("SCANNER","Yellow: power cells. Blue: recordings. Red: movement.",5);
 }else if(stats.pulses===2&&!monster.active){
  scare("silhouette");
  say("ADRIAN","Something just moved.",3.5);
 }
}

function throwDecoy(){
 if(hidden||mode!=="playing")return;
 if(player.supplies<=0){
  say("ADRIAN","No echo decoys remaining.",2);
  return;
 }
 let x=player.x,y=player.y;
 for(let i=0;i<65;i++){
  let nx=x+Math.cos(player.a)*.085;
  let ny=y+Math.sin(player.a)*.085;
  if(wall(nx,ny))break;
  x=nx;y=ny;
 }
 player.supplies--;stats.decoys++;
 decoys.push({x,y,remaining:5,next:0});
 tone(860,.11,.08,"triangle",350);
 say("SCANNER","Echo decoy deployed.",2);
}

function activateMonster(){
 if(monster.active||trapped)return;
 const options=sectors.filter(s=>dist(s,player)>11);
 const spawn=choose(options.length?options:sectors);
 monster.x=spawn.x;
 monster.y=spawn.y;
 monster.active=true;
 monster.state="investigate";
 monster.target={x:player.x,y:player.y};
 monster.timer=14;
 monster.wait=3;
 monster.repath=0;
 nextClick=1;
}

function updateNearby(){
 nearby=null;
 if(hidden){
  $("prompt").style.display="block";
  $("prompt").textContent="[ E ] EXIT LOCKER";
  return;
 }
 let best=1.55;
 for(const o of [...objects,...lockers]){
  if(o.done)continue;
  let d=dist(o,player);
  if(d>=best||!lineClear(player,o))continue;
  let a=Math.abs(normalize(Math.atan2(o.y-player.y,o.x-player.x)-player.a));
  if(a>1.25&&d>.7)continue;
  best=d;nearby=o;
 }

 $("prompt").style.display=nearby?"block":"none";
 if(nearby)$("prompt").textContent="[ E ] "+nearby.name;
}

const recordings=[
 {
  title:"ELENA // RECORDING 01",
  text:"BEFORE YOU WERE BORN\n\nAdrian, the city is not in the ocean. It is a place that keeps what the world forgets.\n\nThe Listener has no eyes. When you hear wet clicking, stop moving."
 },
 {
  title:"ADRIAN // RECORDING 02",
  text:"1974\n\nIf you are listening to this, I have not been born yet.\n\nIt remembers sounds and plays them back. Do not answer when you hear your own voice."
 },
 {
  title:"ELENA // RECORDING 03",
  text:"2047\n\nI have been protecting something from you. The city built your memories to bring you here. One of them is real.\n\nRestore power, then take these recordings to the central transmitter."
 }
];

function interact(){
 if(bite)return;
 if(mode==="record"){closeRecord();return}
 if(mode!=="playing")return;
 if(hidden){
  hidden=false;activeLocker=null;
  say("ADRIAN","Easy. Keep quiet.",2);
  return;
 }
 updateNearby();
 const o=nearby;
 if(!o)return;

 switch(o.type){
  case "locker":
   hidden=true;activeLocker=o;
   player.noise=0;
   if(monster.active&&monster.state==="chase"&&dist(monster,o)<5&&lineClear(monster,o)){
    setState("investigate",o,8);
    monster.huntLocker=o;
   }else if(monster.state==="chase"){
    setState("search",player,5);
   }
   tone(135,.3,.1,"triangle",55);
   say("ADRIAN","Hold still. Don't make a sound.",3);
   break;

  case "cell":
   o.done=true;cells++;
   tone(710,.25,.1,"triangle",1100);
   if(cells===1){
    activateMonster();
    scare("cell");
    say("ADRIAN","That clicking… something heard me.",4);
   }else if(cells===2){
    radio("You're doing great. I knew you would make it.");
   }else{
    say("CITY SIGNAL","Three cells recovered. Restore eastern reactor power.",5,true);
   }
   emit(o.x,o.y,10,"machine");
   break;

  case "log":{
   o.done=true;
   const r=recordings[logs];
   logs++;
   openRecord(r.title,r.text,()=>{
    if(logs===3){
     scare("truth");
     radio("Adrian? Thank God. I thought I was the only one left.");
    }else{
     say("ADRIAN","I need to find the other recordings.",3);
    }
   });
   break;
  }

  case "body":
   o.done=true;
   openRecord("PERSONNEL // ELENA COLE",
    "MAINTENANCE ENGINEER\nEmployee NR-041\n\nBIOLOGICAL STATUS: DECEASED\nTIME SINCE DEATH: 9 DAYS\n\nLast recorded transmission:\n\n“Adrian? Thank God. I thought I was the only one left.”",
    ()=>{
     scare("truth");
     radio("Adrian? Thank God. I thought I was the only one left.");
    });
   break;

  case "relay":
   if(power){
    say("CITY SIGNAL","Auxiliary power online.",2);break;
   }
   if(cells<3){
    say("CITY SIGNAL","Three power cells required. "+cells+" recovered.",3);
    break;
   }
   power=true;
   activateMonster();
   scare("reactor");
   emit(player.x,player.y,30,"machine");
   monster.state="investigate";
   monster.target={x:player.x,y:player.y};
   monster.timer=18;monster.repath=0;
   tone(42,2,.15,"sawtooth",93);
   openRecord("AUXILIARY POWER ONLINE",
    "Escape pod ready for launch.\n\nOPTION 1: Return to the western docking bay and escape.\n\nOPTION 2: Activate flood control in this room to destroy the station and broadcast a warning.\n\n"+(logs===3?
    "OPTION 3: Use the central containment terminal to trap the Listener.":
    "Additional containment procedure requires all three Varga recordings."),
    ()=>{
     say("UNKNOWN // ADRIAN'S VOICE",
      "Please help me. I'm still down here.",5,true);
    });
   break;

  case "trap":
   if(trapped){
    say("CITY SIGNAL","Containment sealed. Return to your pod.",3);break;
   }
   if(!power){
    say("CITY SIGNAL","Containment offline. Restore reactor power.",3);break;
   }
   if(logs<3){
    say("CITY SIGNAL","Three voice recordings required.",3);break;
   }
   trapped=true;monster.active=false;monster.state="contained";
   events=[];decoys=[];
   openRecord("THE FORGOTTEN CITY // CONTAINMENT",
    "The recordings play through the chamber speakers.\n\nThe Listener follows Elena's voice inside.\n\nYou seal the pressure door.\n\nFor the first time, the clicking stops.\n\nReturn to the western escape pod.");
   break;

  case "pod":
   if(!power){
    say("CITY SIGNAL","Launch unavailable. Restore auxiliary power.",3);
    break;
   }
   if(trapped){
    finish("echo","THE LAST ECHO",
     "The pod rises through the black water.\n\nThe containment chamber remains sealed.\n\nHALCYON: Life signs detected: one.\n\nFor the first time, those words are comforting.\n\nYou survived. The surface is safe.");
   }else{
    clickSound();
    finish("surface","SURFACE",
     "The pod tears free from the city.\n\nSunlight appears through the observation window.\n\nDEPTH: 15 METRES\nLIFE SIGNS DETECTED: ONE\n\nA soft, wet click comes from the seat behind you.\n\nLIFE SIGNS DETECTED: TWO.");
   }
   break;

  case "flood":
   if(!power){
    say("CITY SIGNAL","Emergency flood control requires power.",3);
    break;
   }
   finish("silence","SILENCE",
    "You broadcast Elena's warning and open the emergency flood gates.\n\nThe ocean swallows the city.\n\nJonah's voice begs you not to leave.\n\nYou switch off the radio.\n\nEMERGENCY TRANSMISSION DELIVERED.\n\nThe surface is safe.");
   break;
 }
}

/* ==========================================================
   LISTENER AI
========================================================== */

function findPath(start,target,avoid=true){
 const sx=Math.floor(start.x),sy=Math.floor(start.y);
 const gx=Math.floor(target.x),gy=Math.floor(target.y);
 const startId=sy*MW+sx,goal=gy*MW+gx;
 if(startId===goal)return [{x:target.x,y:target.y}];
 const prev=new Int32Array(MW*MH);
 prev.fill(-1);
 const q=[startId];prev[startId]=startId;
 let head=0;
 while(head<q.length){
  let id=q[head++];
  if(id===goal)break;
  let x=id%MW,y=Math.floor(id/MW);
  for(let [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){
   let nx=x+dx,ny=y+dy;
   if(wall(nx+.5,ny+.5))continue;
   let k=ny*MW+nx;
   if(prev[k]!==-1||(avoid&&k!==goal&&blocked(nx+.5,ny+.5)))continue;
   prev[k]=id;q.push(k);
  }
 }
 if(prev[goal]===-1)return avoid?findPath(start,target,false):[];
 let route=[],cur=goal;
 while(cur!==startId){
  route.push({x:cur%MW+.5,y:Math.floor(cur/MW)+.5});
  cur=prev[cur];
 }
 route.reverse();
 route.push({x:target.x,y:target.y});
 return route;
}

function setState(state,target,timer){
 monster.state=state;
 monster.target=target?{x:target.x,y:target.y}:null;
 monster.timer=timer;monster.repath=0;
 monster.huntLocker=null;
 monster.path=[];
}

function patrol(){
 let choices=sectors.filter(s=>dist(s,monster)>4);
 if((monster.quiet||0)>(difficulty==="hard"?25:difficulty==="easy"?70:45)){
  const near=choices.filter(s=>dist(s,player)>3&&dist(s,player)<9);
  if(near.length)choices=near;
 }
 setState("patrol",choose(choices.length?choices:sectors),24);
}

function updateMonster(dt){
 for(let d of decoys){
  d.remaining-=dt;d.next-=dt;
  if(d.next<=0){
   d.next=1.1;
   emit(d.x,d.y,25,"decoy");
   let angle=Math.atan2(d.y-player.y,d.x-player.x)-player.a;
   tone(700,.13,.07,"triangle",300,Math.sin(angle));
  }
 }
 decoys=decoys.filter(d=>d.remaining>0);

 if(!monster.active||trapped){
  danger=0;return;
 }

 let m=monster;
 m.wait=Math.max(0,m.wait-dt);
 m.timer-=dt;m.repath-=dt;
 m.chaseCooldown=Math.max(0,m.chaseCooldown-dt);
 const distance=dist(m,player);
 danger=clamp(1-distance/8,0,1);

 nextClick-=dt;
 if(nextClick<=0&&distance<10){
  clickSound();
  nextClick=rand(.9,2.8)*(m.state==="chase"?.65:1);
 }

 let strongest=null,score=-Infinity;
 for(let e of events){
  let d=dist(m,e);
  let strength=e.range-d+(e.kind==="decoy"?12:0);
  if(d<e.range&&strength>score){
   strongest=e;score=strength;
  }
 }
 events=[];

 m.quiet=m.state==="chase"?0:(m.quiet||0)+dt;
 m.recover=Math.max(0,(m.recover||0)-dt);
 m.pause=Math.max(0,(m.pause||0)-dt);
 if(strongest&&(m.state!=="retreat"||strongest.kind==="decoy")){
  if(strongest.kind==="decoy"||m.state!=="chase"){
   setState("investigate",strongest,16);
   if(strongest.kind==="decoy")m.chaseCooldown=3.5;
  }
 }

 if(m.wait>0)return;

 const sees=lineClear(m,player);
 // Sight: forward cone. Torch makes you visible farther away, crouching nearer.
 const sight=(player.torch?7.5:4)*(player.crouching?.65:1)*
  (difficulty==="easy"?.75:difficulty==="hard"?1.2:1);
 const inView=!hidden&&sees&&distance<sight&&
  Math.abs(normalize(Math.atan2(player.y-m.y,player.x-m.x)-(m.face||0)))<1.05;
 // Closer targets are noticed faster; awareness fades when sight is broken.
 m.alert=clamp((m.alert||0)+(inView?dt*(.7+2*(1-distance/sight)):-dt*.6),0,1);
 const spotted=inView&&m.alert>=1&&m.chaseCooldown<=0;
 const canHear=!hidden&&m.chaseCooldown<=0&&(
  (player.noise>.7&&distance<6.2)||
  (player.noise>.2&&distance<2.7&&sees)||
  (distance<1.3&&sees)||
  (sonarAge<.5&&distance<5)
 )||spotted;

 if(canHear&&(m.state!=="retreat"||spotted||distance<2)){
  if(m.state!=="chase"){
   stats.chases++;
   tone(78,.48,.12,"sawtooth",36);
  }
  m.state="chase";
  m.target={x:player.x,y:player.y};
  m.lastSeen={...m.target};
  m.heading={x:player.vx||0,y:player.vy||0};
  m.pause=0;
  m.timer=4.8;
  if(m.repath>.25)m.repath=.25;
 }

 if(m.state==="chase"){
  if(spotted||(!hidden&&sees&&distance<5&&player.noise>.1)){
   m.target={x:player.x,y:player.y};m.timer=4.8;
  }
  if(m.timer<=0||hidden){
   const last=m.lastSeen||m,v=m.heading||{x:0,y:0};
   const guess={x:last.x+v.x*1.1,y:last.y+v.y*1.1};
   setState("search",wall(guess.x,guess.y)?last:guess,9);
  }
 }

 if(m.huntLocker&&hidden&&activeLocker===m.huntLocker&&dist(m,m.huntLocker)<.8){
  m.huntLocker=null;hidden=false;activeLocker=null;
  say("ADRIAN","It saw me get in!",3);
  startBite("hand");
  return;
 }

 if(m.state==="investigate"&&
   (m.timer<=0||!m.target||dist(m,m.target)<.52)){
  setState("search",m.target||m,5.5);
 }

 if(m.state==="search"){
  if(m.timer<=0){
   const far=sectors.filter(s=>dist(s,player)>9);
   setState("retreat",choose(far.length?far:sectors),7);
  }else if(!m.target||dist(m,m.target)<.5){
   // Stop to listen, then try a nearby spot. Sometimes it opens lockers.
   m.pause=rand(.5,1.4);
   const odds=difficulty==="easy"?.08:difficulty==="hard"?.3:.18;
   const near=lockers.filter(l=>dist(m,l)<5);
   if(near.length&&Math.random()<odds){
    const l=choose(near);
    m.target={x:l.x,y:l.y};m.huntLocker=l;
   }else{
    const x=m.x+rand(-4,4),y=m.y+rand(-4,4);
    m.target=canStand(x,y)?{x,y}:{...choose(sectors.filter(a=>dist(m,a)<8).concat([{x:m.x,y:m.y}]))};
   }
   m.repath=0;
  }
 }

 if(m.state==="retreat"&&m.timer<=0)patrol();

 if(m.state==="patrol"&&
  (!m.target||dist(m,m.target)<.6||m.timer<=0)){
  if(Math.random()<.5)m.pause=rand(.8,2);
  patrol();
 }

 if(!m.target)patrol();

 if(m.huntLocker&&dist(m,m.huntLocker)<.8&&!hidden)m.huntLocker=null;
 if(m.pause>0&&m.state!=="chase")m.face=(m.face||0)+Math.sin(time*2.5)*dt*2.5;

 if(m.repath<=0){
  m.path=findPath(m,m.target);
  m.repath=m.state==="chase"?.25:.75;
 }

 while(m.path.length&&dist(m,m.path[0])<.12)m.path.shift();

 const step=m.path[0];
 if(step){
  let dx=step.x-m.x,dy=step.y-m.y;
  let d=Math.hypot(dx,dy);
  let speed=m.state==="chase"?2.65:
   m.state==="investigate"?1.7:
   m.state==="search"?1.05:
   m.state==="retreat"?1.4:.95;

  speed*=difficulty==="easy"?.72:difficulty==="hard"?1.25:1;
  speed*=power?1.12:1;
  // Mercy after repeated chases; halt while listening, winding up or recovering.
  speed*=1-Math.min(.12,Math.max(0,stats.chases-3)*.03);
  if((m.pause>0&&m.state!=="chase")||m.windup>0||m.recover>0)speed=0;
  if(bite&&bite.phase==="bleed"&&bite.t<3)speed=0;
  if(d>.01){
   let v=Math.min(d,speed*dt);
   let nx=m.x+dx/d*v,ny=m.y+dy/d*v;
   if(!wall(nx,m.y))m.x=nx;
   if(!wall(m.x,ny))m.y=ny;
   m.face=Math.atan2(dy,dx);
  }
 }

 // Stuck check: trying to travel but going nowhere means pick a new route.
 m.stuckTime=(m.stuckTime||0)+dt;
 if(m.stuckTime>3){
  if(m.anchor&&dist(m,m.anchor)<.2&&!(m.pause>0||m.recover>0))patrol();
  m.anchor={x:m.x,y:m.y};m.stuckTime=0;
 }

 if(!bite){
  const reach=!hidden&&lineClear(m,player)?dist(m,player):9;
  if(m.windup>0){
   m.windup-=dt;
   if(m.windup<=0){
    if(reach<.75)startBite("hand");
    else m.recover=1.3;
   }
  }else if(reach<.9&&!(m.recover>0)){
   m.windup=difficulty==="easy"?.6:difficulty==="hard"?.3:.45;
   tone(240,.4,.16,"sawtooth",70);
  }
 }else if(!hidden&&dist(m,player)<.48&&lineClear(m,player)){
  if(!bite);
  else if(bite.phase==="bleed"&&bite.t>3)startBite("eaten");
 }
}

/* ==========================================================
   MOVEMENT AND GAME UPDATE
========================================================== */

function move(dt){
 const p=player;
 if(hidden){
  p.vx=p.vy=0;p.noise=0;p.moving=false;return;
 }

 p.crouching=!!(keys.ControlLeft||keys.ControlRight||
  keys.KeyC||crouchToggle);

 const running=(keys.ShiftLeft||keys.ShiftRight)&&!p.crouching;
 const wet=puddleAt(p.x,p.y);
 const speed=(p.crouching?1.15:running?3.65:2.15)*(wet?.5:1)*(bite?.7:1);

 let f=(keys.KeyW?1:0)-(keys.KeyS?1:0)-joystick.y;
 let s=(keys.KeyD?1:0)-(keys.KeyA?1:0)+joystick.x;
 if(keys.ArrowUp)f++;
 if(keys.ArrowDown)f--;
 if(keys.ArrowLeft)p.a-=dt*2.2;
 if(keys.ArrowRight)p.a+=dt*2.2;

 let length=Math.max(1,Math.hypot(f,s));
 // Speed builds and fades instead of starting and stopping instantly.
 const ease=1-Math.exp(-dt*(f||s?11:15));
 p.vx=(p.vx||0)+((Math.cos(p.a)*f-Math.sin(p.a)*s)/length*speed-(p.vx||0))*ease;
 p.vy=(p.vy||0)+((Math.sin(p.a)*f+Math.cos(p.a)*s)/length*speed-(p.vy||0))*ease;

 let oldX=p.x,oldY=p.y;
 if(canStand(p.x+p.vx*dt,p.y)&&!blocked(p.x+p.vx*dt,p.y))p.x+=p.vx*dt;else p.vx=0;
 if(canStand(p.x,p.y+p.vy*dt)&&!blocked(p.x,p.y+p.vy*dt))p.y+=p.vy*dt;else p.vy=0;

 p.moving=Math.hypot(p.x-oldX,p.y-oldY)>dt*.15;
 p.noise=p.moving?(p.crouching?.055:running?1:.31):0;
 if(getArea()==="REACTOR"&&p.moving)p.noise*=1.35;
 if(wet&&p.moving)p.noise=Math.min(1,p.noise*1.5);

 if(p.moving){
  // One foot lands each time the stride phase passes a multiple of PI.
  const before=Math.floor(p.bob/PI);
  p.bob+=Math.hypot(p.x-oldX,p.y-oldY)/(p.crouching?.83:1.02)*PI;
  if(running)stats.ran=true;
  if(Math.floor(p.bob/PI)>before){
   emit(p.x,p.y,p.crouching?.9:running?10:3.6,"footstep");
   tone(running?62:50,.105,p.crouching?.012:.05,"triangle",29);
   noise(.07,p.crouching?.009:.024,300);
   if(wet){noise(.25,p.crouching?.03:.09,1700);tone(420,.09,.03,"sine",140);emit(p.x,p.y,p.crouching?2:running?12:6,"footstep")}
   if(getArea()==="REACTOR")noise(.17,.05,1400);
  }
 }

 const ease2=rate=>1-Math.exp(-dt*rate);
 p.sway=(p.sway||0)+((p.moving?1:0)-(p.sway||0))*ease2(8);
 p.eye=(p.eye??.53)+((p.crouching?.32:.53)-(p.eye??.53))*ease2(10);
 // Out of breath builds while running and recovers slowly.
 p.exert=clamp((p.exert||0)+(p.moving&&running?dt*.22:-dt*.1),0,1);
 p.breath=(p.breath||0)+dt*(1.6+p.exert*4);
 const turn=clamp(normalize(p.a-(p.lastA??p.a))/dt,-4,4);p.lastA=p.a;
 p.lag=(p.lag||0)+(turn-(p.lag||0))*ease2(9);

 if(p.torch){
  p.battery=Math.max(0,p.battery-dt*.31);
  if(p.battery<=0)p.torch=false;
 }else{
  p.battery=Math.min(100,p.battery+dt*.22);
 }
}

function updateHUD(){
 $("clock").textContent=formatTime(time)+" // 3000 M";
 $("area").textContent="UNDERCITY // "+getArea();
 let objective=!stats.pulses?"Activate sonar [SPACE].":
  cells<3?"Recover three power cells. Use sonar to locate them.":
  !power?"Restore power at the eastern reactor.":
  trapped?"Return to the western escape pod.":
  "Escape west, flood the reactor, or investigate containment.";

 $("task").textContent=objective;
 $("inventory").textContent=
  "CELLS "+cells+"/3  ·  LOGS "+logs+"/3";

 const noiseLevel=player.noise>.7?"HIGH":player.noise>.15?"LOW":"SILENT";
 $("status").innerHTML=
  "TORCH "+Math.floor(player.battery)+"% · "+
  (player.torch?"ON":"OFF")+"<br>"+
  "SONAR "+(sonarCD>0?sonarCD.toFixed(1)+"s":"READY")+
  " · DECOYS "+player.supplies+"<br>"+
  (hidden?"HIDDEN":player.crouching?"CROUCHING":"NOISE "+noiseLevel);

 $("danger").style.opacity=
  monster.active&&danger>.45&&!trapped?1:0;
 $("danger").textContent=
  monster.state==="chase"?"⚠ RUN OR HIDE":
  danger>.7?"… CLICK … CLICK …":"MOVEMENT DETECTED";

 $("damage").style.opacity=hidden?0:danger*.4;
 $("flash").style.opacity=flash;

 if(debug){
  $("debug").innerHTML="LISTENER // "+monster.state.toUpperCase()+
   "<br>DISTANCE: "+dist(player,monster).toFixed(1)+
   "<br>NOISE: "+player.noise.toFixed(2)+
   "<br>POSITION: "+player.x.toFixed(1)+", "+player.y.toFixed(1);
 }
}
/* ==========================================================
   PROCEDURAL HORROR AUDIO DIRECTOR
========================================================== */

let nextAmbientEvent = 6;
let heartbeatTimer = 0;
let breathingTimer = 0;

function updateHorrorAudio(dt) {

    if (!audio || muted) return;

    nextAmbientEvent -= dt;
    heartbeatTimer -= dt;
    breathingTimer -= dt;

    if (nextAmbientEvent <= 0) {

        nextAmbientEvent = rand(7, 18);

        const side = rand(-1, 1);

        const event = Math.floor(
            Math.random() * 5
        );

        switch (event) {

            case 0:

                // Station hull under pressure.

                tone(
                    61,
                    2.3,
                    .055,
                    "triangle",
                    31,
                    side
                );

                noise(1.2, .028, 220, side);

                break;

            case 1:

                // Water dripping from the ceiling.

                tone(
                    1100,
                    .13,
                    .035,
                    "sine",
                    430,
                    side
                );

                tone(
                    830,
                    .11,
                    .02,
                    "sine",
                    310,
                    side,
                    .23
                );

                break;

            case 2:

                // A loose metal object shifting.

                tone(
                    245,
                    .39,
                    .032,
                    "triangle",
                    117,
                    side
                );

                noise(.27, .047, 1700, side);

                break;

            case 3:

                // Distant steam release.

                noise(
                    1.25,
                    .043,
                    2400,
                    side
                );

                break;

            case 4:

                // Distant machinery.

                tone(
                    85,
                    1.8,
                    .043,
                    "sine",
                    57,
                    side
                );

                break;
        }
    }

    // Fear-responsive heartbeat.

    if (
        danger > .24 &&
        heartbeatTimer <= 0 &&
        !trapped
    ) {

        heartbeatTimer =
            1.14 - danger * .65;

        const amount =
            .027 + danger * .075;

        tone(
            72,
            .15,
            amount,
            "sine",
            35
        );

        tone(
            61,
            .13,
            amount * .72,
            "sine",
            31,
            0,
            .16
        );
    }

    // Adrian's breathing.

    if (breathingTimer <= 0) {

        const fear = Math.min(
            1,
            danger + player.noise * .3
        );

        breathingTimer =
            3.8 - fear * 2.2;

        const volume =
            .009 + fear * .033;

        noise(
            .56,
            volume,
            650
        );

        tone(
            115,
            .45,
            volume * .18,
            "sine",
            85
        );
    }
}

function update(dt){
 time+=dt;
 sonarAge+=dt;
 sonarCD=Math.max(0,sonarCD-dt);
 flash=Math.max(0,flash-dt*.65);
 shake=Math.max(0,shake-dt);
 monsterGuideTime+=dt;
 if(bite&&updateBite(dt))return;
 voiceCooldown-=dt;

 if(mapOpen&&sonarAge>3.1&&!keys.Tab&&!mapPinned){
  mapOpen=false;$("map").style.display="none";
 }

 move(dt);
 updateMonster(dt);

 if(mode!=="playing")return;
 updateNearby();
 updateHUD();

 if(storyEvent&&time>=storyEvent.at){
  const event=storyEvent;storyEvent=null;
  event.action();
 }

 if(monster.active&&!trapped&&time>40&&voiceCooldown<=0){
  voiceCooldown=rand(38,70);
  if(Math.random()<.55&&!hidden){
   radio(choose([
    "You're doing great. I knew you would make it.",
    "Adrian? Thank God. I thought I was the only one left.",
    "Keep moving. Just follow my voice."
   ]));
  }
 }

 if(messageTime>0){
  messageTime-=dt;
  if(messageTime<=0)$("message").style.opacity=0;
 }
 if(ambient&&audio){
  let target=.035+danger*.035+(power?.015:0);
  ambient.gain.setTargetAtTime(target,audio.currentTime,.3);
 }
}

/* ==========================================================
   RAYCASTING RENDERER
========================================================== */

function castRay(dx,dy){
 let x=Math.floor(player.x),y=Math.floor(player.y);
 let deltaX=Math.abs(1/(dx||.000001));
 let deltaY=Math.abs(1/(dy||.000001));
 let stepX=dx<0?-1:1,stepY=dy<0?-1:1;

 let sideX=dx<0?(player.x-x)*deltaX:(x+1-player.x)*deltaX;
 let sideY=dy<0?(player.y-y)*deltaY:(y+1-player.y)*deltaY;
 let side=0,d=0;

 for(let i=0;i<65;i++){
  if(sideX<sideY){
   d=sideX;sideX+=deltaX;x+=stepX;side=0;
  }else{
   d=sideY;sideY+=deltaY;y+=stepY;side=1;
  }
  if(wall(x,y))break;
 }

 let hx=player.x+dx*d,hy=player.y+dy*d;
 let u=side===0?hy:hx;
 return {
  d:Math.max(.025,d),
  u:u-Math.floor(u),side,hx,hy,
  type:grid[y]?.[x]||1
 };
}

function gradient(x1,y1,x2,y2,colors){
 const g=ctx.createLinearGradient(x1,y1,x2,y2);
 colors.forEach((c,i)=>g.addColorStop(i/(colors.length-1),c));
 return g;
}

/* ----------------------------------------------------------
   VISUAL EFFECTS
---------------------------------------------------------- */

const buffer=()=>{const c=document.createElement("canvas");return {c,g:c.getContext("2d")}};
const mirrorBuf=buffer(),bloomBuf=buffer(),blurBuf=buffer();
let blurAngle=0,blurReady=false;

function fit(b,w,h){
 if(b.c.width===w&&b.c.height===h)return false;
 b.c.width=w;b.c.height=h;return true;
}

// Hard-surface panels, bevels and bolts, then a glossy clear coat.
function drawMachinery(x,hit,top,wh,fall,dx,dy){
 const u=hit.u,px=(c,a,b)=>{ctx.fillStyle=c;ctx.fillRect(x,top+wh*a,2,Math.max(1,wh*b))};
 const light=`rgba(170,215,220,${fall*.65})`,dark=`rgba(0,4,7,${.35+fall*.45})`;
 if(u<.07)px(light,0,1);
 else if(u>.93)px(dark,0,1);
 else if(u>.14&&u<.86){
  px(dark,.2,.54);
  px(light,.74,.014);
  px(dark,.18,.022);
  if(u<.17)px(dark,.2,.54);
  if(u>.83)px(light,.2,.54);
  if((u>.19&&u<.215)||(u>.785&&u<.81)){px(light,.23,.022);px(light,.69,.022)}
  for(let i=0;i<5;i++)if(u>.28&&u<.72){px(dark,.34+i*.07,.03);px(light,.37+i*.07,.008)}
 }
 // Clear coat: highlight moves with the viewer and grows at grazing angles.
 const along=hit.side?player.x-Math.floor(hit.hx):player.y-Math.floor(hit.hy);
 const spot=clamp(along,.1,.9),facing=Math.abs(hit.side?dy:dx)/Math.hypot(dx,dy);
 const gloss=Math.exp(-((u-spot)**2)/.004)*.5+Math.pow(1-facing,3)*.35;
 ctx.fillStyle=`rgba(205,245,255,${gloss*(.25+fall)})`;
 ctx.fillRect(x,top,2,wh);
}

// Mirror every wall column into the wet floor.
function drawReflections(hz,projection,cameraHeight){
 if(mode==="playing"&&ENGINE.fps<28)slow=true;
 if(slow)return;
 fit(mirrorBuf,W>>1,H>>1);
 mirrorBuf.g.drawImage(canvas,0,0,W>>1,H>>1);
 ctx.save();
 ctx.scale(1,-1);
 ctx.globalAlpha=.3;
 const kx=(W>>1)/W,ky=(H>>1)/H;
 for(let x=0;x<W;x+=4){
  const wh=projection/depth[x];
  const bottom=hz+wh*cameraHeight;
  const h=Math.min(wh*.8,bottom-Math.max(0,hz-wh*(1-cameraHeight)),H-bottom);
  ctx.globalAlpha=.08+.45*Math.pow(1-cameraHeight/Math.hypot(cameraHeight,depth[x]),3);
  if(h>=1)ctx.drawImage(mirrorBuf.c,x*kx,(bottom-h)*ky,4*kx,h*ky,x,-bottom-h,4,h);
 }
 ctx.restore();
}

// Light shafts falling from the ceiling lamp of each room.
function drawGodRays(hz,projection,cameraHeight){
 const ca=Math.cos(player.a),sa=Math.sin(player.a);
 ctx.save();
 ctx.globalCompositeOperation="lighter";
 for(const l of sectors){
  const dx=l.x-player.x,dy=l.y-player.y;
  const f=dx*ca+dy*sa,side=-dx*sa+dy*ca;
  if(f<.5||f>11||!lineClear(player,l))continue;
  const sx=W/2+side/f*projection;
  const top=hz-projection*(1-cameraHeight)/f,bottom=hz+projection*cameraHeight/f;
  const spread=projection/f;
  const colour=l.name==="HYDROPONICS"?"255,170,70":l.name==="REACTOR"?"255,110,80":"120,225,235";
  const a=(power?.1:.065)*Math.min(1,f-.5)*(1-f/11);
  const g=ctx.createLinearGradient(0,top,0,bottom);
  g.addColorStop(0,`rgba(${colour},${a})`);
  g.addColorStop(1,`rgba(${colour},0)`);
  ctx.fillStyle=g;
  for(let i=-1;i<=1;i++){
   const sway=Math.sin(time*.6+i*2+l.x)*spread*.04;
   for(const w of [1,.55]){
    ctx.beginPath();
    ctx.moveTo(sx+(i*.08-.03*w)*spread,top);
    ctx.lineTo(sx+(i*.08+.03*w)*spread,top);
    ctx.lineTo(sx+(i*.3+.12*w)*spread+sway,bottom);
    ctx.lineTo(sx+(i*.3-.12*w)*spread+sway,bottom);
    ctx.fill();
   }
  }
 }
 ctx.restore();
}

let slow=false,nextDread=8,nextBreath=0,lastSeen=-99,nextDrip=0,nextGust=4;

// Darkness, failing torch, heartbeat, watching eyes and distant noises.
function drawHorror(){
 const calm=$("noflash").checked,playing=mode==="playing";
 const torch=player.torch&&player.battery>0;
 const dying=!calm&&torch&&hash(Math.floor(time*11),7)>(danger>.3?.8:.965);
 const reach=Math.max(W,H)*(torch&&!dying?.55:.3);
 const g=ctx.createRadialGradient(W/2,H*.52,reach*.08,W/2,H*.52,reach);
 g.addColorStop(0,`rgba(0,0,3,${dying?.6:torch?.06:.45})`);
 g.addColorStop(.5,"rgba(0,0,3,.62)");
 g.addColorStop(1,"rgba(0,0,2,.95)");
 ctx.save();
 ctx.globalAlpha=(sonarAge<3?.65:1)*(gl3d?.62:1);
 ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 ctx.restore();

 if(!playing){nextDread=8;return}

 if(danger>.05){
  const beat=calm?.6:Math.pow(Math.abs(Math.sin(time*(3+danger*4))),6);
  const r=ctx.createRadialGradient(W/2,H/2,Math.min(W,H)*.3,W/2,H/2,Math.max(W,H)*.65);
  r.addColorStop(0,"rgba(90,0,0,0)");
  r.addColorStop(1,`rgba(120,0,0,${danger*(.25+beat*.45)})`);
  ctx.fillStyle=r;ctx.fillRect(0,0,W,H);
 }

 if(time>nextDrip||nextDrip>time+5){
  for(const [x,y] of puddles){
   const gap=Math.hypot(x-player.x,y-player.y);
   if(gap<5){tone(rand(900,1300),.07,.05*(1-gap/5),"sine",500,Math.sin(Math.atan2(y-player.y,x-player.x)-player.a));break}
  }
  nextDrip=time+rand(.5,1.4);
 }
 if(time>nextGust||nextGust>time+20){noise(2.5,.025,rand(250,500),rand(-1,1));nextGust=time+rand(8,15)}

 // The creature: wet breathing from its direction, and a shock when first sighted.
 if(monster.active&&!trapped){
  const gap=dist(player,monster);
  const angle=normalize(Math.atan2(monster.y-player.y,monster.x-player.x)-player.a);
  if(gap<7&&(time>nextBreath||nextBreath>time+10)){
   const muffled=!lineClear(player,monster);
   noise(.7,.09*(1-gap/8)*(muffled?.35:1),muffled?160:420,Math.sin(angle));
   nextBreath=time+(monster.state==="chase"?.8:2.4);
  }
  if(gap<6&&Math.abs(angle)<.55&&!hidden&&lineClear(player,monster)){
   if(time-lastSeen>10||lastSeen>time){
    shake=1;
    tone(620,.5,.16,"sawtooth",70);tone(655,.55,.12,"square",60);noise(.45,.14,2400);
   }
   lastSeen=time;
  }
 }

 // Something watching from the dark, gone as quickly as it came.
 const cycle=time%23,side=hash(Math.floor(time/23),3)>.5?.68:.3;
 const ex=Math.floor(W*side),ey=H*(.49+player.pitch);
 if(!hidden&&time>20&&cycle<1.1&&depth[ex]>3.5){
  ctx.fillStyle=`rgba(255,40,30,${Math.sin(cycle/1.1*Math.PI)*.85})`;
  ctx.fillRect(ex,ey,3,2);ctx.fillRect(ex+9,ey,3,2);
 }

 if(time>nextDread||nextDread>time+40){
  const pan=Math.random()*2-1,pick=Math.random();
  if(pick<.35)tone(rand(55,90),2.2,.09,"sawtooth",32,pan);
  else if(pick<.7)noise(1.4,.06,rand(200,600),pan);
  else for(let i=0;i<3;i++)tone(120,.09,.14,"square",60,pan,i*.42);
  nextDread=time+rand(9,20);
 }
}

// Motion blur while turning or walking, then neon bloom.
function drawPostEffects(){
 drawHorror();
 if(!gl3d)drawBatteryMeter();
 const resized=fit(blurBuf,W,H);
 const turn=Math.abs(normalize(player.a-blurAngle));
 blurAngle=player.a;
 if(mode==="playing"&&blurReady&&!resized&&!$("reduced").checked){
  const amount=Math.min(.55,turn*7+(player.moving?.1:0));
  if(amount>.02){
   ctx.globalAlpha=amount;
   ctx.drawImage(blurBuf.c,0,0);
   ctx.globalAlpha=1;
  }
 }
 blurBuf.g.drawImage(canvas,0,0);
 blurReady=mode==="playing";

 const w=Math.ceil(W/6),h=Math.ceil(H/6),g=bloomBuf.g;
 fit(bloomBuf,w,h);
 g.globalCompositeOperation="source-over";
 g.drawImage(canvas,0,0,w,h);
 g.globalCompositeOperation="multiply";
 g.drawImage(bloomBuf.c,0,0);
 ctx.save();
 ctx.globalCompositeOperation="lighter";
 ctx.globalAlpha=.6;
 ctx.drawImage(bloomBuf.c,0,0,W,H);
 ctx.globalAlpha=.3;
 ctx.drawImage(bloomBuf.c,-6,-6,W+12,H+12);
 ctx.restore();
}

/* ---------- PROCEDURAL SURFACES, PLANTS AND ATMOSPHERE ---------- */

const hash=(a,b)=>{const n=Math.sin(a*127.1+b*311.7)*43758.5453;return n-Math.floor(n)};

// Hydraulic erosion: water droplets carve channels into a tiling silt height map.
const SILT=128,silt=new Float32Array(SILT*SILT);
const at=(x,y)=>((y&127)<<7)|(x&127);
for(let y=0;y<SILT;y++)for(let x=0;x<SILT;x++){
 let v=0;
 for(const [c,a] of [[32,.55],[16,.3],[4,.15]]){
  const gx=Math.floor(x/c),gy=Math.floor(y/c),m=SILT/c;
  const fx=x/c-gx,fy=y/c-gy,n=(i,j)=>hash((gx+i)%m,(gy+j)%m+c);
  v+=a*((n(0,0)*(1-fx)+n(1,0)*fx)*(1-fy)+(n(0,1)*(1-fx)+n(1,1)*fx)*fy);
 }
 silt[at(x,y)]=v;
}
for(let drop=0;drop<3000;drop++){
 let x=Math.floor(hash(drop,1)*SILT),y=Math.floor(hash(drop,2)*SILT),load=0;
 for(let step=0;step<30;step++){
  let bx=x,by=y;
  for(const [i,j] of [[1,0],[-1,0],[0,1],[0,-1]])
   if(silt[at(x+i,y+j)]<silt[at(bx,by)]){bx=x+i;by=y+j}
  const fall=silt[at(x,y)]-silt[at(bx,by)];
  if(fall<=0)break;
  const cut=Math.min(fall*.5,.02);
  silt[at(x,y)]-=cut;load+=cut;x=bx;y=by;
 }
 silt[at(x,y)]+=load;
}

const warmth=(x,y)=>Math.max(0,1-Math.hypot(x-13.5,y-17.5)/5);

// Floor: eroded silt, PBR-style wet and rough patches, occlusion, bounce light, haze.
const floorBuf=buffer();
function drawFloor(hz,projection,cameraHeight,dirX,dirY,planeX,planeY){
 const w=190,h=90,start=Math.max(0,hz);
 if(H-start<2)return;
 fit(floorBuf,w,h);
 const img=floorBuf.g.createImageData(w,h),px=img.data;
 for(let j=0;j<h;j++){
  const d=cameraHeight*projection/Math.max(1,start+(j+.5)*(H-start)/h-hz);
  const haze=1-Math.exp(-d*.12);
  for(let i=0;i<w;i++){
   const cx=2*i/w-1;
   const x=player.x+d*(dirX+planeX*cx),y=player.y+d*(dirY+planeY*cx);
   const n=silt[at(Math.floor(x*40),Math.floor(y*40))];
   const tx=Math.floor(x),ty=Math.floor(y),u=x-tx,v=y-ty;
   let edge=.35;
   if(wall(tx-1,ty))edge=Math.min(edge,u);
   if(wall(tx+1,ty))edge=Math.min(edge,1-u);
   if(wall(tx,ty-1))edge=Math.min(edge,v);
   if(wall(tx,ty+1))edge=Math.min(edge,1-v);
   const ao=.45+edge*1.57;
   const torch=player.torch&&player.battery>0?Math.exp(-cx*cx*4-d*.3):0;
   const gloss=n<.45?Math.pow(torch,3)*90:0;
   const lit=(sampleBakedLight(x,y)*.7+torch)*ao*(.4+n);
   const gold=warmth(x,y),k=(j*w+i)*4;
   px[k]=(40+90*gold)*lit+gloss+haze*8;
   px[k+1]=(58+30*gold)*lit+gloss+haze*24;
   px[k+2]=60*lit+gloss+haze*32;
   px[k+3]=190;
   const wet=puddleAt(x,y);
   if(wet){
    const ring=Math.max(0,Math.sin(wet.d*22-time*7))*(1-wet.d)*70*(.35+torch);
    const sky=wet.d>.86?45:0;
    px[k]=6+ring*.6+sky*.6+haze*8;
    px[k+1]=20+ring+sky+torch*35+haze*22;
    px[k+2]=30+ring*1.2+sky+torch*45+haze*30;
    px[k+3]=235;
   }
  }
 }
 floorBuf.g.putImageData(img,0,0);
 ctx.drawImage(floorBuf.c,0,start,W,H-start);
}

// Walls: pipes, grime, specular, occlusion, golden light and aerial perspective.
function surfaceColumn(x,hit,top,wh,d,fall,cameraX,dx,dy){
 const fill=(c,a,b)=>{ctx.fillStyle=c;ctx.fillRect(x,top+wh*a,2,wh*b+1)};
 const tx=Math.floor(hit.hx+dx*.01),ty=Math.floor(hit.hy+dy*.01),r=hash(tx,ty);
 if(hit.type===1&&r>.55){
  const t=(hit.u-(.2+hash(ty,tx)*.6))/.045;
  if(Math.abs(t)<1){
   const l=Math.sqrt(1-t*t)*fall;
   fill(`rgb(${20+l*110|0},${24+l*95|0},${26+l*80|0})`,0,1);
   fill("#05090c",.3,.025);fill("#05090c",.66,.025);
  }
 }
 const n=silt[at(Math.floor(hit.u*128)+tx*37,ty*53)];
 if(n<.48)fill(`rgba(38,20,8,${(.48-n)*1.3})`,.35+n*.5,.65-n*.5);
 if(hash(Math.floor(hit.u*90),tx+ty)>.96)fill(`rgba(180,205,210,${fall*.25})`,.4+n*.3,.08);
 if(player.torch&&player.battery>0){
  const facing=Math.abs(hit.side?dy:dx)/Math.hypot(dx,dy);
  const spec=Math.pow(facing,4+n*40)*Math.exp(-cameraX*cameraX*6)*fall;
  fill(`rgba(215,240,235,${spec*(1-n)*.45})`,.12,.7);
 }
 const gold=warmth(hit.hx,hit.hy);
 if(gold>0)fill(`rgba(255,150,45,${gold*.22})`,0,1);
 for(let i=0;i<3;i++){
  fill("rgba(0,3,6,.17)",0,.14-i*.04);
  fill("rgba(0,3,6,.2)",.86+i*.04,.14-i*.04);
 }
 fill(`rgba(22,62,76,${(1-Math.exp(-d*.09))*.6})`,0,1);
}

// Instanced foliage: one frond image reused everywhere, swayed by the current.
function frond(stem,leaf){
 const b=buffer();fit(b,64,96);
 const g=b.g;g.lineWidth=2;
 for(let i=0;i<5;i++){
  const tip=8+i*12,high=4+hash(i,9)*30;
  g.strokeStyle=stem;g.beginPath();g.moveTo(32,96);g.quadraticCurveTo(32,50,tip,high);g.stroke();
  g.fillStyle=leaf;
  for(let j=1;j<6;j++){
   const t=j/6,q=1-t;
   g.beginPath();
   g.ellipse(32*q*q+64*q*t+tip*t*t,96*q*q+100*q*t+high*t*t,7,3,j%2?.6:-.6,0,TAU);
   g.fill();
  }
 }
 return b.c;
}
const leafDark=frond("#173f2b","#2c6b43"),leafGlow=frond("#6a8f30","#c4e05a");
const plants=[];
for(let i=0;i<90;i++){
 const s=i<45?sectors[7]:sectors[i%9];
 let ox=hash(i,3)*4.6-2.3,oy=hash(i,4)*4.6-2.3;
 if(i>=45){if(i%2)ox=Math.sign(ox)*2.3;else oy=Math.sign(oy)*2.3}
 plants.push({x:s.x+ox,y:s.y+oy,size:.18+hash(i,5)*.28,seed:i});
}

function drawFoliage(hz,projection,cameraHeight,inFront){
 const ca=Math.cos(player.a),sa=Math.sin(player.a);
 const list=[];
 for(const q of plants){
  const dx=q.x-player.x,dy=q.y-player.y;
  const f=dx*ca+dy*sa,side=-dx*sa+dy*ca;
  const beast=monster.active?(monster.x-player.x)*ca+(monster.y-player.y)*sa:0;
  if(f>.35&&f<9&&!wall(q.x,q.y)&&(f<beast)===inFront)list.push({q,f,side});
 }
 list.sort((a,b)=>b.f-a.f);
 for(const {q,f,side} of list){
  const sx=W/2+side/f*projection,h=q.size*projection/f,w=h*.66;
  if(sx<0||sx>=W||depth[sx|0]<f)continue;
  ctx.save();
  ctx.translate(sx,hz+cameraHeight*projection/f);
  ctx.transform(1,0,(wind(q.x,q.y)*.22+Math.sin(time*2+q.seed)*.04),1,0,0);
  ctx.globalAlpha=1-f/10;
  ctx.drawImage(leafDark,-w/2,-h,w,h);
  ctx.save();ctx.scale(1,-.8);ctx.globalAlpha*=.3;ctx.drawImage(leafDark,-w/2,-h,w,h);ctx.restore();
  // Subsurface scattering: thin leaves glow when light passes into them.
  const torch=player.torch&&player.battery>0?Math.exp(-((sx/W*2-1)**2)*5-f*.4):0;
  ctx.globalCompositeOperation="lighter";
  ctx.globalAlpha=Math.min(.6,torch*.6+warmth(q.x,q.y)*.25);
  ctx.drawImage(leafGlow,-w/2,-h,w,h);
  ctx.restore();
 }
}

// Volumetric light: gather lamp light in the water along each view ray.
const hazeBuf=buffer();
function drawVolume(projection){
 const n=48;fit(hazeBuf,n,1);
 const g=hazeBuf.g;g.clearRect(0,0,n,1);
 for(let i=0;i<n;i++){
  const c=(2*(i+.5)/n-1)*.7,dx=Math.cos(player.a)-Math.sin(player.a)*c,dy=Math.sin(player.a)+Math.cos(player.a)*c;
  const end=Math.min(9,depth[Math.floor((i+.5)*W/n)]);
  let sum=0,gold=0;
  for(let d=.4;d<end;d+=.4){
   const x=player.x+dx*d,y=player.y+dy*d,l=sampleBakedLight(x,y);
   sum+=l*l*.4;gold+=warmth(x,y)*.4;
  }
  g.fillStyle=`rgba(${90+Math.min(165,gold*80)|0},${190-Math.min(40,gold*15)|0},${200-Math.min(130,gold*60)|0},${Math.min(.14,sum*.035)})`;
  g.fillRect(i,0,1,1);
 }
 ctx.save();
 ctx.globalCompositeOperation="lighter";
 ctx.drawImage(hazeBuf.c,0,0,W,H);
 ctx.restore();
}

/* ---------- MESHES, WEAR, DUST AND PARTICLES ---------- */

// High-poly ceiling fixture: a ribbed lathe mesh, about 1,100 triangles.
const faces=[];
const profile=[[.07,1],[.07,.95],[.17,.94],[.19,.91],[.15,.9],[.24,.87],[.3,.84],[.32,.81],[.29,.8],[.31,.78],[.27,.76],[.2,.77],[.15,.74],[.08,.72],[.01,.715]];
for(let j=0;j<profile.length-1;j++)for(let i=0;i<40;i++){
 const v=(k,n)=>{const a=k/40*TAU,r=profile[n][0]*(k%4?1:1.05);return [Math.cos(a)*r,Math.sin(a)*r,profile[n][1]]};
 faces.push({v:[v(i,j),v(i+1,j),v(i+1,j+1),v(i,j+1)],a:(i+.5)/40*TAU,band:j});
}

function project(x,y,z,hz,projection,cameraHeight){
 const dx=x-player.x,dy=y-player.y,ca=Math.cos(player.a),sa=Math.sin(player.a);
 const f=dx*ca+dy*sa;
 if(f<.2)return null;
 return {f,x:W/2+(dy*ca-dx*sa)/f*projection,y:hz-(z-cameraHeight)*projection/f};
}

function drawMeshes(hz,projection,cameraHeight){
 for(const l of sectors){
  const c=project(l.x,l.y,.85,hz,projection,cameraHeight);
  if(!c||c.f>9||!lineClear(player,l))continue;
  const gold=l.name==="HYDROPONICS",list=[];
  for(const face of faces){
   const nx=Math.cos(face.a),ny=Math.sin(face.a);
   const toX=player.x-l.x,toY=player.y-l.y;
   if(nx*toX+ny*toY<-.2)continue;
   const pts=face.v.map(v=>project(l.x+v[0],l.y+v[1],v[2],hz,projection,cameraHeight));
   if(pts.includes(null))continue;
   const f=(pts[0].f+pts[2].f)/2,mx=(pts[0].x+pts[2].x)/2|0;
   if(mx<0||mx>=W||depth[mx]<f)continue;
   list.push({pts,f,face,lit:Math.max(0,(nx*toX+ny*toY)/Math.hypot(toX,toY))});
  }
  list.sort((a,b)=>b.f-a.f);
  for(const q of list){
   const band=q.face.band,glow=band>=11;
   const k=.25+Math.pow(q.lit,2)*.6+(band%3===0?.15:0);
   ctx.fillStyle=ctx.strokeStyle=glow?(gold?"#ffc56a":"#a5f4ee"):
    `rgb(${(gold?150:80)*k|0},${105*k|0},${(gold?70:118)*k|0})`;
   ctx.lineWidth=.6;
   ctx.beginPath();
   q.pts.forEach((t,i)=>i?ctx.lineTo(t.x,t.y):ctx.moveTo(t.x,t.y));
   ctx.closePath();ctx.fill();ctx.stroke();
  }
 }
}

// Layered paint over rust primer over bare steel, chipped hardest at edges.
function wearColumn(x,hit,top,wh,d,fall){
 if(d>7||wh<20)return;
 const edge=Math.min(hit.u,1-hit.u),sx=Math.floor(hit.u*180+Math.floor(hit.hx+hit.hy)*31);
 for(let i=0;i<64;i++){
  const v=i/64,near=Math.min(edge,Math.abs(v-.13),Math.abs(v-.83),v,1-v);
  const chip=silt[at(sx,i*2)]+near*4.5;
  if(chip>.43)continue;
  ctx.fillStyle=chip<.32?`rgba(150,170,175,${fall*.5})`:`rgba(105,46,24,${.15+fall*.4})`;
  ctx.fillRect(x,top+wh*v,2,wh/64+1);
 }
}

// Golden hour: low amber light on one side of the station, cool shadow on the other.
function goldenColumn(x,hit,top,wh,fall,dx,dy){
 const sunny=hit.side?dy<0:dx>0;
 if(sunny){
  ctx.fillStyle=`rgba(255,148,42,${.05+fall*.16})`;
  ctx.fillRect(x,top+wh*.35,2,wh*.65);
  ctx.fillRect(x,top+wh*.62,2,wh*.38);
 }else{
  ctx.fillStyle="rgba(24,30,80,.12)";
  ctx.fillRect(x,top,2,wh);
 }
}

// World-space dust, sparks and bubbles, all hidden correctly behind walls.
const motes=Array.from({length:mobile?140:320},(_,i)=>({x:hash(i,11)*8,y:hash(i,12)*8,z:hash(i,13),s:hash(i,14)}));
const emitters=[[24.6,9.2,"spark"],[22.4,11.6,"spark"],[1.6,17.2,"spark"],[14.8,11.4,"bubble"],[12.2,16.2,"bubble"],[4.6,4.4,"bubble"]];
const wrap=v=>((v%8)+8)%8-4;

function drawParticles3D(hz,projection,cameraHeight){
 ctx.save();
 ctx.globalCompositeOperation="lighter";
 const dot=(x,y,z,size,colour,alpha)=>{
  const q=project(x,y,z,hz,projection,cameraHeight);
  if(!q||q.x<0||q.x>=W||depth[q.x|0]<q.f)return;
  const r=Math.min(4,size*projection/q.f);
  ctx.fillStyle=`rgba(${colour},${alpha(q)})`;
  ctx.fillRect(q.x-r/2,q.y-r/2,r,r);
 };
 for(const m of motes){
  const x=player.x+wrap(m.x+time*.05+wind(m.y,m.x)*.25-player.x),y=player.y+wrap(m.y+Math.sin(time*.3+m.s*9)*.2-player.y);
  const z=(m.z+time*.012*(m.s-.3)+10)%1;
  dot(x,y,z,.004+m.s*.006,warmth(x,y)>0?"255,200,120":"170,220,225",q=>{
   const torch=player.torch&&player.battery>0?Math.exp(-((q.x/W*2-1)**2)*4):0;
   return Math.max(0,1-q.f/5)*(.15+torch*.55);
  });
 }
 for(const [ex,ey,kind] of emitters){
  if(Math.hypot(ex-player.x,ey-player.y)>9)continue;
  for(let i=0;i<28;i++){
   const t=(time*(kind==="spark"?1.3:.25)+hash(i,21))%1,a=hash(i,22)*TAU;
   if(kind==="spark"){
    if((time+ex)%3>1.2)break;
    const r=t*(.2+hash(i,23)*.5);
    dot(ex+Math.cos(a)*r,ey+Math.sin(a)*r,Math.max(0,.6+t*.3-t*t*1.1),.012,"255,175,60",()=>1-t);
   }else dot(ex+Math.cos(a+time)*.08,ey+Math.sin(a+time)*.08,t,.008+hash(i,23)*.012,"150,220,255",()=>.55*(1-t*.5));
  }
 }
 ctx.restore();
}

/* ---------- AIR CURRENTS, LEAKS, PUDDLES, DETAIL AND INK ---------- */

// Gusting draught: a slow swell plus local turbulence.
const wind=(x,y)=>Math.sin(time*.7+x*.6+y*.3)*.6+Math.sin(time*2.3+y*1.7)*.25+Math.pow(Math.max(0,Math.sin(time*.23)),6)*.8;

// x, y, radius. All sit on open floor.
const puddles=[[7.5,10.9,.75],[18.2,11,.7],[13.9,6.6,.6],[3.9,13.4,.65],[19,3.9,.6],[9,17.8,.8],[23.9,13.6,.6],[13.6,11.6,.55]];
function puddleAt(x,y){
 for(const q of puddles){
  const d=Math.hypot(x-q[0],y-q[1])/(q[2]*(1+.18*Math.sin(Math.atan2(y-q[1],x-q[0])*5+q[0])));
  if(d<1)return {d,q};
 }
 return null;
}

function drawLeaks(hz,projection,cameraHeight){
 ctx.save();
 ctx.lineCap="round";
 const line=(a,b,width,colour)=>{
  const u=project(...a,hz,projection,cameraHeight),v=project(...b,hz,projection,cameraHeight);
  if(!u||!v||u.x<0||u.x>=W||depth[u.x|0]<u.f)return;
  ctx.strokeStyle=colour;ctx.lineWidth=Math.min(9,width*projection/u.f);
  ctx.beginPath();ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);ctx.stroke();
 };
 puddles.forEach(([x,y],n)=>{
  if(Math.hypot(x-player.x,y-player.y)>9)return;
  // Burst pipe stub and falling water, bent by the draught.
  line([x-.18,y,.97],[x,y,.97],.05,"#26363a");
  line([x,y,.97],[x,y,.9],.06,"#40555a");
  const drops=n%3===0?22:3;
  for(let i=0;i<drops;i++){
   const t=(time*(drops>3?1.5:.7)+hash(i,n+31))%1,z=.9*(1-t*t);
   const drift=wind(x,y)*.07*t*t;
   line([x+drift,y,z],[x+drift,y,Math.max(0,z-.03-t*.07)],.009,"rgba(160,215,235,.75)");
  }
 });
 // Loose cables hanging from the ceiling, swinging with the air.
 for(let i=0;i<26;i++){
  const c=sectors[i%9],x=c.x+hash(i,41)*4-2,y=c.y+hash(i,42)*4-2;
  if(wall(x,y)||Math.hypot(x-player.x,y-player.y)>7)continue;
  const length=.14+hash(i,43)*.24,swing=wind(x,y)*.07;
  let last=[x,y,1];
  for(let j=1;j<=5;j++){
   const t=j/5,next=[x+swing*t*t,y+swing*.5*t*t,1-length*t];
   line(last,next,.014,"#080c0e");last=next;
  }
  if(i%5===0&&hash(Math.floor(time*12),i)>.8)line(last,[last[0],last[1],last[2]-.03],.02,"#bfefff");
 }
 ctx.restore();
}

// Stylized ink: dark contour with a thin rim of light where surfaces break.
function drawInk(hz,projection,cameraHeight){
 for(let x=2;x<W;x+=2){
  const a=depth[x-2],b=depth[x],d=Math.min(a,b);
  if(Math.abs(a-b)<Math.max(.25,d*.12))continue;
  const top=hz-projection/d*(1-cameraHeight),h=projection/d;
  ctx.fillStyle="rgba(0,2,4,.85)";ctx.fillRect(x-2,top,3,h);
  ctx.fillStyle=`rgba(150,215,220,${.3/(1+d*.3)})`;ctx.fillRect(a<b?x-3:x+1,top,1,h);
 }
}

// Fine wall detail: rivet rows and recessed vent grilles.
function detailColumn(x,hit,top,wh,d,fall,dx,dy){
 if(hit.type!==1||d>6)return;
 const fill=(c,a,h)=>{ctx.fillStyle=c;ctx.fillRect(x,top+wh*a,2,Math.max(1,wh*h))};
 const rivet=(hit.u*8)%1;
 if(rivet>.4&&rivet<.6)for(const v of [.17,.79]){fill("#05090b",v+.008,.014);fill(`rgba(190,215,215,${fall*.8})`,v,.01)}
 const tile=hash(Math.floor(hit.hx+dx*.01)+9,Math.floor(hit.hy+dy*.01));
 if(tile<.3&&hit.u>.3&&hit.u<.7){
  fill("#030708",.42,.24);
  for(let i=0;i<5;i++)fill(`rgba(125,160,165,${fall*.7})`,.44+i*.045,.012);
 }
}

/* ---------- 3D PROPS (CC0: github.com/Vuena/free-game-assets-mega-starter-cc0) ----------
   Each triangle: 9 coordinates (x,y,up in hundredths of the longest side), then r,g,b. */

// name, height in room units, then offsets from a room's centre
const KINDS={barrel:["px_barrel",.46,.2],crate:["px_crate_wood",.34,.22],skull:["prop_20_skull",.11,0],candle:["px_candle",.15,0],note:["px_fp_note",.14,0]};
const props=[];
sectors.forEach((c,i)=>{
 const add=(kind,ox,oy)=>{
  const x=c.x+ox,y=c.y+oy;
  if(Math.hypot(x-21.5,y-2.1)<1||Math.hypot(x-5.1,y-8.6)<1||Math.hypot(x-1.6,y-16.2)<1)return;
  props.push({x,y,kind,turn:hash(i,ox*7+oy)*TAU});
 };
 add(i%2?"barrel":"crate",-2.15,-2.15);
 add(i%2?"crate":"barrel",2.15,2.15);
 add("note",-1.3+hash(i,51),1.6);
 if(i%2===0){add("candle",2.15,-2.15);add("skull",1.85,-2.05)}
});
// Solid objects. Each radius is how close the player's centre may come.
const SIZE={barrel:.32,crate:.35,skull:.22,candle:.2,locker:.34,pod:.4,relay:.34,flood:.34,trap:.34,body:.3,cell:.28,log:.28};
function blocked(x,y){
 // Only moving closer is refused, so the player can always step back out.
 const hits=(o,r)=>{const d=Math.hypot(x-o.x,y-o.y);return d<r&&d<Math.hypot(player.x-o.x,player.y-o.y)};
 return props.some(q=>SIZE[q.kind]&&hits(q,SIZE[q.kind]))||
  objects.some(o=>!o.done&&hits(o,SIZE[o.type]||.3))||
  lockers.some(o=>hits(o,SIZE.locker));
}

function drawProps(hz,projection,cameraHeight,inFront){
 const ca=Math.cos(player.a),sa=Math.sin(player.a);
 const beast=monster.active?(monster.x-player.x)*ca+(monster.y-player.y)*sa:0;
 const seen=[];
 for(const q of props){
  const f=(q.x-player.x)*ca+(q.y-player.y)*sa;
  if(f>.45&&f<7.5&&!wall(q.x,q.y)&&(f<beast)===inFront&&lineClear(player,q))seen.push({q,f});
 }
 seen.sort((a,b)=>b.f-a.f);
 for(const {q,f} of seen){
  const [name,height]=KINDS[q.kind],model=MODELS[name];
  let tall=1;for(const t of model)tall=Math.max(tall,t[2],t[5],t[8]);
  // Flat paper is sized by its width; everything else by its height.
  const k=height/(q.kind==="note"?100:tall),c=Math.cos(q.turn),n=Math.sin(q.turn),list=[];
  const light=clamp(sampleBakedLight(q.x,q.y)*.6+(player.torch&&player.battery>0?1.1-f*.18:0),.12,1.1);
  for(const t of model){
   const w=[0,3,6].map(i=>[q.x+(t[i]*c-t[i+1]*n)*k,q.y+(t[i]*n+t[i+1]*c)*k,t[i+2]*k]);
   const pts=w.map(v=>project(v[0],v[1],v[2],hz,projection,cameraHeight));
   if(pts.includes(null))continue;
   const mx=(pts[0].x+pts[1].x+pts[2].x)/3|0,mf=(pts[0].f+pts[1].f+pts[2].f)/3;
   if(mx<0||mx>=W||depth[mx]<mf)continue;
   const u=w[1].map((v,i)=>v-w[0][i]),v=w[2].map((a,i)=>a-w[0][i]);
   const nx=u[1]*v[2]-u[2]*v[1],ny=u[2]*v[0]-u[0]*v[2],nz=u[0]*v[1]-u[1]*v[0];
   const facing=Math.abs(nx*(player.x-q.x)+ny*(player.y-q.y)+nz*.5)/(Math.hypot(nx,ny,nz)*Math.hypot(player.x-q.x,player.y-q.y,.5)||1);
   list.push({pts,mf,shade:light*(.35+facing*.65),t});
  }
  list.sort((a,b)=>b.mf-a.mf);
  for(const {pts,shade,t} of list){
   ctx.fillStyle=ctx.strokeStyle=`rgb(${t[9]*shade|0},${t[10]*shade|0},${t[11]*shade|0})`;
   ctx.lineWidth=.6;ctx.beginPath();
   pts.forEach((v,i)=>i?ctx.lineTo(v.x,v.y):ctx.moveTo(v.x,v.y));
   ctx.closePath();ctx.fill();ctx.stroke();
  }
  if(q.kind==="candle"){
   const tip=project(q.x,q.y,height*1.08,hz,projection,cameraHeight);
   if(tip&&tip.x>=0&&tip.x<W&&depth[tip.x|0]>=tip.f){
    const r=projection/tip.f*(.02+Math.sin(time*13+q.x)*.003);
    ctx.fillStyle="rgba(255,170,60,.95)";ctx.beginPath();ctx.ellipse(tip.x,tip.y,r*.6,r*1.4,0,0,TAU);ctx.fill();
   }
  }
 }
}

// Battery charge shown on the hand-held torch itself.
function drawBatteryMeter(){
 if(mode!=="playing"||hidden||bite)return;
 const scale=Math.min(W/760,H/430),bars=Math.ceil(clamp(player.battery,0,100)/20);
 ctx.fillStyle=bars>1?"#7dffcf":"#ff5340";
 for(let i=0;i<bars;i++)ctx.fillRect(W*.79+(i*11-30)*scale,H*.93-92*scale,8*scale,6*scale);
}

/* ---------- CAUGHT: HAND BITE, BLOOD LOSS, DEVOURED ---------- */

var bite=null;

function startBite(phase){
 bite={phase,t:0,chomp:-1};
 keys={};joystick={x:0,y:0};
 hidden=false;mapOpen=false;$("map").style.display="none";
 player.vx=player.vy=0;player.moving=false;player.crouching=false;
 monster.active=true;shake=1;
 tone(700,.6,.18,"sawtooth",60);noise(.6,.16,2000);
}

// Returns true while a cutscene holds the game still.
function updateBite(dt){
 const b=bite;b.t+=dt;
 if(b.phase==="bleed"||b.phase==="faint"||(b.phase==="hand"&&b.t>1.65))player.battery=0;
 if(b.phase==="bleed"){
  if(b.t>=10){bite={phase:"faint",t:0,chomp:-1};return true}
  return false;
 }
 if(b.phase==="faint"){
  if(b.t>2.5)finish("lost","BLOOD LOSS","Your legs give out.\n\nThe clicking comes closer, patient.\n\nHALCYON: Life signs detected: zero.");
  return true;
 }

 // Lock the camera on the Listener, but let the impact pull the view off-axis.
 const angle=Math.atan2(monster.y-player.y,monster.x-player.x);
 const ease=1-Math.exp(-dt*10);
 player.a+=normalize(angle-player.a)*ease;
 const handPhase=b.phase==="hand";
 const elapsed=handPhase?b.t:Math.max(0,b.t+.35);
 const prep=clamp((elapsed-.18)/.62,0,1);
 const smooth=prep*prep*(3-2*prep);
 const pulse=Math.abs(Math.sin((elapsed-.9)*7.2));
 const lunge=handPhase?
  (elapsed<.82?smooth*.85:.25+.75*pulse):
  .22+.78*Math.pow(pulse,1.2);
 const targetPitch=handPhase?-.015-lunge*.075:-.035-lunge*.055;
 player.pitch+=(targetPitch-player.pitch)*Math.min(1,dt*7);

 let r=.98-lunge*.38;
 while(r>.3&&!canStand(player.x+Math.cos(angle)*r,player.y+Math.sin(angle)*r,.05))r-=.05;
 monster.x=player.x+Math.cos(angle)*r;
 monster.y=player.y+Math.sin(angle)*r;

 const count=Math.floor((elapsed-.98)*7.2/PI);
 if(elapsed>.98&&count>b.chomp){
  b.chomp=count;
  shake=Math.max(shake,.72+lunge*.22);
  noise(.22,.2,850);tone(76,.22,.18,"square",36);
 }
 if(b.phase==="hand"&&b.t>3.6){
  bite={phase:"bleed",t:0,chomp:-1};
  player.torch=false;
  player.pitch*=.55;
 }
 if(b.phase==="eaten"&&b.t>3.5)
  finish("lost","DEVOURED","It does not let go.\n\nThe last thing you hear is your own voice:\n\n“Adrian, you made it.”\n\nHALCYON: Life signs detected: zero.");
 return true;
}

function drawBiteStump(bob,b){
 const u=Math.min(W/760,H/430),t=b.t;
 ctx.save();
 ctx.translate(W*.725,H*.84+bob);
 ctx.scale(u,u);
 ctx.rotate(-.23+Math.sin(t*5)*.012);
 // Torn dive-suit sleeve and the reinforced cuff.
 const sleeve=ctx.createLinearGradient(-35,0,42,90);
 sleeve.addColorStop(0,"#0d1b22");sleeve.addColorStop(.48,"#263f48");sleeve.addColorStop(1,"#101c22");
 ctx.fillStyle=sleeve;
 ctx.beginPath();ctx.moveTo(-34,0);ctx.lineTo(-39,18);ctx.lineTo(-34,103);
 ctx.lineTo(34,106);ctx.lineTo(41,16);ctx.lineTo(31,-4);ctx.closePath();ctx.fill();
 ctx.fillStyle="#425e64";ctx.fillRect(-36,7,75,13);
 ctx.fillStyle="#14282f";ctx.fillRect(-35,18,72,5);
 ctx.strokeStyle="#6c8585";ctx.lineWidth=2;
 ctx.beginPath();ctx.moveTo(-32,28);ctx.lineTo(-28,92);ctx.moveTo(29,27);ctx.lineTo(27,91);ctx.stroke();
 for(let i=0;i<5;i++){
  ctx.fillStyle=i%2?"#182c34":"#334c53";
  ctx.fillRect(-25+i*12,42,5,37);
 }
 // Jagged fabric and a dark, stylised wound rim.
 ctx.fillStyle="#571015";
 ctx.beginPath();ctx.moveTo(-35,8);
 for(let i=0;i<=10;i++){
  const x=-35+i*7;
  ctx.lineTo(x,5+(i%2?-11-hash(i,71)*8:7));
 }
 ctx.lineTo(37,18);ctx.lineTo(-35,18);ctx.closePath();ctx.fill();
 const wound=ctx.createRadialGradient(0,6,2,0,6,31);
 wound.addColorStop(0,"#250407");wound.addColorStop(.55,"#7b1118");wound.addColorStop(1,"#401016");
 ctx.fillStyle=wound;
 ctx.beginPath();ctx.ellipse(1,7,29,12,.03,0,TAU);ctx.fill();
 // Two small ivory bone splinters, kept graphic rather than photoreal.
 ctx.lineCap="round";
 ctx.strokeStyle="#eadcb9";ctx.lineWidth=6;
 ctx.beginPath();ctx.moveTo(-12,5);ctx.lineTo(-7,-10);ctx.moveTo(10,7);ctx.lineTo(17,-7);ctx.stroke();
 ctx.strokeStyle="#fff0d2";ctx.lineWidth=2;
 ctx.beginPath();ctx.moveTo(-12,4);ctx.lineTo(-7,-8);ctx.moveTo(10,6);ctx.lineTo(17,-5);ctx.stroke();
 ctx.fillStyle="#b8a47d";
 for(let i=0;i<4;i++){
  const x=-22+i*14;
  ctx.beginPath();ctx.ellipse(x,2+hash(i,72)*5,2.5,1.6,0,0,TAU);ctx.fill();
 }
 // Blood threads crawl down the sleeve and gather at the cuff.
 for(let i=0;i<7;i++){
  const phase=(t*.72+hash(i,73))%1, x=-28+i*9;
  const len=9+phase*54;
  ctx.strokeStyle=`rgba(107,5,12,${.8*(1-phase*.25)})`;
  ctx.lineWidth=1.5+hash(i,74)*2;
  ctx.beginPath();ctx.moveTo(x,13);ctx.bezierCurveTo(x-3,23,x+4,30+len*.35,x+Math.sin(t*3+i)*3,13+len);ctx.stroke();
  ctx.fillStyle="rgba(112,4,10,.85)";
  ctx.beginPath();ctx.ellipse(x+Math.sin(t*3+i)*3,13+len,2,4+phase*3,0,0,TAU);ctx.fill();
 }
 ctx.restore();
}

function drawBite(bob){
 const b=bite;
 const half=(draw)=>{ctx.save();ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();draw();ctx.restore()};
 half(()=>drawScanner(bob));
 const u=Math.min(W/760,H/430),t=b.t;
 if(b.phase==="hand"){
  const pull=clamp((t-.12)/1.35,0,1);
  const tear=clamp((t-1.15)/.5,0,1);
  const recoil=Math.sin(t*25)*(.01+pull*.045);
  ctx.save();
  ctx.globalAlpha=1-tear;
  ctx.translate(-W*(.025+pull*.22),-H*(.01+pull*.24)+Math.sin(t*17)*H*.008);
  ctx.rotate(-recoil);
  drawTorchHand(bob+Math.sin(t*18)*H*.004,1);
  ctx.restore();

  // The pull tears the cuff in a fast, two-beat snap.
  if(t>.9&&t<2.35){
   const flash=Math.max(0,1-Math.abs(t-1.28)/.32);
   ctx.fillStyle=`rgba(255,218,190,${flash*.24})`;ctx.fillRect(0,0,W,H);
   ctx.save();ctx.translate(W*.79,H*.81);ctx.scale(u,u);
   ctx.strokeStyle=`rgba(185,18,24,${.55+flash*.35})`;ctx.lineWidth=3;
   ctx.beginPath();ctx.moveTo(-38,0);ctx.lineTo(-51,-10);ctx.lineTo(-35,8);ctx.lineTo(-21,-5);
   ctx.lineTo(-8,9);ctx.lineTo(5,-8);ctx.lineTo(19,9);ctx.lineTo(36,-5);ctx.stroke();
   ctx.restore();
  }
  if(t>1.35)drawBiteStump(bob,b);
 }else{
  drawBiteStump(bob,b);
 }

 // Tiny ivory fragments kick away at the instant of the first tear.
 if(b.phase==="hand"&&t>1.15&&t<2.25){
  const age=clamp((t-1.15)/1.1,0,1);
  for(let i=0;i<7;i++){
   const a=hash(i,76)*TAU+age*1.8,reach=(12+hash(i,77)*52)*age;
   ctx.save();ctx.translate(W*.76+Math.cos(a)*reach*u,H*.81+Math.sin(a)*reach*u);
   ctx.rotate(a+age*4);
   ctx.fillStyle=i%2?"#d6c7a4":"#f2e5c7";
   ctx.fillRect(-2*u,-.8*u,(5+hash(i,78)*8)*u,2.1*u);
   ctx.restore();
  }
 }

 // Blood on the visor: clustered impact droplets, then slow vertical smears.
 const wet=b.phase==="hand"?clamp((t-.82)/.55,0,1):1;
 for(let i=0;i<84;i++){
  if(i/84>wet)break;
  const seedX=hash(i,66),seedY=hash(i,67),burst=b.phase==="bleed"||b.phase==="faint"?1:clamp((t-1)*1.2+hash(i,65)*.22,0,1);
  const x=W*(.53+(seedX-.5)*burst*1.2),y=H*(.58+(seedY-.6)*burst);
  const size=1+hash(i,68)**3*10;
  ctx.fillStyle=`rgba(${75+hash(i,63)*65|0},${hash(i,79)*4|0},${hash(i,80)*5|0},${.35+hash(i,64)*.48})`;
  ctx.beginPath();ctx.ellipse(x,y,size*.72,size*(1.1+hash(i,69)),hash(i,81)*.6,0,TAU);ctx.fill();
  if(i%9===0&&wet>.3){
   ctx.strokeStyle=`rgba(94,5,10,${.35+wet*.35})`;ctx.lineWidth=1+size*.14;
   ctx.beginPath();ctx.moveTo(x,y+size);ctx.lineTo(x+Math.sin(time*2+i)*2,y+size*(3+hash(i,82)*4));ctx.stroke();
  }
 }

 // Vision closes in as blood is lost; reduced-flash mode keeps the pulse static.
 const lost=b.phase==="bleed"?b.t/10*.6:b.phase==="faint"?.6+b.t/2.5*.4:b.phase==="eaten"?clamp((b.t-2)/1.5,0,1):0;
 const pulse=$("noflash").checked?0:Math.sin(time*7)*.06;
 const g=ctx.createRadialGradient(W/2,H/2,H*.1,W/2,H/2,W*.65);
 g.addColorStop(0,`rgba(20,0,0,${lost*.8})`);
 g.addColorStop(1,`rgba(70,0,0,${clamp(.35+lost+pulse,0,1)})`);
 ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
 if(b.phase==="faint"||lost>.97){ctx.fillStyle=`rgba(0,0,0,${lost})`;ctx.fillRect(0,0,W,H)}
 if(b.phase==="bleed"){
  ctx.fillStyle="#ffd9d4";ctx.textAlign="center";ctx.font=`bold ${Math.round(H*.06)}px monospace`;
  ctx.fillText("BLEEDING OUT  "+Math.ceil(10-b.t),W/2,H*.18);
 }
}

function drawWorld(){
 if(gl3d&&drawWorld3D())return;
 let p=player;
 let bob=$("reduced").checked?0:
  p.moving?Math.sin(p.bob)*H*.007:
  Math.sin(time*1.8)*H*.002;
 let hz=H*.5+p.pitch*H+bob;
 let cameraHeight=p.eye??.53;
 let planeScale=.70;
 let dirX=Math.cos(p.a),dirY=Math.sin(p.a);
 let planeX=-dirY*planeScale,planeY=dirX*planeScale;
 let projection=W/(2*planeScale);
 let redZone=getArea()==="REACTOR";
 let powered=power;

 ctx.fillStyle="#02060a";ctx.fillRect(0,0,W,H);
 ctx.fillStyle=gradient(0,0,0,Math.max(1,hz),
  ["#020508",powered?"#17323a":"#0b1b22"]);
 ctx.fillRect(0,0,W,Math.max(0,hz));

 ctx.fillStyle=gradient(0,hz,0,H,
  [powered?"#22383d":"#15272c","#080e12","#020508"]);
 ctx.fillRect(0,hz,W,H-hz);

 view={hz,projection,cameraHeight};
 drawFloor(hz,projection,cameraHeight,dirX,dirY,planeX,planeY);

 // Perspective floor plating.
 for(let row=0;row<23;row++){
  let d=1+row*.55;
  let y=hz+cameraHeight*projection/d;
  if(y<0||y>H)continue;
  ctx.strokeStyle=`rgba(96,157,165,${.15/(1+row*.08)})`;
  ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();
 }

 for(let i=-10;i<=10;i++){
  ctx.strokeStyle="rgba(101,154,162,.075)";
  ctx.beginPath();ctx.moveTo(W*.5,hz);
  ctx.lineTo(W*.5+i*W*.17,H);ctx.stroke();
 }

 const flick=$("noflash").checked?1:
  .96+.025*Math.sin(time*8)+.015*Math.sin(time*17);

 for(let x=0;x<W;x+=2){
  const cameraX=2*x/W-1;
  const dx=dirX+planeX*cameraX;
  const dy=dirY+planeY*cameraX;
  let hit=castRay(dx,dy);
  let d=hit.d;
  depth[x]=d;if(x+1<W)depth[x+1]=d;

  let wh=projection/d;
  let top=hz-wh*(1-cameraHeight);
  let bottom=hz+wh*cameraHeight;
  let fall=1/(1+d*.27+d*d*.022);
  let beam=p.torch&&p.battery>0?
   Math.exp(-cameraX*cameraX*3.7)*1.15:0;

  const baked = ENGINE.bakedLighting
    ? sampleBakedLight(hit.hx, hit.hy)
    : .5;

let ambientLevel = powered
    ? .22 + baked * .36
    : .06 + baked * .2;

  let bright=(ambientLevel+beam)*fall*flick;
  if(hit.side)bright*=.78;
  if(hit.type===2)bright*=.76;
  bright=Math.ceil(bright*9)/9;

  let pulse=0;
  if(sonarAge<3.4){
   const sd=Math.hypot(hit.hx-sonarOrigin.x,hit.hy-sonarOrigin.y);
   const diff=sonarAge*10-sd;
   if(diff>=0)pulse=Math.max(0,1-diff/22)*.85;
  }

  let u=hit.u;
  let seam=u<.025||u>.975;
  let trim=u>.065&&u<.09;
  let variation=.93+.06*Math.cos(u*PI*2);
  if(seam)variation=.34;
  if(trim)variation=1.2;

  let r=(redZone?122:75)*bright*variation+3+pulse*14;
  let g=(redZone?74:116)*bright*variation+7+pulse*89;
  let b=(redZone?67:128)*bright*variation+10+pulse*115;

  ctx.fillStyle=`rgb(${r|0},${g|0},${b|0})`;
  ctx.fillRect(x,top,2,wh+1);
// Shared industrial trim-sheet texture.

if (d < 6.5 && wh > 20) {

    const textureX = Math.min(
        511,
        Math.floor(hit.u * 512)
    );

    ctx.globalAlpha = Math.min(
        .43,
        .12 + bright * .27
    );

    ctx.drawImage(
        trimSheet,
        textureX,
        0,
        1,
        512,
        x,
        top,
        2,
        wh
    );

    ctx.globalAlpha = 1;
}


  // Horizontal seams, hazard stripes and upper ducting.
  ctx.fillStyle=`rgba(1,6,10,${.32+fall*.3})`;
  ctx.fillRect(x,top+wh*.13,2,Math.max(1,wh*.018));
  ctx.fillRect(x,top+wh*.83,2,Math.max(1,wh*.023));

  ctx.fillStyle=`rgba(5,13,18,${.4*fall+.24})`;
  ctx.fillRect(x,top,2,wh*.07);
  ctx.fillRect(x,bottom-wh*.075,2,wh*.075);

  if(d<10){
   ctx.fillStyle=`rgba(188,136,57,${.45*bright})`;
   ctx.fillRect(x,top+wh*.76,2,Math.max(1,wh*.025));

   if((u>.11&&u<.15)||(u>.85&&u<.89)){
    ctx.fillStyle=`rgba(155,187,192,${fall*.36})`;
    ctx.fillRect(x,top+wh*.19,2,Math.max(1,wh*.018));
    ctx.fillRect(x,top+wh*.69,2,Math.max(1,wh*.018));
   }

   if(hit.type===2){
    ctx.fillStyle=`rgba(5,20,23,${fall*.65})`;
    for(let i=0;i<6;i++){
     ctx.fillRect(x,top+wh*(.32+i*.048),2,wh*.022);
    }
   }

   if(u>.23&&u<.76){
    ctx.fillStyle=powered?
     `rgba(150,255,245,${Math.min(1,fall*1.6)})`:
     `rgba(255,85,60,${Math.min(1,fall*1.3)})`;
    ctx.fillRect(x,top+wh*.085,2,Math.max(1,wh*.023));
   }
  }

  if(hit.type===2&&d<10)drawMachinery(x,hit,top,wh,fall,dx,dy);

  wearColumn(x,hit,top,wh,d,fall);
  surfaceColumn(x,hit,top,wh,d,fall,cameraX,dx,dy);
  goldenColumn(x,hit,top,wh,fall,dx,dy);
  detailColumn(x,hit,top,wh,d,fall,dx,dy);

  if(pulse>.03){
   ctx.fillStyle=`rgba(59,236,255,${pulse*.72})`;
   ctx.fillRect(x,top,2,2);
   ctx.fillRect(x,bottom-2,2,2);
   if(seam)ctx.fillRect(x,top,2,wh);
  }
 }

 drawReflections(hz,projection,cameraHeight);
 drawInk(hz,projection,cameraHeight);
 drawLeaks(hz,projection,cameraHeight);
 drawGodRays(hz,projection,cameraHeight);
 drawFoliage(hz,projection,cameraHeight,false);
 drawMeshes(hz,projection,cameraHeight);
 drawProps(hz,projection,cameraHeight,false);
 drawSprites(hz,projection,cameraHeight);
 drawFoliage(hz,projection,cameraHeight,true);
 drawProps(hz,projection,cameraHeight,true);
 drawVolume(projection);
 drawParticles3D(hz,projection,cameraHeight);

// Batched suspended underwater particles.
drawOptimizedParticles();


 if(sonarAge<2.4){
  let radius=sonarAge*Math.max(W,H)*.44;
  ctx.strokeStyle=`rgba(76,230,255,${.7*(1-sonarAge/2.4)})`;
  ctx.lineWidth=2;
  ctx.beginPath();
  ctx.arc(W/2,H/2,radius,0,TAU);
  ctx.stroke();
 }

 if(player.torch&&!hidden){
  const light=ctx.createRadialGradient(
   W/2,H*.51,4,W/2,H*.51,Math.max(W,H)*.48);
  light.addColorStop(0,"rgba(178,238,227,.065)");
  light.addColorStop(1,"rgba(0,0,0,0)");
  ctx.fillStyle=light;ctx.fillRect(0,0,W,H);
 }

 if(hidden){
  ctx.fillStyle="#01070af0";
  ctx.fillRect(0,0,W,H*.38);
  ctx.fillRect(0,H*.62,W,H*.38);
  ctx.fillStyle="#03090b";
  ctx.fillRect(0,0,W*.21,H);
  ctx.fillRect(W*.79,0,W*.21,H);
  for(let i=0;i<4;i++){
   ctx.fillStyle="#02070bea";
   ctx.fillRect(0,H*(.39+i*.064),W,H*.029);
  }
 }else if(bite)drawBite(bob);
 else drawHands(bob);
 drawPostEffects();
}

function drawSprites(hz, projection, cameraHeight) {

    spritePool.reset();

    visibleSprites.length = 0;

    ENGINE.renderedSprites = 0;
    ENGINE.culledSprites = 0;

    const co = Math.cos(player.a);
    const si = Math.sin(player.a);

    function submitSprite(o, type) {

        if (o.done) return;

        const dx = o.x - player.x;
        const dy = o.y - player.y;

        const z = dx * co + dy * si;

        if (z <= .08) {
            ENGINE.culledSprites++;
            return;
        }

        const lateral = -dx * si + dy * co;

        // Frustum culling.
        if (
            ENGINE.frustumCulling &&
            Math.abs(lateral) > z * .70 + .45
        ) {
            ENGINE.culledSprites++;
            return;
        }

        const screenX =
            W * .5 + lateral / z * projection;

        const size = projection / z;

        // Wall-depth occlusion culling.
        if (
            !spriteVisible(
                screenX,
                size * .42,
                z
            )
        ) {
            ENGINE.culledSprites++;
            return;
        }

        const sprite = spritePool.acquire();

        if (!sprite) return;

        sprite.x = o.x;
        sprite.y = o.y;
        sprite.z = z;
        sprite.lateral = lateral;
        sprite.type = type || o.type;
        sprite.lod = getLOD(z);

        visibleSprites.push(sprite);

        ENGINE.renderedSprites++;
    }

    for (const o of objects) {
        submitSprite(o);
    }

    for (const locker of lockers) {
        submitSprite(locker, "locker");
    }

    for (const decoy of decoys) {
        submitSprite(decoy, "decoy");
    }

    if (monster.active && !trapped) {
        submitSprite(monster, "monster");
    }

    visibleSprites.sort(
        (a, b) => b.z - a.z
    );

    const sprites = visibleSprites;
 
for(const s of sprites)for(const mirror of [true,false]){
  if(!mirror&&(s.type==="cell"||s.type==="log")){
   const q=project(s.x,s.y,.34,hz,projection,cameraHeight),pulse=Math.pow(Math.max(0,Math.sin(time*2.5+s.x)),8);
   if(q&&q.x>=0&&q.x<W&&depth[q.x|0]>q.f&&pulse>.05){
    const r=2+pulse*9;
    ctx.fillStyle=`rgba(255,245,200,${pulse})`;
    ctx.fillRect(q.x-r,q.y,r*2,1);ctx.fillRect(q.x,q.y-r,1,r*2);
   }
  }
  let sx=W*.5+s.lateral/s.z*projection;
  let unit=projection/s.z;
  let ground=hz+cameraHeight*unit;
  let size=unit;
  if(sx<-size||sx>W+size)continue;

  let left=Math.max(0,Math.floor(sx-size*.42));
  let right=Math.min(W,Math.ceil(sx+size*.42));
  let visible=[];
  let start=-1;

  for(let x=left;x<right;x++){
   if(depth[x]>s.z-.1){
    if(start<0)start=x;
   }else if(start>=0){
    visible.push([start,x]);start=-1;
   }
  }
  if(start>=0)visible.push([start,right]);
  if(!visible.length)continue;

  ctx.save();
  ctx.beginPath();
  for(const [a,b]of visible)ctx.rect(a,0,b-a,H);
  ctx.clip();
  ctx.translate(sx,ground);
  ctx.scale(size,mirror?-size*.82:size);
  const faint=mirror?.3:1;

  let sonar=sonarAge<3.3&&
   Math.hypot(s.x-sonarOrigin.x,s.y-sonarOrigin.y)<sonarAge*10;
  let brightness=clamp(
   (player.torch?.98:.6)/(1+s.z*.084)+
   (power?.15:0)+(sonar?.3:0),.16,1)*faint;

  ctx.globalAlpha=brightness;
// Low-detail cached billboard rendering.

if (
    s.type !== "monster" &&
    s.lod >= 2 &&
    impostors[s.type] &&
    !sonar
) {

    const image = impostors[s.type];

    let width = .48;
    let height = .95;

    if (s.type === "monster") {
        width = .56;
        height = 1.15;
    }

    if (s.type === "cell") {
        width = .36;
        height = .68;
    }

    if (s.type === "log") {
        width = .36;
        height = .58;
    }

    ctx.drawImage(
        image,
        -width / 2,
        -height,
        width,
        height
    );

    ctx.restore();

    continue;
}

  if(!mirror){
   ctx.fillStyle="rgba(0,0,0,.6)";
   ctx.beginPath();ctx.ellipse(0,-.008,.22,.045,0,0,TAU);ctx.fill();
  }

  if(s.type==="monster"){
   drawMonster(s.z,sonar,faint);
  }else if(s.type==="locker"){
   ctx.fillStyle="#0d2027";ctx.fillRect(-.19,-.93,.38,.93);
   ctx.fillStyle="#35555c";ctx.fillRect(-.17,-.91,.34,.88);
   ctx.fillStyle="#203840";ctx.fillRect(-.15,-.88,.3,.82);
   ctx.strokeStyle="#79989b";ctx.lineWidth=.008;
   ctx.strokeRect(-.18,-.92,.36,.91);
   for(let i=0;i<6;i++){
    ctx.fillStyle="#07171b";
    ctx.fillRect(-.105,-.81+i*.033,.21,.017);
   }
   ctx.fillStyle="#abb5a9";ctx.fillRect(.095,-.49,.025,.115);
   ctx.fillStyle="#5ddbb6";ctx.fillRect(-.09,-.55,.045,.025);
  }else if(s.type==="cell"){
   let y=-.39+Math.sin(time*2.6+s.x)*.014;
   ctx.fillStyle="#27383a";ctx.fillRect(-.15,-.26,.30,.26);
   ctx.fillStyle="#51554a";ctx.fillRect(-.19,-.29,.38,.045);
   ctx.fillStyle="#98752c";ctx.fillRect(-.10,y-.13,.2,.24);
   ctx.fillStyle="#ffde71";ctx.fillRect(-.07,y-.11,.14,.20);
   ctx.fillStyle="#fff8b5";ctx.fillRect(-.045,y-.08,.026,.13);
   ctx.fillStyle="#323b37";ctx.fillRect(-.12,y-.15,.24,.045);
   ctx.fillRect(-.12,y+.08,.24,.04);
   ctx.globalAlpha=.14*faint;
   ctx.fillStyle="#ffd24a";
   ctx.beginPath();ctx.arc(0,y,.26,0,TAU);ctx.fill();
  }else if(s.type==="log"||s.type==="body"){
   ctx.fillStyle="#20363c";ctx.fillRect(-.16,-.3,.32,.3);
   ctx.fillStyle="#45666c";ctx.fillRect(-.2,-.33,.4,.04);
   ctx.fillStyle="#0c2430";ctx.fillRect(-.13,-.5,.26,.18);
   ctx.fillStyle=s.type==="body"?"#df7972":"#4dd9fa";
   ctx.fillRect(-.10,-.47,.20,.12);
   ctx.fillStyle="#d5ffff";
   for(let i=0;i<7;i++){
    ctx.fillRect(-.085+i*.025,-.415,.012,
     Math.sin(i*1.7)*.03+.014);
   }
  }else if(s.type==="pod"){
   ctx.fillStyle="#35494f";
   ctx.fillRect(-.37,-.94,.74,.94);
   ctx.fillStyle="#0e2028";ctx.fillRect(-.31,-.88,.62,.83);
   ctx.fillStyle="#53676b";
   ctx.beginPath();ctx.arc(0,-.6,.225,0,TAU);ctx.fill();
   ctx.fillStyle="#092635";
   ctx.beginPath();ctx.arc(0,-.6,.18,0,TAU);ctx.fill();
   ctx.strokeStyle="#96adad";ctx.lineWidth=.015;ctx.stroke();
   ctx.fillStyle=power?"#60f19f":"#ed5e4a";
   ctx.fillRect(-.12,-.23,.24,.05);
   ctx.fillStyle="#a3b9b7";ctx.font=".067px monospace";
   ctx.textAlign="center";ctx.fillText("POD 01",0,-.31);
  }else if(s.type==="decoy"){
   ctx.fillStyle="#81dcfa";
   ctx.fillRect(-.06,-.08,.12,.08);
  }else{
   ctx.fillStyle="#253a42";ctx.fillRect(-.24,-.55,.48,.55);
   ctx.fillStyle="#3c565b";ctx.fillRect(-.27,-.61,.54,.10);
   ctx.fillStyle="#15262b";ctx.fillRect(-.22,-.83,.44,.27);
   ctx.fillStyle=s.type==="flood"?"#ff6851":
    s.type==="trap"?"#bf96fd":power?"#6bf4a2":"#6adce9";
   ctx.fillRect(-.19,-.80,.38,.20);
   ctx.fillStyle="#142d35";
   for(let i=0;i<4;i++)ctx.fillRect(-.15,-.765+i*.036,.25,.012);
   ctx.fillStyle="#d5e9dc";ctx.font=".053px monospace";
   ctx.textAlign="center";
   ctx.fillText(s.type==="flood"?"FLOOD":
    s.type==="trap"?"ECHO":"POWER",0,-.38);
  }
  ctx.restore();
 }
}

/* Animated 3D skeleton, CC0: github.com/Vuena/free-game-assets-mega-starter-cc0
   (Monsters/monster_10_skeleton.glb, simplified and baked). Units: height = 500. */


// THE LISTENER: an original eyeless deep-trench hunter, built from code.
// Model units: x side, y up, z front, 500 = one monster height.
function buildListener(step,open,breath){
 const T=[];
 const tri=(a,b,c,colour)=>T.push({p:[a,b,c],colour});
 // Tapered six-sided limb between two points.
 const tube=(a,b,r1,r2,colour,sides=6)=>{
  const d=b.map((v,i)=>v-a[i]),len=Math.hypot(...d)||1,n=d.map(v=>v/len);
  let u=Math.abs(n[1])<.9?[n[2],0,-n[0]]:[0,-n[2],n[1]];
  const m=Math.hypot(...u);u=u.map(v=>v/m);
  const w=[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]];
  const ring=(c,r,i)=>{const q=i/sides*TAU;return c.map((v,k)=>v+(u[k]*Math.cos(q)+w[k]*Math.sin(q))*r)};
  for(let i=0;i<sides;i++){
   const p=ring(a,r1,i),q=ring(a,r1,i+1),x=ring(b,r2,i+1),y=ring(b,r2,i);
   tri(p,q,x,colour);tri(p,x,y,colour);
  }
 };
 const hide=[66,86,94],pale=[150,160,148],dark=[30,40,48],flesh=[92,16,26],tooth=[168,160,128];

 // Arched, swollen back running from hips to neck.
 const spine=[[0,190,-190],[0,285+breath,-110],[0,335+breath,-10],[0,320,80],[0,300,140]],girth=[25,70,95,55,48];
 for(let i=0;i<4;i++)tube(spine[i],spine[i+1],girth[i],girth[i+1],i%2?hide:dark,9);
 for(let i=1;i<4;i++)for(let j=0;j<2;j++){
  const t=j/2,c=spine[i].map((v,k)=>v+(spine[i+1][k]-v)*t),r=girth[i]+(girth[i+1]-girth[i])*t;
  tube([0,c[1]+r*.8,c[2]],[0,c[1]+r+55,c[2]-35],9,1,pale,4);
 }
 // Lashing tail.
 let last=spine[0];
 for(let i=1;i<6;i++){
  const next=[Math.sin(step*.5+i*.8)*i*14,190-i*22,-190-i*48];
  tube(last,next,27-i*4,23-i*4,hide);last=next;
 }
 // Four long legs, diagonal pairs stepping together.
 for(const side of [-1,1])for(const fore of [1,-1]){
  const phase=step+(side*fore>0?0:PI),lift=Math.max(0,Math.cos(phase))*55,reach=Math.sin(phase)*55;
  const hip=[side*55,fore>0?310:250,fore*75];
  const knee=[side*190,(fore>0?270:300)+lift*.6,fore*(fore>0?60:130)+reach*.5];
  const foot=[side*150,8+lift,fore*135+reach];
  tube(hip,knee,30,15,hide);tube(knee,foot,17,7,dark);
  for(let i=-1;i<2;i++)tube(foot,[foot[0]+i*28,lift,foot[2]+55],7,1,pale,4);
 }
 // Blind head: a maw of four hinged petals that peel open.
 const head=[0,300,150],gape=18+open*78;
 tube([0,300,120],head,48,60,hide,9);
 tube(head,[0,300,165],45,4,flesh,9);
 for(let k=0;k<4;k++){
  const q=PI/4+k*PI/2,cx=Math.cos(q),cy=Math.sin(q);
  const at=(spread,fwd,turn)=>[Math.cos(q+turn)*spread,300+Math.sin(q+turn)*spread,fwd];
  const l=at(62,150,-.75),r=at(62,150,.75),tip=[cx*gape,300+cy*gape,285-open*40];
  const ridge=[cx*(68+gape*.3),300+cy*(68+gape*.3),220];
  tri(l,ridge,tip,hide);tri(ridge,r,tip,dark);tri(r,l,tip,flesh);
  for(let i=1;i<4;i++){
   const t=i/4,base=l.map((v,j)=>v+(tip[j]-v)*t),other=r.map((v,j)=>v+(tip[j]-v)*t);
   for(const c of [base,other])tube(c,[c[0]-cx*22,c[1]-cy*22,c[2]+10],6,.5,tooth,3);
  }
 }
 // Sound-sensing frills that twitch toward noises.
 for(const side of [-1,1]){
  const root=[side*45,330,110],tips=[];
  for(let i=0;i<5;i++){
   const q=1.5-i*.55,flick=Math.sin(time*9+i*2+side)*7;
   tips.push([side*(55+Math.cos(q)*125),330+Math.sin(q)*125+flick,55]);
  }
  for(let i=0;i<4;i++)tri(root,tips[i],tips[i+1],i%2?[104,64,74]:[84,52,66]);
  for(const t of tips)tube(root,t,7,1,pale,3);
 }
 return T;
}

let gait=0,gaitFrom=null,heading=0,view;
function listenerAction(){
 const windup=monster.windup>0?clamp(1-monster.windup/.55,0,1):0;
 if(!bite)return {attack:windup*.9,chew:0};
 const t=bite.t||0;
 if(bite.phase==="hand"){
  const gather=clamp(t/.72,0,1);
  const snap=t>.92?Math.abs(Math.sin((t-.92)*7.2)):0;
  return {attack:clamp(.2+gather*.38+snap*.52,0,1),chew:t>1?Math.abs(Math.sin((t-.95)*7.2)):0};
 }
 if(bite.phase==="eaten")
  return {attack:.62+.16*Math.sin(t*5),chew:.42+.58*Math.abs(Math.sin(t*7.2))};
 return {attack:.05,chew:0};
}
function drawMonster(distance,sonar,faint){
 if(gaitFrom){
  const mx=monster.x-gaitFrom.x,my=monster.y-gaitFrom.y,moved=Math.hypot(mx,my);
  if(moved>0&&moved<.3){gait+=moved;heading+=normalize(Math.atan2(my,mx)-heading)*.15}
 }else heading=Math.atan2(player.y-monster.y,player.x-monster.x);
 gaitFrom={x:monster.x,y:monster.y};
 if(distance<2.5)heading+=normalize(Math.atan2(player.y-monster.y,player.x-monster.x)-heading)*.2;

 const hunting=monster.state==="chase",mirror=faint<1,k=.9/500;
 const open=bite||distance<1.25?.55+Math.sin(time*12)*.45:hunting?.4:.08+Math.max(0,Math.sin(time*2))*.1;
 const {hz,projection,cameraHeight}=view;
 const fx=Math.cos(heading),fy=Math.sin(heading);
 const px=player.x-monster.x,py=player.y-monster.y;
 const eye=[(py*fx-px*fy)/k,cameraHeight/k,(px*fx+py*fy)/k];
 const place=v=>project(monster.x+(fx*v[2]-fy*v[0])*k,monster.y+(fy*v[2]+fx*v[0])*k,v[1]*k*(mirror?-.82:1),hz,projection,cameraHeight);
 const light=clamp((player.torch&&player.battery>0?1.35:.75)-distance*.09,.25,1.3);

 const action=listenerAction();
 const list=[];
 for(const {p,colour} of buildAlien(time*(hunting?14:6),gait*(hunting?8:11),Math.max(0,open),1,action.attack,action.chew)){
  const q=p.map(place);
  if(q.includes(null))continue;
  const f=(q[0].f+q[1].f+q[2].f)/3,sx=(q[0].x+q[1].x+q[2].x)/3|0;
  if(sx<0||sx>=W||depth[sx]<f)continue;
  const u=p[1].map((v,i)=>v-p[0][i]),v=p[2].map((a,i)=>a-p[0][i]);
  const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
  const to=eye.map((a,i)=>a-p[0][i]);
  const facing=Math.abs(n[0]*to[0]+n[1]*to[1]+n[2]*to[2])/(Math.hypot(...n)*Math.hypot(...to)||1);
  list.push({q,f,facing,colour});
 }
 list.sort((a,b)=>b.f-a.f);

 ctx.save();
 ctx.setTransform(1,0,0,1,0,0);
 ctx.globalAlpha=mirror?.25:1;
 ctx.lineWidth=.7;
 for(const {q,facing,colour} of list){
  // Wet hide: torch from the front, a sharp glint and a cold rim.
  const shade=light*(.3+facing*.8),wet=facing**14*70+(1-facing)**3*45;
  ctx.fillStyle=ctx.strokeStyle=sonar?
   `rgb(${30+facing*60|0},${110+facing*100|0},${120+facing*100|0})`:
   `rgb(${colour[0]*shade+wet*.6|0},${colour[1]*shade+wet|0},${colour[2]*shade+wet|0})`;
  ctx.beginPath();ctx.moveTo(q[0].x,q[0].y);ctx.lineTo(q[1].x,q[1].y);ctx.lineTo(q[2].x,q[2].y);ctx.closePath();
  ctx.fill();ctx.stroke();
 }
 ctx.restore();
}

function drawTorchHand(bob,alpha=1){
 ctx.save();
 ctx.globalAlpha*=alpha;
 const scale=Math.min(W/760,H/430);
 ctx.translate(W*.79,H*.93+bob);
 ctx.scale(scale,scale);
 ctx.rotate(-.18);

 // Dive suit cuff, layered glove plates and stitching.
 const arm=ctx.createLinearGradient(-42,-20,45,86);
 arm.addColorStop(0,"#0c1b21");arm.addColorStop(.5,"#2a424a");arm.addColorStop(1,"#101e24");
 ctx.fillStyle=arm;
 ctx.beginPath();ctx.moveTo(-42,85);ctx.lineTo(-35,-13);ctx.lineTo(31,-18);ctx.lineTo(80,85);ctx.closePath();ctx.fill();
 ctx.fillStyle="#2c464c";ctx.fillRect(-33,-8,68,35);
 ctx.fillStyle="#49616a";ctx.fillRect(-34,16,69,6);
 ctx.fillStyle="#21383f";
 ctx.beginPath();ctx.ellipse(0,-27,31,34,0,0,TAU);ctx.fill();
 for(let i=0;i<4;i++){
  ctx.fillStyle=i%2?"#365159":"#2e454e";
  ctx.fillRect(-28+i*2,-50+i*10,45,9);
  ctx.strokeStyle="#1b3034";ctx.strokeRect(-28+i*2,-50+i*10,45,9);
 }
 ctx.strokeStyle="#789198";ctx.lineWidth=1;
 for(let i=0;i<5;i++){
  ctx.beginPath();ctx.moveTo(-27+i*13,23);ctx.lineTo(-23+i*13,45);ctx.stroke();
 }

 // Torch tube with machined grip grooves and an enamel head.
 ctx.fillStyle="#0e2026";ctx.fillRect(-16,-105,32,82);
 ctx.fillStyle="#52676b";ctx.fillRect(-11,-97,20,58);
 ctx.fillStyle="#223a40";
 for(let i=0;i<6;i++)ctx.fillRect(-16,-89+i*7,32,3);
 ctx.fillStyle="#344e58";ctx.fillRect(-23,-123,46,35);
 ctx.fillStyle="#61868d";ctx.fillRect(-24,-120,48,5);
 ctx.fillStyle="#10212a";ctx.fillRect(-24,-127,48,8);
 ctx.fillStyle=player.torch?"#b4f1ed":"#425b60";ctx.fillRect(-19,-127,38,5);
 ctx.fillStyle=player.battery>20?"#6ef3bb":"#ff725d";ctx.fillRect(11,-75,4,9);
 ctx.restore();
}

function drawScanner(bob){
 const scale=Math.min(W/760,H/430);
 ctx.save();
 ctx.translate(W*.16,H*.95+bob*.6);
 ctx.scale(scale,scale);ctx.rotate(.18);
 ctx.fillStyle="#182d34";ctx.fillRect(-48,-19,90,100);
 ctx.fillStyle="#3d5559";ctx.fillRect(-41,-53,82,72);
 ctx.fillStyle="#03151d";ctx.fillRect(-35,-47,70,60);
 ctx.strokeStyle="#4ea5ad";ctx.lineWidth=1;
 for(let r of [8,15,23]){ctx.beginPath();ctx.arc(0,-18,r,0,TAU);ctx.stroke()}
 ctx.strokeStyle=sonarCD>0?"#54767a":"#7ffafe";
 ctx.beginPath();ctx.moveTo(0,-18);
 ctx.lineTo(Math.cos(time*2)*22,-18+Math.sin(time*2)*22);ctx.stroke();
 ctx.fillStyle="#98e1dc";ctx.font="8px monospace";ctx.textAlign="center";
 ctx.fillText(sonarCD>0?"CHARGING":"ECHO READY",0,9);
 ctx.restore();
}

function drawHands(bob){
 drawTorchHand(bob,1);
 drawScanner(bob);
}

/* ==========================================================
   SONAR MAP
========================================================== */

let mapPinned=false;

function drawMap(){
 if(!mapOpen)return;
 const s=19,ox=33,oy=35;
 const g=mg;
 g.fillStyle="#031016";g.fillRect(0,0,580,480);
 g.fillStyle="#94e7ed";g.font="bold 13px monospace";
 g.fillText("UNDERCITY // ACOUSTIC SURVEY",22,21);
 g.fillStyle="#72a3ad";g.font="10px monospace";
 g.fillText("NORTH ↑",485,21);

 for(let y=0;y<MH;y++){
  for(let x=0;x<MW;x++){
   if(grid[y][x]===0){
    g.fillStyle="#17323c";
    g.fillRect(ox+x*s,oy+y*s,s,s);
    g.strokeStyle="#1a3a42";
    g.strokeRect(ox+x*s,oy+y*s,s,s);
   }
  }
 }

 function marker(o,color,r=4){
  g.fillStyle=color;
  g.beginPath();
  g.arc(ox+o.x*s,oy+o.y*s,r,0,TAU);g.fill();
 }

 for(const o of objects){
  if(o.done)continue;
  if(o.type==="cell")marker(o,"#ffda57",5);
  if(o.type==="log")marker(o,"#5ddcff",4);
  if(o.type==="pod")marker(o,"#b8ffce",6);
  if(o.type==="relay")marker(o,"#ebf5f5",6);
  if(o.type==="trap")marker(o,"#c594fc",5);
  if(o.type==="flood")marker(o,"#ff7967",4);
 }

 for(const l of lockers)marker(l,"#719386",2.8);

 if(monster.active&&sonarAge<3.2&&!trapped){
  marker(monster,"#fb433d",6);
 }

 if(sonarAge<3.2){
  g.strokeStyle=`rgba(72,227,255,${1-sonarAge/3.2})`;
  g.lineWidth=2;
  g.beginPath();
  g.arc(ox+sonarOrigin.x*s,oy+sonarOrigin.y*s,sonarAge*10*s,0,TAU);
  g.stroke();
 }
 g.lineWidth=1;

 g.save();
 g.translate(ox+player.x*s,oy+player.y*s);
 g.rotate(player.a);
 g.fillStyle="#fff";
 g.beginPath();g.moveTo(9,0);g.lineTo(-6,-5);
 g.lineTo(-3,0);g.lineTo(-6,5);g.closePath();g.fill();
 g.restore();

 g.font="10px monospace";g.textAlign="center";
 g.fillStyle="#b6d6d9";
 for(const sec of sectors){
  g.fillText(sec.name,ox+sec.x*s,oy+sec.y*s-28);
 }
 g.textAlign="left";
 g.fillStyle="#ffda57";g.fillText("● CELL",22,450);
 g.fillStyle="#5ddcff";g.fillText("● LOG",104,450);
 g.fillStyle="#b8ffce";g.fillText("● POD",175,450);
 g.fillStyle="#fff";g.fillText("● REACTOR",250,450);
 g.fillStyle="#c594fc";g.fillText("● TRAP",350,450);
 g.fillStyle="#ff7967";g.fillText("● FLOOD",440,450);
 g.fillStyle="#759ca1";
 g.fillText("TAB: map  |  Sonar reveals moving threats briefly.",22,469);
}

/* ==========================================================
   KEYBOARD, MOUSE AND TOUCH
========================================================== */

function toggleTorch(){
 if(player.battery<1&&!player.torch){
  say("ADRIAN","The torch needs time to recharge.",2);return;
 }
 player.torch=!player.torch;
 tone(player.torch?720:230,.08,.045,"triangle",150);
}

function toggleMap(){
 mapPinned=!mapPinned;
 mapOpen=mapPinned;
 $("map").style.display=mapOpen?"block":"none";
}

document.addEventListener("keydown",e=>{
 if(["Space","Tab","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"]
  .includes(e.code)&&mode==="playing")e.preventDefault();

 if(e.code==="KeyM"&&!e.repeat){
  muted=!muted;applyVolume();
  if(muted)stopVoice();
  if(mode==="playing")say("AUDIO",muted?"Muted":"Restored",1.5);
 }

 if(mode==="record"){
  if((e.code==="KeyE"||e.code==="Escape")&&!e.repeat)closeRecord();
  return;
 }

 if(mode==="ended"){
  if(e.code==="KeyR"&&!e.repeat)start();
  return;
 }

 if(e.code==="Escape"&&!e.repeat){
  if(!$("settingsScreen").classList.contains("hidden")){$("settingsBack").click();return}
  if(mode==="playing")pause();
  else if(mode==="paused")resume();
  return;
 }

 if(mode!=="playing")return;
 keys[e.code]=true;
 if(e.repeat)return;

 if(e.code==="Space")scan();
 if(e.code==="KeyE")interact();
 if(e.code==="KeyF")toggleTorch();
 if(e.code==="KeyQ")throwDecoy();
 if(e.code==="Tab"){
  mapOpen=true;$("map").style.display="block";
 }
 if(e.code==="F3"){
  e.preventDefault();debug=!debug;
  $("debug").style.display=debug?"block":"none";
 }
});

document.addEventListener("keyup",e=>{
 keys[e.code]=false;
 if(e.code==="Tab"){
  mapOpen=false;mapPinned=false;
  $("map").style.display="none";
 }
});

document.addEventListener("mousemove",e=>{
 if(mode!=="playing"||hidden)return;
 if(document.pointerLockElement===canvas){
  let sensitivity=Number($("sensitivity").value)*.00047;
  player.a+=e.movementX*sensitivity;
  player.pitch=clamp(player.pitch-e.movementY*sensitivity*.55,-.3,.3);
 }
});

document.addEventListener("pointerlockchange",()=>{
 if(!document.pointerLockElement&&mode==="playing")pause();
});

canvas.addEventListener("click",()=>{
 if(mode==="playing")capture();
});

let dragging=false,lastDrag=null;

canvas.addEventListener("pointerdown",e=>{
 if(mode!=="playing")return;
 if(e.pointerType==="touch"){
  touchLook={id:e.pointerId,x:e.clientX,y:e.clientY};
 }else if(document.pointerLockElement!==canvas){
  dragging=true;lastDrag={x:e.clientX,y:e.clientY};
 }
 try{canvas.setPointerCapture(e.pointerId)}catch(err){}
});

canvas.addEventListener("pointermove",e=>{
 if(mode!=="playing"||hidden)return;
 let previous=null;
 if(touchLook&&e.pointerId===touchLook.id)previous=touchLook;
 else if(dragging&&lastDrag&&document.pointerLockElement!==canvas)
  previous=lastDrag;
 if(!previous)return;

 let dx=e.clientX-previous.x,dy=e.clientY-previous.y;
 player.a+=dx*.006;
 player.pitch=clamp(player.pitch-dy*.002,-.3,.3);
 previous.x=e.clientX;previous.y=e.clientY;
});

function resetLook(e){
 if(touchLook&&touchLook.id===e.pointerId)touchLook=null;
 dragging=false;lastDrag=null;
}
canvas.addEventListener("pointerup",resetLook);
canvas.addEventListener("pointercancel",resetLook);

let stickId=null;
const stick=$("joystick");

function stickMove(e){
 if(e.pointerId!==stickId)return;
 const r=stick.getBoundingClientRect();
 let x=e.clientX-r.left-r.width/2;
 let y=e.clientY-r.top-r.height/2;
 let magnitude=Math.max(42,Math.hypot(x,y));
 joystick.x=x/magnitude;joystick.y=y/magnitude;
 $("knob").style.transform=
 `translate(${joystick.x*36}px,${joystick.y*36}px)`;
}

stick.addEventListener("pointerdown",e=>{
 stickId=e.pointerId;
 stick.setPointerCapture(e.pointerId);
 stickMove(e);
});
stick.addEventListener("pointermove",stickMove);

function stickEnd(e){
 if(e.pointerId!==stickId)return;
 stickId=null;joystick={x:0,y:0};
 $("knob").style.transform="";
}
stick.addEventListener("pointerup",stickEnd);
stick.addEventListener("pointercancel",stickEnd);

document.querySelectorAll("[data-action]").forEach(button=>{
 button.addEventListener("pointerdown",e=>{
  e.preventDefault();
  if(mode!=="playing")return;
  const action=button.dataset.action;
  if(action==="scan")scan();
  if(action==="use")interact();
  if(action==="torch")toggleTorch();
  if(action==="decoy")throwDecoy();
  if(action==="crouch")crouchToggle=!crouchToggle;
  if(action==="map")toggleMap();
 });
});

$("touchPause").onclick=pause;
$("start").onclick=()=>{mapPinned=false;start()};
$("again").onclick=()=>{mapPinned=false;start()};
$("restart").onclick=()=>{mapPinned=false;start()};
$("resume").onclick=resume;
$("quit").onclick=mainMenu;
$("endMenu").onclick=mainMenu;
$("closeRecord").onclick=closeRecord;

$("how").onclick=()=>{
 hide("menu");show("helpScreen");
};
$("helpBack").onclick=()=>{
 hide("helpScreen");show("menu");
};

$("settings").onclick=()=>{
 previousScreen="menu";hide("menu");
 show("settingsScreen");
};

$("pauseSettings").onclick=()=>{
 previousScreen="pauseScreen";
 hide("pauseScreen");show("settingsScreen");
};

$("settingsBack").onclick=()=>{
 hide("settingsScreen");show(previousScreen);
 applyVolume();
};

const SETTINGS=["volume","sensitivity","reduced","noflash","voice","difficulty"];
const prop=el=>el.type==="checkbox"?"checked":"value";
try{
 const saved=JSON.parse(localStorage.getItem("deadSignalSettings"))||{};
 for(const id of SETTINGS)if(id in saved)$(id)[prop($(id))]=saved[id];
}catch(e){}
for(const id of SETTINGS)$(id).addEventListener("change",()=>{
 try{localStorage.setItem("deadSignalSettings",JSON.stringify(
  Object.fromEntries(SETTINGS.map(k=>[k,$(k)[prop($(k))]]))));}catch(e){}
});

window.addEventListener("blur",()=>{
 keys={};joystick={x:0,y:0};
 if(mode==="playing")pause();
});

/* ==========================================================
   WEBGL2 RENDERER
   Detailed models, PBR materials, planar reflection, rim
   lighting, volumetric light and impact effects.
   Gameplay stays on the 2D grid; if WebGL2 is missing the
   original raycaster above is used instead.
========================================================== */

const gl3d=(()=>{
const out=document.createElement("canvas");
const gl=out.getContext("webgl2",{alpha:false,antialias:true});
if(!gl)return null;
let lost=false;
out.addEventListener("webglcontextlost",e=>{e.preventDefault();lost=true});

const CAM_NEAR=.04,CAM_FAR=40;

/* ---------- SHADERS ---------- */

function program(vs,fs){
 const p=gl.createProgram();
 for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
  const s=gl.createShader(type);
  gl.shaderSource(s,"#version 300 es\nprecision highp float;precision highp int;precision highp sampler2DArray;\n"+src);
  gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(s));
  gl.attachShader(p,s);
 }
 gl.linkProgram(p);
 if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
 const u={},n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
 for(let i=0;i<n;i++){
  const name=gl.getActiveUniform(p,i).name.replace("[0]","");
  u[name]=gl.getUniformLocation(p,name);
 }
 return {p,u};
}

const MAX_LIGHTS=14,MAX_RINGS=8,MAX_BLOBS=16;

// Shared by the surface and volume passes.
const LIGHTING=`
uniform vec4 uLightPos[${MAX_LIGHTS}];
uniform vec4 uLightCol[${MAX_LIGHTS}];
uniform int uLights;
uniform sampler2D uVis;
float visibility(vec2 p,float layer){
 if(layer<0.0)return 1.0;
 vec2 uv=clamp(p/vec2(${MW}.0,${MH}.0),0.001,0.999);
 return texture(uVis,vec2(uv.x,(uv.y+layer)/9.0)).r;
}`;

const surfaceVS=`
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec3 aColor;
layout(location=4) in vec4 aMat;   // texture layer, roughness scale, metalness add, emissive
layout(location=5) in float aSway;
uniform mat4 uProj,uView,uModel;
uniform float uTime,uMirror;
out vec3 vPos,vNormal,vColor;
out vec2 vUv;
flat out vec4 vMat;
void main(){
 vec4 w=uModel*vec4(aPos,1.0);
 w.x+=aSway*(sin(uTime*1.7+w.y*3.0+w.z*4.0)*0.035+sin(uTime*0.7+w.x*2.0)*0.025);
 w.y+=aSway*sin(uTime*1.3+w.x*3.0)*0.03;
 vPos=w.xyz;
 vNormal=mat3(uModel)*aNormal;
 vUv=aUv;vColor=aColor;vMat=aMat;
 vec3 m=w.xyz;
 if(uMirror>0.5)m.z=-m.z;
 gl_Position=uProj*uView*vec4(m,1.0);
}`;

const surfaceFS=`
in vec3 vPos,vNormal,vColor;
in vec2 vUv;
flat in vec4 vMat;
out vec4 outColor;
uniform sampler2DArray uAlbedo,uNormalMap,uOrm;
uniform sampler2D uReflect,uAo;
uniform vec3 uCam,uCamDir,uRim,uAmbient,uFog,uTint;
uniform vec4 uTorch;            // rgb, strength
uniform vec2 uRes;
uniform float uMirror,uTime,uGlow,uViewModel,uUnlit;
uniform vec4 uSonar;            // x, y, age, on
uniform vec4 uRings[${MAX_RINGS}];  // x, y, radius, strength
uniform vec3 uRingCol[${MAX_RINGS}];
uniform vec4 uBlobs[${MAX_BLOBS}];  // x, y, radius, strength
uniform vec3 uPuddles[8];
${LIGHTING}
const float PI=3.14159265;

vec3 toLinear(vec3 c){return pow(c,vec3(2.2));}
vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);}

// Cotangent frame from screen derivatives, so meshes need no stored tangents.
vec3 perturb(vec3 N,vec3 p,vec2 uv,vec3 m){
 vec3 dp1=dFdx(p),dp2=dFdy(p);
 vec2 duv1=dFdx(uv),duv2=dFdy(uv);
 vec3 a=cross(dp2,N),b=cross(N,dp1);
 vec3 T=a*duv1.x+b*duv2.x,B=a*duv1.y+b*duv2.y;
 float s=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-12));
 return normalize(T*s*m.x+B*s*m.y+N*m.z);
}

// Cook-Torrance: GGX distribution, Smith visibility, Schlick fresnel.
vec3 brdf(vec3 N,vec3 V,vec3 L,vec3 albedo,float rough,float metal){
 float NL=max(dot(N,L),0.0);
 if(NL<=0.0)return vec3(0.0);
 vec3 H=normalize(V+L);
 float NV=max(dot(N,V),1e-3),NH=max(dot(N,H),0.0),VH=max(dot(V,H),0.0);
 float a=rough*rough,a2=a*a;
 float d=NH*NH*(a2-1.0)+1.0;
 float D=a2/(PI*d*d+1e-5);
 float k=(rough+1.0)*(rough+1.0)/8.0;
 float G=0.25/((NV*(1.0-k)+k)*(NL*(1.0-k)+k));
 vec3 F0=mix(vec3(0.04),albedo,metal);
 vec3 F=F0+(1.0-F0)*pow(1.0-VH,5.0);
 vec3 diff=(1.0-F)*(1.0-metal)*albedo/PI;
 return (diff+F*min(D*G,16.0))*NL;
}

float puddle(vec2 p){
 float wet=0.0;
 for(int i=0;i<8;i++){
  vec2 d=p-uPuddles[i].xy;
  float r=uPuddles[i].z*(1.0+0.18*sin(atan(d.y,d.x)*5.0+uPuddles[i].x));
  wet=max(wet,1.0-smoothstep(0.86,1.02,length(d)/r));
 }
 return wet;
}

void main(){
 int layer=int(vMat.x+0.5);
 vec3 tc=vec3(vUv,float(layer));
 vec4 alb=texture(uAlbedo,tc);
 vec3 orm=texture(uOrm,tc).rgb;
 vec3 nm=texture(uNormalMap,tc).xyz*2.0-1.0;
 vec3 albedo=toLinear(alb.rgb*vColor*uTint);
 float rough=clamp(orm.g*vMat.y,0.05,1.0);
 float metal=clamp(orm.b+vMat.z,0.0,1.0);
 float ao=orm.r;
 float emissive=vMat.w*uGlow;

 vec3 Ng=normalize(vNormal);
 vec3 toCam=uCam-vPos;
 if(uMirror>0.5)toCam=vec3(uCam.xy,-uCam.z)-vPos;
 vec3 V=normalize(toCam);
 if(dot(Ng,V)<0.0)Ng=-Ng;
 vec3 N=perturb(Ng,vPos,vUv,nm);

 bool deck=layer==2&&Ng.z>0.9&&vPos.z<0.01;
 float wet=0.0;
 if(deck){
  wet=puddle(vPos.xy);
  albedo*=mix(1.0,0.25,wet);
  rough=mix(rough,0.04,wet);
  float ripple=sin(vPos.x*38.0+uTime*3.1)*sin(vPos.y*31.0-uTime*2.3);
  vec3 wn=vec3(cos(vPos.x*38.0+uTime*3.1)*0.02,cos(vPos.y*31.0-uTime*2.3)*0.02,1.0)+ripple*0.004;
  for(int i=0;i<${MAX_RINGS};i++){
   vec2 d=vPos.xy-uRings[i].xy;
   float len=length(d),x=(len-uRings[i].z)*22.0;
   wn.xy+=d/max(len,0.001)*sin(x*2.0)*exp(-x*x*0.25)*uRings[i].w*0.35;
  }
  N=normalize(mix(N,normalize(wn),max(wet,0.15)));
  if(wet>0.5)albedo*=0.8;
 }

 // Contact and corner occlusion.
 vec2 probe=vPos.xy+Ng.xy*0.12;
 float corner=texture(uAo,probe/vec2(${MW}.0,${MH}.0)).r;
 if(uViewModel<0.5){
  if(Ng.z>0.7&&vPos.z<0.05)ao*=corner;
  else if(abs(Ng.z)<0.5)ao*=mix(0.45,1.0,smoothstep(0.0,0.22,vPos.z))*mix(0.6,1.0,smoothstep(0.0,0.16,1.0-vPos.z));
  if(Ng.z>0.7&&vPos.z<0.05){
   for(int i=0;i<${MAX_BLOBS};i++){
    float d=length(vPos.xy-uBlobs[i].xy)/max(uBlobs[i].z,0.001);
    ao*=1.0-uBlobs[i].w*(1.0-smoothstep(0.35,1.25,d));
   }
  }
 }

 vec3 color=albedo*uAmbient*(0.55+0.45*N.z*0.5+0.22)*ao;
 float NV=max(dot(N,V),0.0);
 // Cheap environment term so metals never turn black.
 vec3 F0=mix(vec3(0.04),albedo,metal);
 vec3 R=reflect(-V,N);
 vec3 env=mix(uAmbient*0.35,uAmbient*1.6,smoothstep(-0.4,0.9,R.z))+pow(max(R.z,0.0),12.0)*uAmbient*4.0;
 color+=env*(F0+(max(vec3(1.0-rough),F0)-F0)*pow(1.0-NV,5.0))*ao*(1.0-rough*0.6);

 for(int i=0;i<uLights;i++){
  vec3 d=uLightPos[i].xyz-vPos;
  float dist=length(d),radius=uLightPos[i].w;
  if(dist>radius)continue;
  float x=dist/radius,att=(1.0-x*x*x*x);
  att=att*att/(1.0+dist*dist*1.6);
  float vis=uViewModel>0.5?1.0:visibility(probe,uLightCol[i].w);
  color+=brdf(N,V,d/max(dist,1e-4),albedo,max(rough,0.12),metal)*uLightCol[i].rgb*att*vis*mix(1.0,ao,0.5);
 }

 // Hand torch: a spotlight that leaves from the camera.
 if(uTorch.a>0.0){
  vec3 d=uCam+vec3(0.0,0.0,-0.06)-vPos;
  float dist=length(d);
  vec3 L=d/dist;
  float cone=smoothstep(0.76,0.985,dot(-L,uCamDir));
  float att=cone*uTorch.a/(1.8+dist*dist*0.3);
  color+=brdf(N,V,L,albedo,max(rough,0.16),metal)*uTorch.rgb*att;
 }

 // Planar reflection of the whole scene in the wet deck.
 if(deck&&uMirror<0.5){
  vec2 uv=gl_FragCoord.xy/uRes+N.xy*mix(0.05,0.03,wet);
  float lod=mix(clamp(rough*5.5,1.0,4.0),0.0,wet);
  vec3 refl=toLinear(textureLod(uReflect,uv,lod).rgb)*mix(1.0,1.35,wet);
  float fres=0.04+0.96*pow(1.0-clamp(V.z,0.0,1.0),4.0);
  float amount=mix((1.0-rough)*(0.18+fres*0.9),0.55+fres*0.45,wet);
  color+=refl*clamp(amount,0.0,1.0)*mix(ao,1.0,wet);
 }

 color+=toLinear(vColor*uTint)*emissive;

 // Rim light: a coloured edge that lifts shapes out of the dark.
 color+=uRim*pow(1.0-clamp(dot(Ng,V),0.0,1.0),3.0)*(0.6+0.4*clamp(N.z+0.5,0.0,1.0));

 // Sonar wavefront and its afterglow.
 if(uSonar.w>0.5){
  float sd=length(vPos.xy-uSonar.xy),diff=uSonar.z*10.0-sd;
  if(diff>0.0){
   float front=exp(-diff*diff*5.0),after=max(0.0,1.0-diff/22.0)*max(0.0,1.0-uSonar.z/3.4);
   vec2 g=abs(fract(vec2(vPos.x+vPos.y,vPos.z)*4.0)-0.5);
   float grid=smoothstep(0.45,0.5,max(g.x,g.y));
   float edge=pow(1.0-NV,2.0)+length(fwidth(Ng))*2.0;
   color+=vec3(0.05,0.75,0.95)*(front*0.22*smoothstep(0.3,2.5,sd)+after*(0.015+grid*0.07+min(edge,1.0)*0.22));
  }
 }

 // Impact shockwaves travelling over surfaces.
 for(int i=0;i<${MAX_RINGS};i++){
  if(uRings[i].w<=0.0)continue;
  float x=(length(vPos.xy-uRings[i].xy)-uRings[i].z)*14.0;
  color+=uRingCol[i]*exp(-x*x)*uRings[i].w*(deck?1.0:0.4)*(1.0-smoothstep(0.1,0.6,vPos.z));
 }

 float d=length(uCam-vPos);
 color=mix(color,uFog,1.0-exp(-max(d-1.0,0.0)*0.085));
 if(uUnlit>0.5)color=toLinear(alb.rgb*vColor);
 color=aces(color*1.25);
 outColor=vec4(pow(color,vec3(1.0/2.2)),1.0);
}`;

const quadVS=`
out vec2 vUv;
void main(){
 vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
 vUv=p;
 gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;

// Volumetric light: march each view ray and gather lamp and torch light in the water.
const volumeFS=`
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDepth;
uniform vec3 uCam,uFwd,uRight;
uniform float uHz,uProjScale,uTime,uTorchOn;
uniform vec2 uRes;
${LIGHTING}
float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float noise(vec3 p){
 vec3 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
 float a=mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y);
 float b=mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y);
 return mix(a,b,f.z);
}
void main(){
 float z=texture(uDepth,vUv).r*2.0-1.0;
 float f=2.0*${CAM_NEAR}*${CAM_FAR}.0/(${CAM_FAR+CAM_NEAR}-z*${CAM_FAR-CAM_NEAR});
 float sx=(vUv.x-0.5)*uRes.x,sy=(1.0-vUv.y)*uRes.y;
 vec3 ray=uFwd+uRight*(sx/uProjScale)+vec3(0.0,0.0,(uHz-sy)/uProjScale);
 float end=min(f,9.0);
 const int STEPS=${mobile?16:28};
 float stepLen=end/float(STEPS);
 float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))));
 float rayLen=length(ray);
 vec3 sum=vec3(0.0);
 for(int s=0;s<STEPS;s++){
  float t=(float(s)+jitter)*stepLen+0.05;
  vec3 p=uCam+ray*t;
  if(p.z<0.0||p.z>1.0)continue;
  float dust=0.45+1.1*noise(p*3.2+vec3(uTime*0.12,uTime*0.05,-uTime*0.18));
  vec3 lit=vec3(0.0);
  for(int i=0;i<uLights;i++){
   if(uLightCol[i].w<0.0)continue;
   vec3 d=p-uLightPos[i].xyz;
   float below=uLightPos[i].z-p.z;
   float r2=dot(d.xy,d.xy);
   if(r2>4.0)continue;
   float width=0.14+max(below,0.0)*0.42;
   float cone=exp(-r2/(width*width))*smoothstep(-0.05,0.12,below)/(1.0+below*1.2);
   // Slats in the fixture break the cone into separate shafts.
   float a=atan(d.y,d.x);
   cone*=0.55+0.45*smoothstep(-0.3,0.6,sin(a*7.0+uLightCol[i].w*2.0+uTime*0.25));
   float halo=0.05/(1.0+dot(d,d)*5.0);
   lit+=uLightCol[i].rgb*(cone*0.55+halo)*visibility(p.xy,uLightCol[i].w);
  }
  if(uTorchOn>0.0){
   float along=dot(ray,uFwd)*t;
   float c=dot(normalize(ray),uFwd);
   lit+=vec3(0.75,0.95,1.0)*uTorchOn*pow(smoothstep(0.82,1.0,c),2.0)*smoothstep(0.2,0.9,along)/(1.0+along*along*0.9)*0.16;
  }
  sum+=lit*dust;
 }
 sum*=stepLen*rayLen*0.34;
 outColor=vec4(sum/(1.0+sum),1.0);
}`;

const compositeFS=`
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene,uVolume;
uniform vec2 uTexel;
void main(){
 vec3 v=vec3(0.0);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)v+=texture(uVolume,vUv+vec2(x,y)*uTexel*1.3).rgb;
 v/=9.0;
 vec3 c=texture(uScene,vUv).rgb;
 outColor=vec4(c+v*(1.0-c*0.6),1.0);
}`;

const particleVS=`
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;
layout(location=2) in vec2 aCorner;
uniform mat4 uProj,uView;
uniform float uMirror;
out vec4 vColor;
out vec2 vCorner;
void main(){
 vec3 p=aPos;
 if(uMirror>0.5)p.z=-p.z;
 vColor=aColor;vCorner=aCorner;
 gl_Position=uProj*uView*vec4(p,1.0);
}`;
const particleFS=`
in vec4 vColor;
in vec2 vCorner;
out vec4 outColor;
void main(){
 float a=vColor.a*(1.0-smoothstep(0.25,1.0,dot(vCorner,vCorner)));
 outColor=vec4(vColor.rgb*a,a);
}`;

let surface,volume,composite,particle;
try{
 surface=program(surfaceVS,surfaceFS);
 volume=program(quadVS,volumeFS);
 composite=program(quadVS,compositeFS);
 particle=program(particleVS,particleFS);
}catch(e){console.warn("WebGL renderer disabled:",e.message);return null}

/* ---------- PROCEDURAL PBR TEXTURES ---------- */
// Layers: 0 hull panel, 1 machinery, 2 deck plate, 3 ceiling, 4 bare metal,
// 5 painted steel, 6 organic hide, 7 signs, 8 plain.
const TS=256,LAYERS=9;
const SIGNS=["POD 01","FLOOD","ECHO","POWER","CITY SIGNAL","DANGER","VARGA","UNDERCITY"];
const signUv=i=>[0,i/8,1,(i+1)/8];

function vnoise(x,y,cell,seed){
 const m=TS/cell,gx=Math.floor(x/cell),gy=Math.floor(y/cell),fx=x/cell-gx,fy=y/cell-gy;
 const n=(i,j)=>hash(((gx+i)%m+m)%m+seed,((gy+j)%m+m)%m+seed*7);
 const sx=fx*fx*(3-2*fx),sy=fy*fy*(3-2*fy);
 return (n(0,0)*(1-sx)+n(1,0)*sx)*(1-sy)+(n(0,1)*(1-sx)+n(1,1)*sx)*sy;
}
const fbm=(x,y,s)=>vnoise(x,y,64,s)*.5+vnoise(x,y,16,s+1)*.3+vnoise(x,y,4,s+2)*.2;
const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t)};

// Each material returns [r,g,b,height,roughness,metalness] for one texel.
const MATERIALS=[
 (x,y,n)=>{ // hull panel with bevels, rivets, rust streaks
  const px=x%128,py=y<176?y:y-176,ph=y<176?176:80;
  const edge=Math.min(px,127-px,py,ph-1-py);
  let h=smooth(1,7,edge),c=[96,120,128],rough=.48,metal=.55;
  const rv=Math.hypot((px<64?px:127-px)-12,(py<ph/2?py:ph-1-py)-12);
  if(rv<4.5){h+=Math.sqrt(1-(rv/4.5)**2)*.8;c=[150,168,172];rough=.3;metal=.9}
  if(y>186&&y<212){const s=((x+y)%40)<20;c=s?[188,142,44]:[30,34,32];rough=.55;metal=.1}
  if(y>52&&y<60&&px>20&&px<108){h-=.5;c=[30,40,46]}
  const rust=smooth(.56,.74,fbm(x,y,11)+(y/TS-.5)*.25+(edge<9?.1:0));
  const streak=smooth(.62,.8,vnoise(x,0,4,5))*vnoise(x,y,64,9)*.7;
  const k=Math.max(rust,streak);
  c=c.map((v,i)=>v*(1-k)+[104,60,34][i]*k);
  rough+=k*.35;metal*=1-k*.8;
  if(edge<2){c=[24,32,38];h=0}
  const scratch=vnoise(x*4%TS,y,4,21)>.86?26:0;
  return [c[0]+scratch+(n-.5)*26,c[1]+scratch+(n-.5)*26,c[2]+scratch+(n-.5)*26,h+n*.08-k*.1,rough-(scratch?.2:0),metal];
 },
 (x,y,n)=>{ // machinery: louvres, sub panels, conduits
  let h=.5,c=[72,86,92],rough=.38,metal=.75;
  const e=Math.min(x,255-x,y,255-y);
  if(e<12){h=1;c=[112,126,130];rough=.3}
  if(x>30&&x<226&&y>96&&y<200){const s=(y-96)%18;h=s<10?.75-s*.05:.05;c=s<10?[88,100,106]:[14,18,22]}
  if(x>36&&x<118&&y>28&&y<80){h=.8;c=[44,56,64];rough=.25;if(x%20<3||y%18<3){h=.6;c=[24,30,34]}}
  const r=Math.hypot(x-180,y-54);
  if(r<30){h=r>22?1:.35;c=r>22?[160,150,120]:[20,30,30];rough=.2;if(r<20&&Math.abs(Math.atan2(y-54,x-180)+2.2)<.09){c=[230,90,60]}}
  if(y>214&&y<244){const p=(y-214)/30;h=.4+Math.sin(p*PI)*.8;c=[118,84,52];rough=.35;metal=.85;if(x%64<10){h+=.25;c=[140,140,136]}}
  const g=smooth(.55,.8,fbm(x,y,31));
  return [c[0]*(1-g*.45)+(n-.5)*20,c[1]*(1-g*.45)+(n-.5)*20,c[2]*(1-g*.45)+(n-.5)*20,h+n*.05,rough+g*.3,metal];
 },
 (x,y,n)=>{ // deck: tread plate with drain seams
  const tx=x%128,ty=y%128,e=Math.min(tx,127-tx,ty,127-ty);
  let h=smooth(1,5,e)*.5,c=[70,84,90],rough=.42,metal=.7;
  const cell=(Math.floor(x/32)+Math.floor(y/32))%2,u=x%32-16,v=y%32-16;
  const a=cell?u:v,b=cell?v:u;
  if(Math.hypot(a/11,b/3.2)<1&&e>8){h+=.45;c=[108,122,126];rough=.28}
  if(e<3){c=[18,24,28];h=0;rough=.8;metal=.2}
  const g=smooth(.5,.78,fbm(x,y,41));
  c=c.map((v,i)=>v*(1-g)+[54,44,34][i]*g);
  return [c[0]+(n-.5)*22,c[1]+(n-.5)*22,c[2]+(n-.5)*22,h+n*.06,rough+g*.35,metal*(1-g*.7)];
 },
 (x,y,n)=>{ // ceiling: coffered panels
  const tx=x%128,ty=y%128,e=Math.min(tx,127-tx,ty,127-ty);
  let h=smooth(4,16,e),c=[52,66,74],rough=.65,metal=.45;
  if(e<5){h=.1;c=[30,40,46]}
  if(tx>32&&tx<96&&ty>32&&ty<96&&(ty%12)<5){h-=.4;c=[16,22,26]}
  const g=smooth(.55,.8,fbm(x,y,51));
  return [c[0]*(1-g*.4)+(n-.5)*18,c[1]*(1-g*.4)+(n-.5)*18,c[2]*(1-g*.4)+(n-.5)*18,h+n*.05,rough+g*.2,metal];
 },
 (x,y,n)=>{ // brushed bare metal
  const b=vnoise(x,(y*16)%TS,4,61)*.6+n*.4;
  return [170+b*50,178+b*50,182+b*50,.5+b*.05+fbm(x,y,62)*.08,.24+b*.18+smooth(.6,.8,fbm(x,y,63))*.3,.95];
 },
 (x,y,n)=>{ // painted steel chipped to primer
  const chip=smooth(.66,.7,fbm(x,y,71)),deep=smooth(.73,.76,fbm(x,y,71));
  let v=228+(n-.5)*24-smooth(.45,.8,fbm(x,y,72))*50,c=[v,v,v];
  if(chip)c=[150,84,52];
  if(deep)c=[180,190,194];
  return [...c,.6-chip*.15-deep*.1+n*.04,deep?.28:chip?.8:.4,deep?.9:.12];
 },
 (x,y,n)=>{ // wet ridged hide
  const w=fbm(x,y,81),r=Math.abs(vnoise(x,y,16,83)-.5)*2,pore=vnoise(x,y,4,84);
  const v=150+w*110-(r<.14?60:0);
  return [v,v*.98,v*.96,r*.7+pore*.25+w*.3,.22+pore*.24,.05];
 },
 null, // signs, drawn with canvas text
 (x,y,n)=>[235+n*20,235+n*20,235+n*20,.5,.55,0]
];

function buildTextures(){
 const size=TS*TS*4*LAYERS;
 const albedo=new Uint8Array(size),normal=new Uint8Array(size),orm=new Uint8Array(size);
 const sign=document.createElement("canvas");sign.width=sign.height=TS;
 const sg=sign.getContext("2d");
 sg.fillStyle="#06141a";sg.fillRect(0,0,TS,TS);
 sg.textAlign="center";sg.textBaseline="middle";sg.font="bold 25px monospace";
 SIGNS.forEach((t,i)=>{sg.strokeStyle="#3d7f88";sg.strokeRect(3,i*32+3,250,26);sg.fillStyle="#e8ffff";sg.fillText(t,128,i*32+17)});
 const signPx=sg.getImageData(0,0,TS,TS).data;
 const height=new Float32Array(TS*TS);
 MATERIALS.forEach((mat,layer)=>{
  const base=layer*TS*TS*4;
  for(let y=0;y<TS;y++)for(let x=0;x<TS;x++){
   const i=y*TS+x,k=base+i*4;
   const [r,g,b,h,rough,metal]=mat?mat(x,y,hash(x+layer*13,y)):[signPx[i*4],signPx[i*4+1],signPx[i*4+2],.5,.2,.1];
   albedo[k]=clamp(r,0,255);albedo[k+1]=clamp(g,0,255);albedo[k+2]=clamp(b,0,255);albedo[k+3]=255;
   height[i]=h;
   orm[k+1]=clamp(rough,0,1)*255;orm[k+2]=clamp(metal,0,1)*255;orm[k+3]=255;
  }
  for(let y=0;y<TS;y++)for(let x=0;x<TS;x++){
   const at=(a,b)=>height[((b+TS)%TS)*TS+(a+TS)%TS];
   const dx=(at(x+1,y)-at(x-1,y))*2.4,dy=(at(x,y+1)-at(x,y-1))*2.4;
   const len=Math.hypot(dx,dy,1),k=base+(y*TS+x)*4;
   normal[k]=(-dx/len*.5+.5)*255;normal[k+1]=(-dy/len*.5+.5)*255;normal[k+2]=(1/len*.5+.5)*255;normal[k+3]=255;
   // Cavity occlusion from how far a texel sits below its neighbours.
   const around=(at(x+5,y)+at(x-5,y)+at(x,y+5)+at(x,y-5))/4;
   orm[k]=clamp(1-(around-at(x,y))*.9,.35,1)*255;
  }
 });
 const aniso=gl.getExtension("EXT_texture_filter_anisotropic");
 [albedo,normal,orm].forEach((data,unit)=>{
  gl.activeTexture(gl.TEXTURE0+unit);
  const t=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY,t);
  gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.RGBA8,TS,TS,LAYERS,0,gl.RGBA,gl.UNSIGNED_BYTE,data);
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  if(aniso)gl.texParameterf(gl.TEXTURE_2D_ARRAY,aniso.TEXTURE_MAX_ANISOTROPY_EXT,4);
 });
}

/* ---------- BAKED VISIBILITY AND OCCLUSION ---------- */

const VS=8;
function grayTexture(unit,w,h,data){
 gl.activeTexture(gl.TEXTURE0+unit);
 const t=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,t);
 gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,w,h,0,gl.RED,gl.UNSIGNED_BYTE,data);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
}
function blur(src,w,h,r){
 const tmp=new Float32Array(w*h),dst=new Float32Array(w*h);
 for(const [from,to,dx,dy] of [[src,tmp,1,0],[tmp,dst,0,1]])
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   let s=0;
   for(let i=-r;i<=r;i++)s+=from[clamp(y+i*dy,0,h-1)*w+clamp(x+i*dx,0,w-1)];
   to[y*w+x]=s/(r*2+1);
  }
 return dst;
}
function bakeMaps(){
 const w=MW*VS,h=MH*VS,vis=new Uint8Array(w*h*9),layer=new Float32Array(w*h);
 sectors.forEach((l,n)=>{
  layer.fill(0);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const p={x:(x+.5)/VS,y:(y+.5)/VS};
   if(!wall(p.x,p.y)&&dist(p,l)<7&&lineClear(p,l))layer[y*w+x]=255;
  }
  blur(layer,w,h,2).forEach((v,i)=>vis[n*w*h+i]=v);
 });
 grayTexture(4,w,h*9,vis);
 const open=new Float32Array(w*h);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)open[y*w+x]=wall((x+.5)/VS,(y+.5)/VS)?0:1;
 const ao=Uint8Array.from(blur(blur(open,w,h,3),w,h,2),v=>clamp(v*1.25,0,1)*255);
 grayTexture(5,w,h,ao);
}

/* ---------- MESH BUILDER ---------- */

const FLOATS=16;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const l=Math.hypot(a[0],a[1],a[2])||1;return [a[0]/l,a[1]/l,a[2]/l]};

// Material presets: colour, texture layer, roughness scale, extra metalness, emissive.
const M=(color,layer=5,rough=1,metal=0,glow=0)=>({color:color.map(v=>v/255),layer,rough,metal,glow});
const STEEL=M([205,215,218],4),DARKSTEEL=M([92,104,110],4,1.2),BRASS=M([226,174,96],4),COPPER=M([205,120,82],4,1.1),
 RUBBER=M([34,38,42],8,1.4),PAINT=M([98,126,134]),YELLOW=M([214,164,50]),RED=M([168,56,44]),BLUE=M([56,104,140]),
 BLACK=M([26,32,36],5,.9),WOOD=M([150,108,68],6,2.6),WAX=M([232,218,184],8,.7),PAPER=M([224,218,198],8,1.6),GLASS=M([40,70,80],8,.12,.6);
const GLOW=(c,s=1.6)=>M(c,8,.4,0,s);

class Mesh{
 constructor(){this.v=[];this.sway=0;this.frame=[[1,0,0],[0,1,0],[0,0,1],[0,0,0]]}
 // Local frame: place what follows at (x,y,z), turned about the vertical.
 at(x,y,z,turn=0){
  const c=Math.cos(turn),s=Math.sin(turn);
  this.frame=[[c,s,0],[-s,c,0],[0,0,1],[x,y,z]];return this;
 }
 _p(p){const [a,b,c,o]=this.frame;return [o[0]+a[0]*p[0]+b[0]*p[1]+c[0]*p[2],o[1]+a[1]*p[0]+b[1]*p[1]+c[1]*p[2],o[2]+a[2]*p[0]+b[2]*p[1]+c[2]*p[2]]}
 _n(n){const [a,b,c]=this.frame;return [a[0]*n[0]+b[0]*n[1]+c[0]*n[2],a[1]*n[0]+b[1]*n[1]+c[1]*n[2],a[2]*n[0]+b[2]*n[1]+c[2]*n[2]]}
 vert(p,n,uv,m,sway){
  const q=this._p(p),r=this._n(n);
  this.v.push(q[0],q[1],q[2],r[0],r[1],r[2],uv[0],uv[1],m.color[0],m.color[1],m.color[2],m.layer,m.rough,m.metal,m.glow,sway===undefined?this.sway:sway);
 }
 tri(a,b,c,m,n,uv){
  n=n||unit(cross(sub(b,a),sub(c,a)));
  uv=uv||[a,b,c].map(p=>Math.abs(n[2])>.7?[p[0]*2,p[1]*2]:Math.abs(n[0])>Math.abs(n[1])?[p[1]*2,-p[2]*2]:[p[0]*2,-p[2]*2]);
  this.vert(a,n,uv[0],m);this.vert(b,n,uv[1],m);this.vert(c,n,uv[2],m);
 }
 quad(a,b,c,d,m,uv){
  const n=unit(cross(sub(b,a),sub(d,a)));
  this.tri(a,b,c,m,n,uv&&[uv[0],uv[1],uv[2]]);this.tri(a,c,d,m,n,uv&&[uv[0],uv[2],uv[3]]);
 }
 // Box centred on (x,y), standing on z, with chamfered edges.
 box(x,y,z,sx,sy,sz,m,bevel=.008){
  const h=[sx/2,sy/2,sz/2],o=[x,y,z+sz/2],b=Math.min(bevel,h[0]*.6,h[1]*.6,h[2]*.6);
  // For a face on one axis, pull the other two axes in by the bevel.
  const pt=(sign,axis)=>o.map((v,i)=>v+sign[i]*(i===axis?h[i]:h[i]-b));
  for(let a=0;a<3;a++)for(const s of [-1,1]){
   const u=(a+1)%3,w=(a+2)%3,n=[0,0,0];n[a]=s;
   const c=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>{const g=[0,0,0];g[a]=s;g[u]=i;g[w]=j;return pt(g,a)});
   const uv=c.map(p=>a===2?[p[0]*2,p[1]*2]:a===0?[p[1]*2,-p[2]*2]:[p[0]*2,-p[2]*2]);
   this.tri(c[0],c[1],c[2],m,n,[uv[0],uv[1],uv[2]]);this.tri(c[0],c[2],c[3],m,n,[uv[0],uv[2],uv[3]]);
  }
  if(b<=0)return this;
  for(let a=0;a<3;a++){ // twelve edge strips
   const u=(a+1)%3,w=(a+2)%3;
   for(const i of [-1,1])for(const j of [-1,1]){
    const g=t=>{const s=[0,0,0];s[a]=t;s[u]=i;s[w]=j;return s};
    const n=[0,0,0];n[u]=i*.707;n[w]=j*.707;
    const p=pt(g(-1),u),q=pt(g(1),u),r=pt(g(1),w),t=pt(g(-1),w);
    this.tri(p,q,r,m,n);this.tri(p,r,t,m,n);
   }
  }
  for(let k=0;k<8;k++){ // eight corners
   const s=[k&1?1:-1,k&2?1:-1,k&4?1:-1];
   this.tri(pt(s,0),pt(s,1),pt(s,2),m,unit(s));
  }
  return this;
 }
 // Surface of revolution from [radius, height] pairs, smooth shaded.
 lathe(x,y,z,profile,m,sides=20){
  for(let j=0;j<profile.length-1;j++){
   const [r0,z0,m0]=profile[j],[r1,z1]=profile[j+1],mat=m0||m;
   const nr=z1-z0,nz=r0-r1,l=Math.hypot(nr,nz)||1;
   for(let i=0;i<sides;i++){
    const a=i/sides*TAU,b=(i+1)/sides*TAU;
    const P=(t,r,h)=>[x+Math.cos(t)*r,y+Math.sin(t)*r,z+h],N=t=>[Math.cos(t)*nr/l,Math.sin(t)*nr/l,nz/l];
    const U=(t,h)=>[t/TAU*4,-(z+h)*2];
    const quad=[[a,r0,z0],[b,r0,z0],[b,r1,z1],[a,r1,z1]];
    for(const k of [0,1,2,0,2,3]){const [t,r,h]=quad[k];this.vert(P(t,r,h),N(t),U(t,h),mat)}
   }
  }
  return this;
 }
 cyl(x,y,z,r,h,m,sides=16,bevel=.006){
  const b=Math.min(bevel,r*.4,h*.4);
  return this.lathe(x,y,z,[[0,0],[r-b,0],[r,b],[r,h-b],[r-b,h],[0,h]],m,sides);
 }
 // Smooth tapered tube between two points; sway values allow hanging things to move.
 tube(a,b,r1,r2,m,sides=8,s1,s2){
  const n=unit(sub(b,a));
  const u=unit(Math.abs(n[2])<.9?cross(n,[0,0,1]):cross(n,[1,0,0])),w=cross(n,u);
  const slope=(r1-r2)/(Math.hypot(...sub(b,a))||1),len=Math.hypot(...sub(b,a));
  for(let i=0;i<sides;i++){
   const ring=t=>{const c=Math.cos(t),s=Math.sin(t);return add(mul(u,c),mul(w,s))};
   const d0=ring(i/sides*TAU),d1=ring((i+1)/sides*TAU);
   const q=[[a,d0,r1,i,0,s1],[a,d1,r1,i+1,0,s1],[b,d1,r2,i+1,1,s2],[b,d0,r2,i,1,s2]];
   for(const k of [0,1,2,0,2,3]){
    const [c,d,r,t,e,sw]=q[k];
    this.vert(add(c,mul(d,r)),unit(add(d,mul(n,slope))),[t/sides*2,e*len*4],m,sw);
   }
  }
  return this;
 }
 ball(x,y,z,rx,ry,rz,m,sides=12,rings=8){
  const P=(i,j)=>{const a=i/sides*TAU,b=j/rings*PI-PI/2;return [Math.cos(b)*Math.cos(a),Math.cos(b)*Math.sin(a),Math.sin(b)]};
  for(let j=0;j<rings;j++)for(let i=0;i<sides;i++){
   const q=[[i,j],[i+1,j],[i+1,j+1],[i,j+1]];
   for(const k of [0,1,2,0,2,3]){
    const [a,b]=q[k],d=P(a,b);
    this.vert([x+d[0]*rx,y+d[1]*ry,z+d[2]*rz],unit([d[0]/rx,d[1]/ry,d[2]/rz]),[a/sides*2,b/rings],m);
   }
  }
  return this;
 }
 // Ring of tube segments in the plane spanned by the unit vectors u and w.
 torus(c,u,w,R,r,m,segments=24,sides=8){
  if(mobile){segments=Math.max(10,segments>>1);sides=Math.max(4,sides-2)}
  const P=i=>add(c,add(mul(u,Math.cos(i/segments*TAU)*R),mul(w,Math.sin(i/segments*TAU)*R)));
  for(let i=0;i<segments;i++)this.tube(P(i),P(i+1),r,r,m,sides);
  return this;
 }
}

function makeVAO(data,usage){
 const vao=gl.createVertexArray(),buf=gl.createBuffer();
 gl.bindVertexArray(vao);
 gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 gl.bufferData(gl.ARRAY_BUFFER,data,usage);
 [[0,3,0],[1,3,3],[2,2,6],[3,3,8],[4,4,11],[5,1,15]].forEach(([loc,size,off])=>{
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc,size,gl.FLOAT,false,FLOATS*4,off*4);
 });
 gl.bindVertexArray(null);
 return {vao,buf,count:data.length/FLOATS};
}
const bake=mesh=>makeVAO(new Float32Array(mesh.v),gl.STATIC_DRAW);

/* ---------- MODELS ---------- */
// Each is built at the origin with its front facing +y unless noted.

function bolts(g,y,z,xs,m=STEEL){for(const x of xs)g.ball(x,y,z,.009,.006,.009,m,6,mobile?2:4)}

function barrel(g){
 const body=hash(g.frame[3][0],g.frame[3][1])>.5?YELLOW:BLUE;
 g.lathe(0,0,0,[[0,0],[.13,0],[.145,.012],[.135,.03],[.15,.06],[.158,.13],[.17,.145],[.158,.16],[.168,.23],[.158,.3],[.17,.315],[.158,.33],[.15,.4],[.135,.43],[.145,.448],[.13,.46],[.12,.442],[0,.442]],body,28);
 for(const z of [.145,.315])g.torus([0,0,z],[1,0,0],[0,1,0],.168,.006,DARKSTEEL,28,5);
 g.cyl(.06,.02,.442,.028,.018,DARKSTEEL,10);g.cyl(-.05,-.05,.442,.016,.012,STEEL,8);
}

function crate(g){
 const s=.34,h=.3,t=.04;
 g.box(0,0,.012,s-.05,s-.05,h-.024,WOOD,.004);
 for(const x of [-1,1])for(const y of [-1,1])g.box(x*(s-t)/2,y*(s-t)/2,0,t,t,h,WOOD,.008);
 for(const z of [0,h-t])for(const k of [-1,1]){
  g.box(0,k*(s-t)/2,z,s-t*2,t,t,WOOD);g.box(k*(s-t)/2,0,z,t,s-t*2,t,WOOD);
 }
 for(const k of [-1,1]){
  g.tube([-.11,k*.152,.055],[.11,k*.152,.245],.016,.016,WOOD,4);
  g.tube([k*.152,.11,.055],[k*.152,-.11,.245],.016,.016,WOOD,4);
  for(const x of [-.15,.15])bolts(g,k*.172,.02,[x],DARKSTEEL),bolts(g,k*.172,.28,[x],DARKSTEEL);
 }
}

function candle(g){
 for(const [x,y,r,h] of [[0,0,.022,.12],[.05,.02,.017,.08],[-.035,.04,.014,.055]]){
  g.lathe(x,y,0,[[0,0],[r*1.7,0],[r*1.4,.006],[r*1.05,.012],[r,h-.01],[r*.85,h],[r*.5,h-.006],[0,h-.004]],WAX,12);
  for(let i=0;i<4;i++){const a=i*1.7+x*30;g.tube([x+Math.cos(a)*r,y+Math.sin(a)*r,h-.004],[x+Math.cos(a)*r,y+Math.sin(a)*r,h*.45],.005,.003,WAX,5)}
  g.tube([x,y,h-.008],[x+.003,y,h+.014],.0025,.002,BLACK,4);
  g.lathe(x,y,h+.012,[[0,0],[.008,.008],[.006,.02],[0,.042]],GLOW([255,170,70],3),8);
 }
}

function note(g){
 g.box(0,0,0,.14,.1,.006,PAPER,.001);
 for(let i=0;i<5;i++)g.box(-.008,-.03+i*.015,.006,.09-hash(i,3)*.04,.003,.001,BLACK,0);
 g.tube([.06,-.05,.012],[.1,.04,.012],.006,.006,RED,8);
}

function skull(g){
 const model=MODELS.prop_20_skull,k=.11/100;
 for(const t of model){
  const m=M([t[9]*.82,t[10]*.8,t[11]*.76],6,2);
  g.tri(...[0,3,6].map(i=>[t[i]*k,t[i+1]*k,t[i+2]*k]),m);
 }
}

function locker(g){
 g.box(0,0,0,.38,.26,.04,DARKSTEEL);
 g.box(0,0,.04,.36,.24,.86,PAINT,.016);
 g.box(0,.122,.07,.3,.012,.8,M([74,100,110]),.005);
 for(let i=0;i<7;i++)g.box(0,.132,.66+i*.024,.2,.008,.009,BLACK,.002),g.box(0,.132,.14+i*.024,.2,.008,.009,BLACK,.002);
 for(const z of [.18,.48,.76])g.cyl(-.155,.128,z,.011,.07,STEEL,8);
 g.box(.1,.138,.43,.028,.02,.11,STEEL,.005);
 g.box(.1,.152,.46,.012,.02,.05,BLACK,.003);
 g.box(-.06,.13,.53,.06,.006,.022,GLOW([70,220,180],1),.002);
 bolts(g,.128,.09,[-.13,.13]);bolts(g,.128,.85,[-.13,.13]);
 g.box(0,0,.9,.38,.26,.035,DARKSTEEL,.012);
}

function sign(g,i,w,h,y,z,strength){
 const [u0,v0,u1,v1]=signUv(i),m=M([180,235,240],7,1,0,strength);
 g.quad([w/2,y,z],[-w/2,y,z],[-w/2,y,z+h],[w/2,y,z+h],m,[[u0,v1],[u1,v1],[u1,v0],[u0,v0]]);
}

function console3d(g,label,colour){
 g.box(0,0,0,.5,.3,.05,DARKSTEEL);
 g.box(0,-.01,.05,.46,.25,.4,PAINT,.02);
 g.box(0,.125,.1,.36,.012,.28,DARKSTEEL,.004);
 for(let i=0;i<5;i++)g.box(0,.134,.14+i*.035,.26,.006,.01,BLACK,.002);
 g.box(0,.01,.45,.52,.32,.04,DARKSTEEL,.012);
 for(let i=0;i<6;i++)g.cyl(-.17+i*.052,.11,.49,.015,.014,i%3===0?RED:i%3===1?YELLOW:STEEL,10);
 g.tube([.16,.1,.49],[.2,.13,.57],.008,.008,STEEL,8);g.ball(.2,.13,.575,.022,.022,.022,RED,10,8);
 g.box(0,-.07,.49,.44,.1,.31,DARKSTEEL,.018);
 g.box(0,-.016,.54,.34,.01,.2,GLOW(colour,.8),.003);
 for(let i=0;i<5;i++)g.box(-.03-hash(i,label)*.03,-.01,.565+i*.033,.22-hash(i,7)*.1,.003,.01,M([8,24,30],8,.3),0);
 sign(g,label,.3,.05,.14,.39,.3);
 for(const x of [-.24,.24]){g.tube([x,-.08,.05],[x,-.08,.9],.02,.02,COPPER,10);g.torus([x,-.08,.55],[1,0,0],[0,1,0],.024,.006,STEEL,12,5)}
 // Valve wheel on the side.
 const c=[.255,.03,.27];
 g.torus(c,[0,1,0],[0,0,1],.075,.011,RED,22,6);
 for(let i=0;i<4;i++){const a=i*PI/4;g.tube(add(c,[0,Math.cos(a)*.075,Math.sin(a)*.075]),add(c,[0,-Math.cos(a)*.075,-Math.sin(a)*.075]),.006,.006,STEEL,6)}
 g.tube([.22,.03,.27],c,.02,.02,DARKSTEEL,10);
 bolts(g,.134,.12,[-.16,.16]);bolts(g,.134,.36,[-.16,.16]);
}

function pod(g){
 g.box(0,-.08,0,.78,.14,.95,PAINT,.04);
 g.box(0,0,0,.6,.1,.06,DARKSTEEL);
 const c=[0,.0,.56],x=[1,0,0],z=[0,0,1];
 g.torus(c,x,z,.26,.045,DARKSTEEL,32,10);
 g.torus([0,.02,.56],x,z,.19,.022,STEEL,32,8);
 g.ball(0,-.005,.56,.18,.04,.18,GLASS,24,12);
 for(let i=0;i<12;i++){const a=i/12*TAU;g.ball(Math.cos(a)*.26,.045,.56+Math.sin(a)*.26,.016,.012,.016,STEEL,8,5)}
 for(const s of [-1,1]){
  g.tube([s*.33,.02,.06],[s*.33,.02,.9],.03,.03,DARKSTEEL,12);
  for(const h of [.2,.75])g.torus([s*.33,.02,h],[1,0,0],[0,1,0],.035,.01,STEEL,14,6);
  g.box(s*.25,.01,.1,.07,.04,.07,YELLOW);
 }
 sign(g,0,.3,.06,.012,.19,.3);
}
function podLight(g){g.box(0,.02,.13,.26,.02,.035,GLOW([255,255,255],.55),.006)}

function cell(g){
 g.cyl(0,0,.07,.085,.035,DARKSTEEL,20);
 g.cyl(0,0,.105,.055,.17,GLOW([255,196,50],2.2),20,.01);
 for(const z of [.14,.19,.24])g.torus([0,0,z],[1,0,0],[0,1,0],.059,.006,BRASS,20,6);
 for(let i=0;i<4;i++){const a=i*PI/2+PI/4,x=Math.cos(a)*.072,y=Math.sin(a)*.072;g.tube([x,y,.09],[x,y,.29],.011,.011,STEEL,8)}
 g.cyl(0,0,.275,.085,.035,DARKSTEEL,20);
 g.cyl(0,0,.31,.03,.025,BRASS,12);
 g.torus([0,0,.34],[1,0,0],[0,0,1],.035,.006,STEEL,16,6);
}

function recorder(g,colour){
 g.lathe(0,0,0,[[0,0],[.14,0],[.13,.025],[.05,.04],[.035,.22],[.06,.25],[0,.25]],DARKSTEEL,16);
 g.box(0,0,.25,.3,.16,.2,PAINT,.02);
 g.box(0,.082,.33,.22,.006,.09,GLOW(colour,1.3),.002);
 for(let i=0;i<9;i++)g.box(-.085+i*.021,.087,.36,.007,.002,.012+Math.abs(Math.sin(i*1.7))*.04,M([230,255,255],8,.3,0,1.8),0);
 for(const x of [-.07,.07]){g.torus([x,.084,.29],[1,0,0],[0,0,1],.022,.005,STEEL,16,5);g.ball(x,.084,.29,.008,.006,.008,BLACK,8,5)}
 g.tube([.12,0,.45],[.15,0,.58],.005,.003,STEEL,6);g.ball(.15,0,.585,.012,.012,.012,GLOW(colour,2),8,5);
}

function decoy(g){
 g.ball(0,0,.05,.05,.05,.04,DARKSTEEL,16,10);
 g.torus([0,0,.05],[1,0,0],[0,1,0],.053,.007,STEEL,20,6);
 g.ball(0,0,.092,.018,.018,.014,GLOW([120,225,255],3),10,6);
 for(let i=0;i<3;i++){const a=i*TAU/3;g.tube([Math.cos(a)*.035,Math.sin(a)*.035,.035],[Math.cos(a)*.08,Math.sin(a)*.08,.006],.007,.004,STEEL,6)}
}

// Ceiling lamp: ribbed housing around a bright lens.
function lamp(g,colour){
 g.lathe(0,0,0,[[0,.875],[.07,.878,GLOW(colour,1.2)],[.14,.895],[.16,.9],[.19,.885],[.23,.9],[.26,.93],[.22,.94],[.21,.965],[.12,.975],[.07,.99],[.07,1],[0,1]],DARKSTEEL,32);
 g.lathe(0,0,0,[[0,.868],[.06,.872],[.1,.884],[.135,.896]],GLOW(colour,2.6),32);
 for(let i=0;i<8;i++){const a=i/8*TAU;g.tube([Math.cos(a)*.15,Math.sin(a)*.15,.9],[Math.cos(a)*.07,Math.sin(a)*.07,.855],.006,.006,STEEL,5)}
 g.torus([0,0,.855],[1,0,0],[0,1,0],.07,.006,STEEL,20,5);
}

const lampColour=name=>name==="HYDROPONICS"?[255,184,96]:name==="REACTOR"?[255,104,72]:name==="DOCKING BAY"?[190,230,255]:[140,226,236];

/* ---------- STATION ---------- */

// One wall face: skirting, panels, ribs, ducting, light strip and fittings.
function wallFace(g,x,y,dir,type){
 const [nx,ny]=dir,turn=Math.atan2(-nx,ny),r=hash(x*3+nx,y*5+ny),r2=hash(x+ny*7,y+nx*11);
 g.at(x+.5+nx*.5,y+.5+ny*.5,0,turn); // local +y points into the open cell
 const layer=type===2?1:0;
 const tint=M(type===2?[220,226,230]:[228,236,240],layer);
 const u0=r>.5?0:.5;
 g.quad([.5,0,0],[-.5,0,0],[-.5,0,1],[.5,0,1],tint,[[u0,1],[u0+1,1],[u0+1,0],[u0,0]]);
 g.box(0,.018,0,1,.036,.07,DARKSTEEL,.012);
 g.box(0,.014,.93,1,.028,.07,DARKSTEEL,.01);
 g.box(-.5,.02,.07,.055,.04,.86,DARKSTEEL,.012);
 bolts(g,.042,.12,[-.5]);bolts(g,.042,.5,[-.5]);bolts(g,.042,.86,[-.5]);
 // Cable tray with status strip.
 g.box(0,.022,.855,.94,.044,.028,BLACK,.006);
 g.box(0,.046,.862,.5,.008,.012,GLOW(x>19&&y>7&&y<14?[255,90,60]:[140,245,235],1.3),.002);
 g.tube([-.5,.05,.805],[.5,.05,.805],.02,.02,r>.6?COPPER:DARKSTEEL,10);
 for(const s of [-.3,.3])g.torus([s,.05,.805],[0,1,0],[0,0,1],.023,.006,STEEL,12,5);
 if(type===2){
  g.box(0,.03,.2,.7,.06,.5,DARKSTEEL,.02);
  g.box(-.14,.064,.45,.28,.012,.18,GLOW(r>.5?[60,200,190]:[200,150,60],.55),.003);
  for(let i=0;i<5;i++)g.box(.16,.064,.3+i*.045,.24,.012,.016,BLACK,.003);
  const c=[-.16,.09,.31];
  g.torus(c,[1,0,0],[0,0,1],.065,.01,r>.5?RED:BRASS,20,6);
  for(let i=0;i<3;i++){const a=i*PI/3;g.tube(add(c,[Math.cos(a)*.065,0,Math.sin(a)*.065]),add(c,[-Math.cos(a)*.065,0,-Math.sin(a)*.065]),.006,.006,STEEL,6)}
  g.tube([-.16,.05,.31],c,.012,.012,STEEL,8);
  for(const s of [-.42,.42])g.tube([s,.05,.07],[s,.05,.93],.033,.033,s<0?COPPER:PAINT,12);
 }else if(r2<.2){ // twin vertical pipes with flanges
  const p=(r-.5)*.5;
  for(const d of [-.045,.045]){
   g.tube([p+d,.045,.07],[p+d,.045,.93],.026,.026,d<0?COPPER:DARKSTEEL,12);
   for(const h of [.25,.7])g.torus([p+d,.045,h],[1,0,0],[0,1,0],.03,.008,STEEL,14,6);
  }
 }else if(r2<.4){ // vent box
  g.box(0,.022,.3,.42,.044,.3,DARKSTEEL,.012);
  g.box(0,.04,.325,.37,.012,.25,BLACK,.002);
  for(let i=0;i<6;i++)g.box(0,.05,.34+i*.038,.35,.016,.01,STEEL,.003);
 }else if(r2<.52){ // junction cabinet and drooping cable
  g.box(.14,.03,.34,.24,.06,.3,r>.5?PAINT:YELLOW,.012);
  g.box(.08,.064,.55,.03,.01,.03,GLOW([255,80,50],1.6),.002);
  g.box(.18,.064,.4,.1,.008,.02,BLACK,.002);
  let last=[.14,.05,.64];
  for(let i=1;i<=8;i++){const t=i/8,next=[.14-t*.6,.05+Math.sin(t*PI)*.03,.64+t*.2-Math.sin(t*PI)*.16];g.tube(last,next,.009,.009,RUBBER,6);last=next}
 }else if(r2<.6){
  sign(g,r>.66?5:r>.33?4:7,.34,.055,.012,.55,.45);
  g.box(0,.006,.54,.37,.012,.075,DARKSTEEL,.004);
 }
}

// Split into blocks of cells so only what is in view gets drawn.
const CHUNK=4;
function buildStation(){
 const chunks=new Map();
 const block=(x,y)=>{
  const i=Math.floor(x/CHUNK),j=Math.floor(y/CHUNK),key=i+","+j;
  if(!chunks.has(key))chunks.set(key,{mesh:new Mesh(),x:(i+.5)*CHUNK,y:(j+.5)*CHUNK});
  return chunks.get(key).mesh;
 };
 let g;
 const floor=M([205,215,220],2),ceil=M([190,205,212],3);
 for(let y=0;y<MH;y++)for(let x=0;x<MW;x++){
  if(grid[y][x])continue;
  g=block(x,y);g.at(0,0,0);
  g.quad([x,y,0],[x+1,y,0],[x+1,y+1,0],[x,y+1,0],floor,[[x,y],[x+1,y],[x+1,y+1],[x,y+1]]);
  g.quad([x,y,1],[x,y+1,1],[x+1,y+1,1],[x+1,y,1],ceil,[[x,y],[x,y+1],[x+1,y+1],[x+1,y]]);
  if(x%2===0)g.box(x,y+.5,.95,.09,1,.05,DARKSTEEL,.012);
  if(hash(x*9,y*4)>.82)g.tube([x+.25,y,.955],[x+.25,y+1,.955],.022,.022,COPPER,8);
  for(const d of [[1,0],[-1,0],[0,1],[0,-1]]){
   const wx=x-d[0],wy=y-d[1];
   if(wall(wx,wy))wallFace(g,wx,wy,d,grid[wy]?.[wx]||1);
  }
 }
 for(const l of sectors){g=block(l.x,l.y);g.at(l.x,l.y,0);lamp(g,lampColour(l.name))}
 // Burst pipe stubs over the puddles.
 for(const [x,y] of puddles){
  g=block(x,y);g.at(x,y,0);
  g.tube([-.18,0,.97],[0,0,.97],.025,.025,DARKSTEEL,10);
  g.tube([0,0,.985],[0,0,.9],.03,.028,COPPER,10);
  g.torus([0,0,.905],[1,0,0],[0,1,0],.03,.007,STEEL,14,6);
 }
 // Loose cables hanging from the ceiling, swinging with the air.
 for(let i=0;i<26;i++){
  const c=sectors[i%9],x=c.x+hash(i,41)*4-2,y=c.y+hash(i,42)*4-2;
  if(wall(x,y))continue;
  g=block(x,y);g.at(0,0,0);
  const length=.14+hash(i,43)*.24;
  let last=[x,y,1];
  for(let j=1;j<=6;j++){
   const t=j/6,next=[x+Math.sin(t*3)*.02,y,1-length*t];
   g.tube(last,next,.007,.007,RUBBER,6,((j-1)/6)**2*1.6,t*t*1.6);last=next;
  }
  g.ball(last[0],y,last[2],.012,.012,.016,BRASS,8,5);
 }
 // Weeds and kelp: curved, double-sided blades that sway.
 for(const q of plants){
  if(wall(q.x,q.y))continue;
  g=block(q.x,q.y);g.at(q.x,q.y,0);
  const lush=warmth(q.x,q.y)>0;
  for(let k=0;k<9;k++){
   const a=hash(q.seed,k)*TAU,high=q.size*(.6+hash(k,q.seed)*.7),out=q.size*(.15+hash(q.seed+2,k)*.45);
   const m=M(lush&&k%3===0?[170,200,70]:k%2?[46,112,66]:[30,82,56],6,1.5,0,lush&&k%3===0?.12:0);
   const P=(t,s)=>{const w=Math.sin(Math.min(1,t*1.1)*PI)*q.size*.07;return [Math.cos(a)*out*t*t-Math.sin(a)*w*s,Math.sin(a)*out*t*t+Math.cos(a)*w*s,high*(t*1.25-t*t*.25)]};
   for(let j=0;j<5;j++){
    const t=j/5,u=(j+1)/5;
    for(const [p,r,s,tp] of [[t,u,-1,0],[t,u,0,0]]){
     const v=[P(t,s),P(t,s+1),P(u,s+1),P(u,s)],n=unit(cross(sub(v[1],v[0]),sub(v[3],v[0])));
     for(const i of [0,1,2,0,2,3])g.vert(v[i],n,[v[i][0]*6,v[i][2]*6],m,(i<2?t*t:u*u)*high*2.2);
    }
   }
  }
 }
 // Fixed props and lockers.
 for(const q of props){
  g=block(q.x,q.y);g.at(q.x,q.y,0,q.turn);
  ({barrel,crate,skull,candle,note})[q.kind](g);
 }
 const solid=[[0,1],[1,0],[0,-1],[-1,0]];
 for(const l of lockers){
  const d=solid.find(([x,y])=>wall(l.x+x*.75,l.y+y*.75))||[0,-1];
  g=block(l.x,l.y);g.at(l.x,l.y,0,Math.atan2(d[0],-d[1]));
  locker(g);
 }
 return [...chunks.values()].map(c=>({...bake(c.mesh),x:c.x,y:c.y}));
}
function inView(c){
 const dx=c.x-player.x,dy=c.y-player.y,ca=Math.cos(player.a),sa=Math.sin(player.a);
 const f=dx*ca+dy*sa,side=Math.abs(-dx*sa+dy*ca),r=CHUNK*.75;
 return f>-r&&f<18&&side<Math.max(0,f)*.72+r*1.25;
}

/* ---------- THE LISTENER ---------- */
// High-detail version of buildListener, built in the same model units
// (x side, y up, z front, 500 = one monster height).

const HIDE=M([78,100,110],6,1),PALE=M([176,184,170],6,1.3),DEEP=M([40,52,64],6,1),
 FLESH=M([132,24,38],6,.55),TOOTH=M([176,164,132],8,.7),BONE=M([190,186,166],6,1.4),FRILL=M([92,44,62],6,1.1),SPOT=M([150,235,230],8,.5,0,1.1);

function listenerMesh(g,step,open,breath,pulse){
 g.v.length=0;g.at(0,0,0);
 const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
 const ball=(p,r,m)=>g.ball(p[0],p[1],p[2],r,r,r,m,8,6);
 // Tapered limb with a muscle bulge.
 const limb=(a,b,r1,r2,m,bulge=1.18,sides=10)=>{
  const c=mix(a,b,.4),rc=(r1+(r2-r1)*.4)*bulge;
  g.tube(a,c,r1,rc,m,sides);g.tube(c,b,rc,r2,m,sides);ball(b,r2*1.08,m);
 };
 const spine=[[0,190,-190],[0,285+breath,-110],[0,335+breath,-10],[0,320,80],[0,300,140]],girth=[25,70,95,55,48];
 for(let i=0;i<4;i++){g.tube(spine[i],spine[i+1],girth[i],girth[i+1],i%2?HIDE:DEEP,16);ball(spine[i+1],girth[i+1]*.98,HIDE)}
 // Vertebral spines and a cage of ribs.
 for(let i=1;i<4;i++)for(let j=0;j<4;j++){
  const t=j/4,c=mix(spine[i],spine[i+1],t),r=girth[i]+(girth[i+1]-girth[i])*t;
  const top=[0,c[1]+r+(j%2?30:58),c[2]-38];
  g.tube([0,c[1]+r*.75,c[2]],top,8,.6,PALE,6);
  ball([0,c[1]+r*.94,c[2]],9,BONE);
  if(i<3&&j%2===0)for(const s of [-1,1]){
   let last=[s*r*.25,c[1]+r*.97,c[2]];
   for(let k=1;k<=5;k++){const a=k/5*2.3,next=[s*Math.sin(a)*r*1.04,c[1]+Math.cos(a)*r*1.04,c[2]+k*5];g.tube(last,next,6-k*.6,5.4-k*.6,BONE,5);last=next}
  }
 }
 // Bioluminescent nodes along the flanks.
 for(let i=0;i<6;i++)for(const s of [-1,1]){
  const c=mix(spine[1],spine[3],i/6),r=i<3?girth[1]+i*8:girth[2]-(i-3)*12;
  ball([s*r*.93,c[1]+8,c[2]],3.4+pulse*1.6*((i+1)%3),SPOT);
 }
 // Lashing tail.
 let last=spine[0];
 for(let i=1;i<9;i++){
  const next=[Math.sin(step*.5+i*.55)*i*10,190-i*14,-190-i*31];
  g.tube(last,next,27-(i-1)*3,27-i*3,HIDE,9);
  if(i<8)g.tube(next,[next[0],next[1]+34-i*3,next[2]-18],5,.4,PALE,5);
  last=next;
 }
 // Four long legs, diagonal pairs stepping together.
 for(const side of [-1,1])for(const fore of [1,-1]){
  const phase=step+(side*fore>0?0:PI),lift=Math.max(0,Math.cos(phase))*55,reach=Math.sin(phase)*55;
  const hip=[side*55,fore>0?310:250,fore*75];
  const knee=[side*190,(fore>0?270:300)+lift*.6,fore*(fore>0?60:130)+reach*.5];
  const foot=[side*150,8+lift,fore*135+reach];
  ball(hip,36,HIDE);
  limb(hip,knee,30,15,HIDE,1.35);
  limb(knee,foot,16,8,DEEP,1.2);
  g.tube(knee,add(knee,[side*22,42,-18]),9,.5,PALE,6);
  for(let i=-1.5;i<2;i++){
   const mid=[foot[0]+i*17,lift+11,foot[2]+30],tip=[foot[0]+i*30,lift,foot[2]+62];
   g.tube(foot,mid,7,5,HIDE,6);g.tube(mid,tip,5,.3,PALE,6);ball(mid,5.5,HIDE);
  }
 }
 // Blind head: a maw of four hinged petals that peel open.
 const head=[0,300,150],gape=18+open*78;
 g.tube([0,300,120],head,48,60,HIDE,16);
 ball([0,300,118],55,DEEP);
 g.torus([0,300,152],[1,0,0],[0,1,0],52,9,DEEP,20,6);
 g.tube(head,[0,300,172],50,6,FLESH,14);
 for(let i=0;i<10;i++){const a=i/10*TAU;g.tube([Math.cos(a)*34,300+Math.sin(a)*34,166],[Math.cos(a)*18,300+Math.sin(a)*18,196],5,.3,TOOTH,5)}
 for(let k=0;k<4;k++){
  const q=PI/4+k*PI/2,cx=Math.cos(q),cy=Math.sin(q);
  const at=(spread,fwd,turn)=>[Math.cos(q+turn)*spread,300+Math.sin(q+turn)*spread,fwd];
  const l=at(62,150,-.75),r=at(62,150,.75),tip=[cx*gape,300+cy*gape,285-open*40];
  const ridge=[cx*(68+gape*.3),300+cy*(68+gape*.3),220];
  // Curved outer hide over two bezier edges, with a flesh lining inside.
  const bend=(a,b,c,t)=>mix(mix(a,b,t),mix(b,c,t),t);
  const lm=mix(mix(l,tip,.5),ridge,.25),rm=mix(mix(r,tip,.5),ridge,.25),top=mix(ridge,mix(l,r,.5),-.12);
  const inner=mix(mix(l,r,.5),tip,.5);
  for(let i=0;i<6;i++){
   const t=i/6,u=(i+1)/6;
   const A=[bend(l,lm,tip,t),bend(mix(l,r,.5),top,tip,t),bend(r,rm,tip,t)];
   const B=[bend(l,lm,tip,u),bend(mix(l,r,.5),top,tip,u),bend(r,rm,tip,u)];
   g.quad(A[0],B[0],B[1],A[1],HIDE);g.quad(A[1],B[1],B[2],A[2],HIDE);
   const C=bend(mix(l,r,.5),inner,tip,t),D=bend(mix(l,r,.5),inner,tip,u);
   g.quad(A[0],C,D,B[0],FLESH);g.quad(C,A[2],B[2],D,FLESH);
   g.tube(A[1],B[1],7*(1-t)+1,7*(1-u)+1,BONE,6);
   for(const c of [A[0],A[2]]){
    g.tube(c,[c[0]-cx*(i%2?17:28),c[1]-cy*(i%2?17:28),c[2]+10],4.5,.2,TOOTH,5);
    g.tube(c,c===A[0]?B[0]:B[2],5*(1-t)+1,5*(1-u)+1,DEEP,5);
   }
  }
 }
 // Sound-sensing frills that twitch toward noises.
 for(const side of [-1,1]){
  const root=[side*45,330,110],tips=[];
  for(let i=0;i<7;i++){
   const q=1.55-i*.38,flick=Math.sin(time*9+i*2+side)*7;
   tips.push([side*(55+Math.cos(q)*(i%2?98:122)),330+Math.sin(q)*(i%2?98:122)+flick,55]);
  }
  for(let i=0;i<6;i++){const mid=mix(mix(tips[i],tips[i+1],.5),root,.14);g.tri(root,tips[i],mid,FRILL);g.tri(root,mid,tips[i+1],FRILL)}
  for(const t of tips){const m=add(mix(root,t,.5),[0,0,9]);g.tube(root,m,7,4,PALE,5);g.tube(m,t,4,.6,PALE,5);ball(t,1.6+pulse*1.2,SPOT)}
 }
 // Strands of drool.
 for(let i=0;i<4;i++){
  const t=(time*.6+i*.27)%1,x=(hash(i,91)-.5)*60,z=215+hash(i,92)*40;
  g.tube([x,278-open*30,z],[x,278-open*30-t*70,z],2,.4,GLASS,4);
 }
}

/* ---------- VIEWMODEL: gloved hand with torch, wrist scanner ---------- */

const SUIT=M([52,86,98],6,1.5),GLOVE=M([66,78,84],6,1.7);

function handTorch(g,on,battery){
 g.v.length=0;g.at(0,0,0);
 // +y points forward, away from the player.
 g.tube([.06,-.2,-.14],[.012,-.05,-.035],.055,.036,SUIT,16);
 for(let i=0;i<3;i++){const t=.55+i*.15;g.torus([.06-.048*t,-.2+.15*t,-.14+.105*t],[1,0,0],unit([0,-.55,.75]),.048-.012*t,.007,i===1?DARKSTEEL:RUBBER,18,6)}
 g.ball(.008,-.028,-.018,.038,.042,.03,GLOVE,14,10);
 g.tube([0,-.07,0],[0,.075,0],.022,.022,DARKSTEEL,20);
 for(let i=0;i<7;i++)g.torus([0,-.045+i*.012,0],[1,0,0],[0,0,1],.0225,.0032,RUBBER,20,6);
 g.tube([0,.075,0],[0,.115,0],.023,.036,STEEL,20);
 g.tube([0,.115,0],[0,.14,0],.036,.036,DARKSTEEL,20);
 g.torus([0,.14,0],[1,0,0],[0,0,1],.031,.005,STEEL,24,8);
 g.ball(0,.14,0,.028,.006,.028,on?GLOW([210,250,255],3):GLASS,16,8);
 for(let i=0;i<4;i++){
  const y=-.052+i*.022;
  const p=[[.026,y,-.016],[.022,y,.014],[0,y,.028],[-.022,y,.018],[-.026,y,-.008]];
  for(let j=0;j<4;j++){g.tube(p[j],p[j+1],.0105,.0095,GLOVE,8);g.ball(...p[j+1],.0098,.0098,.0098,j===1?DARKSTEEL:GLOVE,8,6)}
 }
 g.tube([.022,-.045,-.012],[-.002,.012,-.03],.014,.01,GLOVE,8);
 const bars=Math.ceil(clamp(battery,0,100)/20);
 g.box(.004,.03,.022,.014,.06,.006,BLACK,.001);
 for(let i=0;i<5;i++)g.box(.004,.008+i*.011,.028,.009,.008,.002,i<bars?GLOW(bars>1?[110,255,200]:[255,80,60],1.6):RUBBER,0);
}

function wristScanner(g,ready){
 g.v.length=0;g.at(0,0,0);
 g.tube([-.07,-.19,-.13],[0,-.01,-.035],.052,.033,SUIT,16);
 g.ball(.002,.02,-.033,.038,.042,.022,GLOVE,14,10);
 for(let i=0;i<4;i++)g.tube([-.026+i*.017,.045,-.036],[-.026+i*.017,.085,-.048],.0095,.008,GLOVE,8);
 g.box(0,-.01,-.022,.125,.095,.028,DARKSTEEL,.008);
 g.box(0,-.01,.006,.104,.074,.002,M([10,46,58],8,.15,0,.25),0);
 const c=[0,-.01,.0095],tone=ready?[110,245,250]:[70,110,116];
 for(const r of [.011,.021,.031])g.torus(c,[1,0,0],[0,1,0],r,.0008,GLOW(tone,.9),28,4);
 g.tube(c,[Math.cos(time*2)*.031,-.01+Math.sin(time*2)*.031,.0095],.0012,.0006,GLOW(tone,2.4),4);
 for(let i=0;i<3;i++)g.cyl(-.04+i*.02,-.052,.006,.006,.006,i?STEEL:RED,10);
}

/* ---------- IMPACT EFFECTS ---------- */

const particles=[],rings=[],flashes=[];
const rnd=(a,b)=>a+Math.random()*(b-a);
const LIMIT=mobile?500:1400;

function spray(x,y,z,n,o){
 for(let i=0;i<n;i++){
  if(particles.length>=LIMIT)particles.shift();
  const a=rnd(0,TAU),s=rnd(o.speed*.25,o.speed);
  particles.push({x,y,z,vx:Math.cos(a)*s,vy:Math.sin(a)*s,vz:rnd(o.up[0],o.up[1]),
   life:rnd(o.life[0],o.life[1]),age:0,size:rnd(o.size*.5,o.size),colour:o.colour,
   gravity:o.gravity,streak:o.streak||0,add:o.add!==false,drag:o.drag||.6});
 }
}
const FX={
 sparks:(x,y,z,n=50)=>spray(x,y,z,n,{speed:1.6,up:[.2,1.6],life:[.3,.9],size:.009,colour:[1,.68,.28,1],gravity:3.2,streak:.045}),
 dust:(x,y,z,n=14)=>spray(x,y,z,n,{speed:.45,up:[.02,.22],life:[.6,1.4],size:.05,colour:[.45,.52,.55,.28],gravity:.15,add:false,drag:2.5}),
 debris:(x,y,z,n=10)=>spray(x,y,z,n,{speed:.9,up:[.4,1.4],life:[.6,1.3],size:.014,colour:[.2,.24,.26,1],gravity:3.6,add:false}),
 splash:(x,y,n=34)=>spray(x,y,.02,n,{speed:.55,up:[.35,1.2],life:[.25,.6],size:.008,colour:[.62,.86,.95,.85],gravity:3.8,streak:.03}),
 blood:(x,y,z,n=60)=>spray(x,y,z,n,{speed:1.05,up:[-.16,1.35],life:[.35,.95],size:.021,colour:[.48,.012,.025,.98],gravity:3.5,streak:.035,add:false,drag:.45}),
 bones:(x,y,z,n=12)=>spray(x,y,z,n,{speed:.82,up:[.28,1.25],life:[.48,1.05],size:.009,colour:[.88,.79,.61,.98],gravity:3.2,streak:.072,add:false,drag:.35}),
 motes:(x,y,z,colour,n=60)=>spray(x,y,z,n,{speed:.7,up:[0,.9],life:[.5,1.2],size:.012,colour,gravity:-.25,drag:2})
};
function ring(x,y,colour,speed,life,strength=1){
 if(rings.length>=MAX_RINGS)rings.shift();
 rings.push({x,y,colour,speed,life,strength,age:0});
}
function flashAt(x,y,z,colour,life,radius=3){
 if($("noflash").checked)colour=colour.map(v=>v*.2);
 flashes.push({x,y,z,colour,life,radius,age:0});
}
const jolt=amount=>{shake=Math.max(shake,amount)};

// Effects are triggered by watching the game state change.
let watch=null,monsterStep=0,sparkAt=0;
function resetWatch(){
 particles.length=rings.length=flashes.length=0;
 watch={objects,done:new Set(objects.filter(o=>o.done)),decoys:new Set(),power,trapped,chomp:-1,footstep,sonarAge,state:monster.state,gait};
 monsterStep=gait;
}
function watchGame(){
 if(!watch||watch.objects!==objects){resetWatch();return}
 for(const o of objects)if(o.done&&!watch.done.has(o)){
  watch.done.add(o);
  const gold=o.type==="cell",c=gold?[1,.78,.2,1]:[.3,.85,1,1];
  FX.motes(o.x,o.y,.22,c,80);FX.sparks(o.x,o.y,.2,18);
  ring(o.x,o.y,gold?[1,.6,.1]:[.1,.7,1],1.8,.8);flashAt(o.x,o.y,.35,mul(c,5),.45);
 }
 for(const d of decoys)if(!watch.decoys.has(d)){
  watch.decoys.add(d);d.pulse=0;
  FX.sparks(d.x,d.y,.08,44);FX.dust(d.x,d.y,.05,18);FX.debris(d.x,d.y,.05);
  flashAt(d.x,d.y,.3,[2,5,7],.3);
  if(dist(d,player)<5)jolt(.25);
 }
 for(const d of decoys)if(d.next>d.pulse){ring(d.x,d.y,[.1,.75,1],1.6,1.1,.9);FX.motes(d.x,d.y,.1,[.4,.85,1,.9],10);d.pulse=d.next}else d.pulse=d.next;
 if(power&&!watch.power){
  const o=objects.find(v=>v.type==="relay");
  FX.sparks(o.x,o.y,.55,220);FX.debris(o.x,o.y,.5,30);FX.dust(o.x,o.y,.2,40);
  ring(o.x,o.y,[.2,1,.8],4,2,2);ring(o.x,o.y,[1,.7,.3],2.4,2);flashAt(o.x,o.y,.7,[9,12,10],1,6);jolt(1);
 }
 if(trapped&&!watch.trapped){
  const o=objects.find(v=>v.type==="trap");
  FX.motes(o.x,o.y,.4,[.75,.55,1,1],180);ring(o.x,o.y,[.7,.4,1],3,2,2);flashAt(o.x,o.y,.6,[7,4,11],1,5);jolt(1);
 }
 watch.power=power;watch.trapped=trapped;
 if(footstep>watch.footstep+.01&&player.moving){
  if(puddleAt(player.x,player.y)){
   FX.splash(player.x+Math.cos(player.a)*.45,player.y+Math.sin(player.a)*.45);
   ring(player.x,player.y,[.12,.35,.45],1.1,.8,.8);
  }else if(!player.crouching)FX.dust(player.x+Math.cos(player.a)*.4,player.y+Math.sin(player.a)*.4,.02,keys.ShiftLeft||keys.ShiftRight?8:3);
 }
 watch.footstep=footstep;
 if(sonarAge<watch.sonarAge){
  ring(player.x,player.y,[.1,.85,1],9,.9,.6);flashAt(player.x,player.y,.5,[.3,1.4,1.9],.3,3);
  FX.dust(player.x+Math.cos(player.a)*.7,player.y+Math.sin(player.a)*.7,.03,10);
 }
 watch.sonarAge=sonarAge;
 if(monster.active&&!trapped){
  if(monster.state==="chase"&&watch.state!=="chase"){
   ring(monster.x,monster.y,[1,.12,.06],3.4,1.2,1.6);flashAt(monster.x,monster.y,.6,[7,.4,.2],.6);
   FX.dust(monster.x,monster.y,.05,30);jolt(.45);
  }
  // Heavy footfalls.
  if(gait-monsterStep>.34||gait<monsterStep){
   monsterStep=gait;
   const wet=puddleAt(monster.x,monster.y),run=monster.state==="chase";
   FX.dust(monster.x,monster.y,.03,run?14:6);
   if(wet)FX.splash(monster.x,monster.y,50);
   if(run){FX.debris(monster.x,monster.y,.03,6);ring(monster.x,monster.y,[.5,.1,.08],1.8,.5,.7)}
   const gap=dist(player,monster);
   if(gap<3.5)jolt((run?.5:.28)*(1-gap/3.5));
  }
 }
 watch.state=monster.state;
 if(bite&&bite.chomp>watch.chomp){
  const x=player.x+Math.cos(player.a)*.42,y=player.y+Math.sin(player.a)*.42,z=player.crouching?.24:.42;
  // Each completed jaw snap throws a blood fan and a few pale bone splinters.
  FX.blood(x,y,z,54);FX.bones(x,y,z,10);FX.debris(x,y,z,5);
  ring(x,y,[.5,.025,.035],1.9,.65,.9);
  flashAt(x,y,z,[5,.12,.08],.16,1.4);
  jolt(.2);
 }
 watch.chomp=bite?bite.chomp:-1;
}

let lastTime=0;
function simulate(){
 const dt=clamp(time-lastTime,0,.05);lastTime=time;
 // Reactor faults keep spitting sparks that bounce on the deck.
 if(time>sparkAt||sparkAt>time+10){
  sparkAt=time+rnd(.4,2.2);
  const list=emitters.filter(e=>e[2]==="spark"&&Math.hypot(e[0]-player.x,e[1]-player.y)<8);
  if(list.length&&dt){const [x,y]=choose(list);FX.sparks(x,y,.7,28);flashAt(x,y,.7,[4,2.2,.8],.16,2.4)}
 }
 for(let i=particles.length-1;i>=0;i--){
  const p=particles[i];
  p.age+=dt;
  if(p.age>p.life){particles.splice(i,1);continue}
  const slow=Math.exp(-p.drag*dt);
  p.vx*=slow;p.vy*=slow;p.vz=p.vz*slow-p.gravity*dt;
  let x=p.x+p.vx*dt,y=p.y+p.vy*dt;
  if(wall(x,p.y)){p.vx*=-.4;x=p.x}
  if(wall(x,y)){p.vy*=-.4;y=p.y}
  p.x=x;p.y=y;p.z+=p.vz*dt;
  if(p.z<.006){p.z=.006;p.vz=Math.abs(p.vz)*(p.add?.45:.12);p.vx*=.7;p.vy*=.7}
  if(p.z>.99){p.z=.99;p.vz=0}
 }
 for(const list of [rings,flashes])for(let i=list.length-1;i>=0;i--){
  list[i].age+=dt;
  if(list[i].age>list[i].life)list.splice(i,1);
 }
}

/* ---------- PARTICLE BATCHES ---------- */

const PF=9;
const pData=[new Float32Array(3400*6*PF),new Float32Array(1400*6*PF)],pCount=[0,0];
const pBuf=[0,1].map(i=>{
 const vao=gl.createVertexArray(),buf=gl.createBuffer();
 gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buf);
 gl.bufferData(gl.ARRAY_BUFFER,pData[i].byteLength,gl.DYNAMIC_DRAW);
 [[0,3,0],[1,4,3],[2,2,7]].forEach(([l,n,o])=>{gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,n,gl.FLOAT,false,PF*4,o*4)});
 gl.bindVertexArray(null);
 return {vao,buf};
});

// A camera-facing quad, stretched along (tx,ty,tz) for streaks.
function sprite(batch,x,y,z,size,colour,alpha,tx=0,ty=0,tz=0){
 const d=pData[batch];
 const near=(x-player.x)*Math.cos(player.a)+(y-player.y)*Math.sin(player.a);
 if(near<.12)return;
 alpha*=Math.min(1,(near-.12)*2.5);
 if((pCount[batch]+6)*PF>d.length)return;
 const rx=-Math.sin(player.a),ry=Math.cos(player.a);
 let ax=rx*size,ay=ry*size,az=0,bx=0,by=0,bz=size;
 if(tx||ty||tz){
  const fx=Math.cos(player.a),fy=Math.sin(player.a);
  const side=unit(cross([tx,ty,tz],[fx,fy,0]));
  ax=side[0]*size;ay=side[1]*size;az=side[2]*size;bx=tx;by=ty;bz=tz;
 }
 const corners=[[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]];
 for(const [i,j] of corners){
  let k=pCount[batch]*PF;
  d[k++]=x+ax*i+bx*j;d[k++]=y+ay*i+by*j;d[k++]=z+az*i+bz*j;
  d[k++]=colour[0];d[k++]=colour[1];d[k++]=colour[2];d[k++]=alpha;
  d[k++]=i;d[k]=j;
  pCount[batch]++;
 }
}

function buildParticles(){
 pCount[0]=pCount[1]=0;
 const ADD=0,ALPHA=1;
 for(const p of particles){
  const fade=1-p.age/p.life,batch=p.add?ADD:ALPHA;
  if(p.streak){
   const k=p.streak*.5;
   sprite(batch,p.x,p.y,p.z,p.size,p.colour,p.colour[3]*fade,p.vx*k,p.vy*k,p.vz*k||.002);
  }else sprite(batch,p.x,p.y,p.z,p.size*(p.add?1:1+p.age*1.4),p.colour,p.colour[3]*Math.min(1,fade*1.6));
 }
 // Suspended silt drifting in the water.
 for(const m of motes){
  const x=player.x+wrap(m.x+time*.05+wind(m.y,m.x)*.25-player.x),y=player.y+wrap(m.y+Math.sin(time*.3+m.s*9)*.2-player.y);
  if(wall(x,y))continue;
  const z=(m.z+time*.012*(m.s-.3)+10)%1;
  sprite(ADD,x,y,z,.003+m.s*.004,warmth(x,y)>0?[1,.78,.47]:[.66,.86,.88],.34);
 }
 for(const [ex,ey,kind] of emitters){
  if(kind!=="bubble"||Math.hypot(ex-player.x,ey-player.y)>9)continue;
  for(let i=0;i<28;i++){
   const t=(time*.25+hash(i,21))%1,a=hash(i,22)*TAU;
   sprite(ADD,ex+Math.cos(a+time)*.08,ey+Math.sin(a+time)*.08,t,.006+hash(i,23)*.009,[.6,.86,1],.5*(1-t*.5));
  }
 }
 // Water falling from the burst pipes.
 puddles.forEach(([x,y],n)=>{
  if(Math.hypot(x-player.x,y-player.y)>9)return;
  const drops=n%3===0?26:4;
  for(let i=0;i<drops;i++){
   const t=(time*(drops>4?1.5:.7)+hash(i,n+31))%1,z=.9*(1-t*t),drift=wind(x,y)*.07*t*t;
   sprite(ADD,x+drift+(hash(i,n)-.5)*.02,y+(hash(n,i)-.5)*.02,z,.004,[.6,.82,.95],.75,0,0,.014+t*.035);
  }
 });
 // Candle and collectible glows.
 for(const q of props)if(q.kind==="candle"&&dist(q,player)<8)
  sprite(ADD,q.x,q.y,.14,.09+Math.sin(time*13+q.x)*.008,[1,.6,.22],.3);
 for(const o of objects){
  if(o.done||(o.type!=="cell"&&o.type!=="log"))continue;
  const gold=o.type==="cell",c=gold?[1,.76,.2]:[.3,.82,1];
  sprite(ADD,o.x,o.y,gold?.2:.34,.2,c,.16+Math.sin(time*3+o.x)*.04);
  const pulse=Math.pow(Math.max(0,Math.sin(time*2.5+o.x)),8);
  if(pulse>.05){
   sprite(ADD,o.x,o.y,.36,.004,[1,.96,.8],pulse,.09*pulse,0,0.0001);
   sprite(ADD,o.x,o.y,.36,.004,[1,.96,.8],pulse,0,0,.09*pulse);
  }
  for(let i=0;i<6;i++){const t=(time*.35+hash(i,o.x))%1,a=time+i*1.05;sprite(ADD,o.x+Math.cos(a)*.13,o.y+Math.sin(a)*.13,.06+t*.4,.007,c,(1-t)*.8)}
 }
}

function drawParticleBatches(P,V,mirror){
 gl.useProgram(particle.p);
 gl.uniformMatrix4fv(particle.u.uProj,false,P);
 gl.uniformMatrix4fv(particle.u.uView,false,V);
 gl.uniform1f(particle.u.uMirror,mirror?1:0);
 gl.enable(gl.BLEND);gl.depthMask(false);
 for(const batch of [1,0]){
  if(!pCount[batch])continue;
  gl.blendFunc(gl.ONE,batch===0?gl.ONE:gl.ONE_MINUS_SRC_ALPHA);
  gl.bindVertexArray(pBuf[batch].vao);
  gl.drawArrays(gl.TRIANGLES,0,pCount[batch]);
 }
 gl.disable(gl.BLEND);gl.depthMask(true);
}

/* ---------- GPU RESOURCES ---------- */

buildTextures();
bakeMaps();

let station=null;
const single=(build,...args)=>{const g=new Mesh();build(g,...args);return bake(g)};
const meshes={
 cell:single(cell),log:single(recorder,[60,200,235]),body:single(recorder,[225,100,90]),
 relay:single(console3d,3,[80,215,230]),flood:single(console3d,1,[255,100,75]),trap:single(console3d,2,[185,145,250]),
 pod:single(pod),podLight:single(podLight),decoy:single(decoy)
};
const beast=new Mesh(),torchMesh=new Mesh(),scanMesh=new Mesh();
const live=[beast,torchMesh,scanMesh].map(()=>makeVAO(new Float32Array(FLOATS),gl.DYNAMIC_DRAW));
function upload(slot,mesh){
 const data=new Float32Array(mesh.v);
 gl.bindBuffer(gl.ARRAY_BUFFER,live[slot].buf);
 gl.bufferData(gl.ARRAY_BUFFER,data,gl.DYNAMIC_DRAW);
 live[slot].count=data.length/FLOATS;
 return live[slot];
}

/* ---------- RENDER TARGETS ---------- */

let rw=0,rh=0,ms,resolve,reflect,haze;
function texture(w,h,format,levels=1,filter=gl.LINEAR){
 const t=gl.createTexture();
 gl.activeTexture(gl.TEXTURE7);
 gl.bindTexture(gl.TEXTURE_2D,t);
 gl.texStorage2D(gl.TEXTURE_2D,levels,format,w,h);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,levels>1?gl.LINEAR_MIPMAP_LINEAR:filter);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,filter);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 return t;
}
function target(w,h,{samples=0,color=true,depthTex=false,depth=false,levels=1}={}){
 const fb=gl.createFramebuffer(),t={fb,w,h,res:[]};
 gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
 const renderbuffer=(format,point)=>{
  const r=gl.createRenderbuffer();t.res.push(r);
  gl.bindRenderbuffer(gl.RENDERBUFFER,r);
  gl.renderbufferStorageMultisample(gl.RENDERBUFFER,samples,format,w,h);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,point,gl.RENDERBUFFER,r);
 };
 if(samples){renderbuffer(gl.RGBA8,gl.COLOR_ATTACHMENT0);renderbuffer(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT)}
 else{
  if(color){t.color=texture(w,h,gl.RGBA8,levels);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t.color,0)}
  if(depthTex){t.depth=texture(w,h,gl.DEPTH_COMPONENT24,1,gl.NEAREST);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,t.depth,0)}
  if(depth)renderbuffer(gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT);
 }
 return t;
}
function release3d(t){
 if(!t)return;
 gl.deleteFramebuffer(t.fb);
 if(t.color)gl.deleteTexture(t.color);
 if(t.depth)gl.deleteTexture(t.depth);
 for(const r of t.res)gl.deleteRenderbuffer(r);
}
function resizeTargets(w,h){
 if(w===rw&&h===rh)return;
 rw=w;rh=h;out.width=w;out.height=h;
 [ms,resolve,reflect,haze].forEach(release3d);
 ms=target(w,h,{samples:Math.min(mobile?2:4,gl.getParameter(gl.MAX_SAMPLES))});
 resolve=target(w,h,{depthTex:true});
 const hw=Math.max(1,w>>1),hh=Math.max(1,h>>1);
 reflect=target(hw,hh,{depth:true,levels:5});
 haze=target(hw,hh);
}

/* ---------- FRAME ---------- */

const IDENTITY=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
const modelMatrix=(x,y,z,turn=0,s=1)=>{
 const c=Math.cos(turn)*s,n=Math.sin(turn)*s;
 return new Float32Array([c,n,0,0,-n,c,0,0,0,0,s,0,x,y,z,1]);
};
// The projection reproduces the raycaster's, including its sheared "look up".
function matrices(camZ,hz){
 const fx=Math.cos(player.a),fy=Math.sin(player.a),rx=-fy,ry=fx,n=CAM_NEAR,f=CAM_FAR;
 const V=new Float32Array([rx,0,fx,0, ry,0,fy,0, 0,1,0,0,
  -(rx*player.x+ry*player.y),-camZ,-(fx*player.x+fy*player.y),1]);
 const P=new Float32Array([1/.7,0,0,0, 0,W/.7/H,0,0, 0,1-2*hz/H,(f+n)/(f-n),1, 0,0,-2*f*n/(f-n),0]);
 return {V,P};
}

const lightPos=new Float32Array(MAX_LIGHTS*4),lightCol=new Float32Array(MAX_LIGHTS*4);
let lightCount=0;
function gatherLights(){
 const list=[],calm=$("noflash").checked;
 sectors.forEach((l,i)=>{
  let c=lampColour(l.name).map(v=>(v/255)**2.2);
  let k=power?5.6:3.4;
  if(!power&&l.name==="REACTOR")k=3+Math.sin(time*2.4);
  if(!calm&&!power&&(i===2||i===6)&&hash(Math.floor(time*9),i)>.9)k*=.3;
  list.push({x:l.x,y:l.y,z:.84,r:6.5,c:mul(c,k),vis:i,d:dist(l,player)-3});
 });
 for(const f of flashes){
  const t=1-f.age/f.life;
  list.push({x:f.x,y:f.y,z:f.z,r:f.radius,c:mul(f.colour,t*t*.6),vis:-1,d:-5});
 }
 for(const o of objects){
  if(o.done)continue;
  const c=o.type==="cell"?[.9,.55,.08]:o.type==="log"?[.08,.45,.75]:o.type==="trap"?[.3,.18,.6]:o.type==="flood"?[.5,.08,.05]:o.type==="relay"?[.05,.35,.4]:null;
  if(c)list.push({x:o.x,y:o.y+(o.type==="cell"?0:.25),z:.42,r:1.8,c,vis:-1,d:dist(o,player)});
 }
 for(const q of props)if(q.kind==="candle"){
  const k=.55+Math.sin(time*13+q.x)*.07+Math.sin(time*31)*.04;
  list.push({x:q.x,y:q.y,z:.18,r:2.2,c:[k,k*.45,k*.12],vis:-1,d:dist(q,player)});
 }
 list.sort((a,b)=>a.d-b.d);
 lightCount=Math.min(MAX_LIGHTS,list.length);
 for(let i=0;i<lightCount;i++){
  const l=list[i];
  lightPos.set([l.x,l.y,l.z,l.r],i*4);
  lightCol.set([...l.c,l.vis],i*4);
 }
}

// Animation state shared with the raycaster's monster.
let pose={heading:0,open:0};
let stepPhase=0,idlePhase=0,stride=0,maw=0,posedAt=0;
function poseListener(){
 const distance=dist(player,monster);
 const dt=clamp(time-posedAt,0,.05);posedAt=time;
 const ease=rate=>1-Math.exp(-dt*rate);
 let walked=0;
 if(gaitFrom){
  const mx=monster.x-gaitFrom.x,my=monster.y-gaitFrom.y,moved=Math.hypot(mx,my);
  if(moved>0&&moved<.3){walked=moved;heading+=normalize(Math.atan2(my,mx)-heading)*ease(10)}
 }else heading=Math.atan2(player.y-monster.y,player.x-monster.x);
 gaitFrom={x:monster.x,y:monster.y};
 if(distance<2.5)heading+=normalize(Math.atan2(player.y-monster.y,player.x-monster.x)-heading)*ease(12);
 const hunting=monster.state==="chase";
 const open=bite||distance<1.25?.55+Math.sin(time*12)*.45:hunting?.4:.08+Math.max(0,Math.sin(time*2))*.1;
 stepPhase+=walked*12;
 idlePhase+=dt*(hunting?14:6);
 if(dt)stride+=((walked>.001?1:0)-stride)*ease(8);
 maw+=(Math.max(0,open)-maw)*ease(14);
 const action=listenerAction();
 alienMesh(beast,idlePhase,stepPhase,maw,stride,action.attack,action.chew);
 upload(0,beast);
 const k=.9/500,fx=Math.cos(heading),fy=Math.sin(heading);
 // Model axes: x side, y up, z front.
 pose.matrix=new Float32Array([-fy*k,fx*k,0,0, 0,0,k,0, fx*k,fy*k,0,0, monster.x,monster.y,0,1]);
}

function draw(mesh,matrix,rim=[0,0,0],tint=[1,1,1],glow=1){
 const u=surface.u;
 gl.uniformMatrix4fv(u.uModel,false,matrix);
 gl.uniform3fv(u.uRim,rim);
 gl.uniform3fv(u.uTint,tint);
 gl.uniform1f(u.uGlow,glow);
 gl.bindVertexArray(mesh.vao);
 gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}

function scene(sonarOn){
 for(const c of station)if(inView(c))draw(c,IDENTITY,[.012,.026,.032]);
 for(const o of objects){
  if(o.done)continue;
  const near=nearby===o?.55+.25*Math.sin(time*5):0;
  const lift=(c,k)=>c.map(v=>v*k+near*.35);
  if(o.type==="cell")draw(meshes.cell,modelMatrix(o.x,o.y,.02+Math.sin(time*2.6+o.x)*.016,time*.9),lift([1,.62,.12],.7));
  else if(o.type==="log"||o.type==="body"){
   draw(meshes[o.type],modelMatrix(o.x,o.y,0,Math.atan2(player.y-o.y,player.x-o.x)-PI/2),lift(o.type==="log"?[.1,.55,.9]:[.8,.18,.14],.6));
  }else if(o.type==="pod"){
   const m=modelMatrix(o.x-.45,o.y,0,-PI/2);
   draw(meshes.pod,m,lift([.14,.4,.45],.6));
   draw(meshes.podLight,m,[0,0,0],power?[.35,1,.6]:[1,.36,.28]);
  }else if(meshes[o.type]){
   draw(meshes[o.type],modelMatrix(o.x,o.y,0,o.type==="relay"?PI/2:0),lift([.12,.45,.5],.55),[1,1,1],o.type==="relay"&&power?1.8:1);
  }
 }
 for(const d of decoys)draw(meshes.decoy,modelMatrix(d.x,d.y,0,time*2),[.2,.7,1]);
 if(monster.active&&!trapped){
  const seen=sonarOn&&Math.hypot(monster.x-sonarOrigin.x,monster.y-sonarOrigin.y)<sonarAge*10;
  const rim=seen?[.1,1.3,1.6]:monster.state==="chase"?[.9,.09,.05]:[.09,.3,.42];
  draw(live[0],pose.matrix,rim);
 }
}

function setSurfaceUniforms(P,V,camZ,mirror,torch,sonarOn){
 const u=surface.u;
 gl.useProgram(surface.p);
 gl.uniformMatrix4fv(u.uProj,false,P);
 gl.uniformMatrix4fv(u.uView,false,V);
 gl.uniform1i(u.uAlbedo,0);gl.uniform1i(u.uNormalMap,1);gl.uniform1i(u.uOrm,2);
 gl.uniform1i(u.uReflect,3);gl.uniform1i(u.uVis,4);gl.uniform1i(u.uAo,5);
 gl.uniform1f(u.uMirror,mirror?1:0);
 gl.uniform1f(u.uTime,time);
 gl.uniform1f(u.uViewModel,0);gl.uniform1f(u.uUnlit,0);
 gl.uniform3f(u.uCam,player.x,player.y,camZ);
 gl.uniform3f(u.uCamDir,Math.cos(player.a),Math.sin(player.a),player.pitch*1.3);
 const red=getArea()==="REACTOR";
 gl.uniform3fv(u.uAmbient,power?[.07,.115,.13]:red?[.08,.042,.045]:[.036,.064,.08]);
 gl.uniform3f(u.uFog,.004,power?.022:.014,power?.03:.021);
 gl.uniform4f(u.uTorch,.82,.96,1,torch*3.0);
 gl.uniform2f(u.uRes,mirror?reflect.w:rw,mirror?reflect.h:rh);
 gl.uniform4f(u.uSonar,sonarOrigin.x,sonarOrigin.y,sonarAge,sonarOn?1:0);
 gl.uniform4fv(u.uLightPos,lightPos);gl.uniform4fv(u.uLightCol,lightCol);
 gl.uniform1i(u.uLights,lightCount);
 const r=new Float32Array(MAX_RINGS*4),rc=new Float32Array(MAX_RINGS*3);
 rings.forEach((q,i)=>{r.set([q.x,q.y,q.age*q.speed,q.strength*(1-q.age/q.life)],i*4);rc.set(q.colour,i*3)});
 gl.uniform4fv(u.uRings,r);gl.uniform3fv(u.uRingCol,rc);
 const blobs=new Float32Array(MAX_BLOBS*4);
 const list=[];
 if(monster.active&&!trapped)list.push([monster.x,monster.y,.42,.7]);
 for(const q of props)if(dist(q,player)<7)list.push([q.x,q.y,SIZE[q.kind]?SIZE[q.kind]*.65:.1,.6]);
 for(const o of objects)if(!o.done)list.push([o.x,o.y,.25,.55]);
 for(const l of lockers)if(dist(l,player)<7)list.push([l.x,l.y,.25,.6]);
 list.sort((a,b)=>Math.hypot(a[0]-player.x,a[1]-player.y)-Math.hypot(b[0]-player.x,b[1]-player.y));
 list.slice(0,MAX_BLOBS).forEach((b,i)=>blobs.set(b,i*4));
 gl.uniform4fv(u.uBlobs,blobs);
 gl.uniform3fv(u.uPuddles,puddles.flat());
}

function render(hz,camZ,bob){
 if(lost)return false;
 resizeTargets(W,H);
 // Walls, props and lockers never move, so the station is built once.
 if(!station)station=buildStation();
 // Last resort on weak hardware: drop the reflection pass.
 if(mode==="playing"&&ENGINE.fps<28&&W<=ENGINE.minWidth)slow=true;
 if(monster.active&&!trapped)poseListener();
 watchGame();
 simulate();
 buildParticles();
 gatherLights();
 for(const i of [0,1]){
  gl.bindBuffer(gl.ARRAY_BUFFER,pBuf[i].buf);
  gl.bufferSubData(gl.ARRAY_BUFFER,0,pData[i],0,pCount[i]*PF||1);
 }
 const flicker=!$("noflash").checked&&danger>.3&&hash(Math.floor(time*11),7)>.8;
 const torch=player.torch&&player.battery>0&&!hidden?(flicker?.25:1):0;
 const sonarOn=sonarAge<3.4;
 const {V,P}=matrices(camZ,hz);

 gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);
 gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);

 // 1. Planar reflection: the scene mirrored through the deck.
 gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,reflect.fb);
 gl.viewport(0,0,reflect.w,reflect.h);
 gl.clearColor(.008,.022,.03,1);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 if(!slow){
  setSurfaceUniforms(P,V,camZ,true,torch,sonarOn);
  scene(sonarOn);
  drawParticleBatches(P,V,true);
 }
 gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,reflect.color);
 gl.generateMipmap(gl.TEXTURE_2D);

 // 2. Main view, multisampled.
 gl.bindFramebuffer(gl.FRAMEBUFFER,ms.fb);
 gl.viewport(0,0,rw,rh);
 gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 setSurfaceUniforms(P,V,camZ,false,torch,sonarOn);
 scene(sonarOn);
 drawParticleBatches(P,V,false);
 gl.bindFramebuffer(gl.READ_FRAMEBUFFER,ms.fb);
 gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER,resolve.fb);
 gl.blitFramebuffer(0,0,rw,rh,0,0,rw,rh,gl.COLOR_BUFFER_BIT,gl.NEAREST);
 gl.blitFramebuffer(0,0,rw,rh,0,0,rw,rh,gl.DEPTH_BUFFER_BIT,gl.NEAREST);

 // 3. Volumetric light.
 gl.disable(gl.DEPTH_TEST);
 gl.bindVertexArray(null);
 gl.bindFramebuffer(gl.FRAMEBUFFER,haze.fb);
 gl.viewport(0,0,haze.w,haze.h);
 gl.useProgram(volume.p);
 let u=volume.u;
 gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,resolve.depth);
 gl.uniform1i(u.uDepth,6);gl.uniform1i(u.uVis,4);
 gl.uniform3f(u.uCam,player.x,player.y,camZ);
 gl.uniform3f(u.uFwd,Math.cos(player.a),Math.sin(player.a),0);
 gl.uniform3f(u.uRight,-Math.sin(player.a),Math.cos(player.a),0);
 gl.uniform1f(u.uHz,hz);gl.uniform1f(u.uProjScale,W/1.4);
 gl.uniform1f(u.uTime,time);gl.uniform1f(u.uTorchOn,torch);
 gl.uniform2f(u.uRes,W,H);
 gl.uniform4fv(u.uLightPos,lightPos);gl.uniform4fv(u.uLightCol,lightCol);
 gl.uniform1i(u.uLights,lightCount);
 gl.drawArrays(gl.TRIANGLES,0,3);

 // 4. Composite, then the viewmodel on top with its own depth.
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 gl.viewport(0,0,rw,rh);
 gl.clear(gl.DEPTH_BUFFER_BIT);
 gl.useProgram(composite.p);
 gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,resolve.color);
 gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,haze.color);
 gl.uniform1i(composite.u.uScene,6);gl.uniform1i(composite.u.uVolume,7);
 gl.uniform2f(composite.u.uTexel,1/haze.w,1/haze.h);
 gl.drawArrays(gl.TRIANGLES,0,3);

 if(!hidden&&!bite)viewmodel(camZ,bob,torch);
 gl.bindVertexArray(null);
 return true;
}

function viewmodel(camZ,bob,torch){
 handTorch(torchMesh,player.torch,player.battery);
 wristScanner(scanMesh,sonarCD<=0);
 const hands=[upload(1,torchMesh),upload(2,scanMesh)];
 // Fixed to the screen: no pitch shear, only the walking bob.
 const {V,P}=matrices(camZ,H*.5+bob);
 gl.enable(gl.DEPTH_TEST);
 setSurfaceUniforms(P,V,camZ,false,0,false);
 const u=surface.u;
 gl.uniform1f(u.uViewModel,1);
 const fx=Math.cos(player.a),fy=Math.sin(player.a),rx=-fy,ry=fx,aspect=H/W;
 const narrow=clamp(W/H/1.5,.6,1);
 // Screen position (0..1) and depth to a camera-relative matrix.
 const place=(sx,sy,f,scale,yaw,pitch)=>{
  const side=(sx-.5)*1.4*f,up=-(sy-.5)*1.4*f*aspect;
  const cy=Math.cos(yaw),syw=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const axis=(a,b,c)=>[(rx*a+fx*b)*scale,(ry*a+fy*b)*scale,c*scale];
  const X=axis(cy,syw,0),Y=axis(-syw*cp,cy*cp,sp),Z=axis(syw*sp,-cy*sp,cp);
  return new Float32Array([...X,0,...Y,0,...Z,0,
   player.x+rx*side+fx*f,player.y+ry*side+fy*f,camZ+up,1]);
 };
 const rim=[.07,.2,.24];
 // Hands trail behind turns and swing side to side with each stride.
 const calm=$("reduced").checked,p=player;
 const dx=calm?0:-(p.lag||0)*.012+Math.sin(p.bob)*.012*(p.sway||0);
 const dy=calm?0:Math.sin(p.breath||0)*(.004+.01*(p.exert||0));
 draw(hands[0],place(.77+dx,.87+dy,.4,.7*narrow,.25,.14),rim);
 draw(hands[1],place(.19+dx,.9+dy*.6,.4,.72*narrow,-.12,.75),rim);
}

return {canvas:out,render,stats:()=>({station:station.filter(inView).reduce((a,c)=>a+c.count/3,0),creature:live[0].count/3})};
})();

/* Draw the 3D view into the 2D canvas; overlays and post effects follow. */
function drawWorld3D(){
 const p=player;
 const bob=$("reduced").checked?0:(.5-Math.abs(Math.sin(p.bob)))*H*.012*(p.sway||0)+
  Math.sin(p.breath||0)*H*(.002+.005*(p.exert||0));
 const hz=H*.5+p.pitch*H+bob;
 const camZ=p.eye??.53;
 if(!gl3d.render(hz,camZ,bob))return false;
 view={hz,projection:W/1.4,cameraHeight:camZ};
 // Keep the depth buffer the 2D horror overlay reads.
 const dirX=Math.cos(p.a),dirY=Math.sin(p.a);
 for(let x=0;x<W;x+=2){
  const c=(2*x/W-1)*.7,d=castRay(dirX-dirY*c,dirY+dirX*c).d;
  depth[x]=d;if(x+1<W)depth[x+1]=d;
 }
 ctx.drawImage(gl3d.canvas,0,0,W,H);

 if(hidden){
  ctx.fillStyle="#01070af0";
  ctx.fillRect(0,0,W,H*.38);ctx.fillRect(0,H*.62,W,H*.38);
  ctx.fillStyle="#03090b";
  ctx.fillRect(0,0,W*.21,H);ctx.fillRect(W*.79,0,W*.21,H);
  for(let i=0;i<4;i++){ctx.fillStyle="#02070bea";ctx.fillRect(0,H*(.39+i*.064),W,H*.029)}
 }else if(bite)drawBite(bob);
 else{
  ctx.fillStyle="#98e1dc";ctx.textAlign="center";
  ctx.font=`${Math.max(9,Math.round(W/85))}px monospace`;
  ctx.fillText(sonarCD>0?"CHARGING":"ECHO READY",W*.19,H*.985);
 }
 drawPostEffects();
 return true;
}

/* ==========================================================
   MAIN LOOP
========================================================== */

const STEP=1/120;
let pending=0;
function frame(now){

 const realDelta = (now - last) / 1000 || .016;

 let dt = Math.min(.05, realDelta);

 last = now;

 updatePerformance(realDelta);

 ENGINE.visibleColumns = Math.ceil(W / 2);


 if(mode==="playing"){
  pending=Math.min(.1,pending+dt);
  while(pending>=STEP&&mode==="playing"){update(STEP);pending-=STEP}
 }else pending=0;

 if(mode==="menu"){
  player.a=.12+Math.sin(now*.00015)*.32;
  player.pitch=.015;
  time=now/1000;
 }

 ctx.save();
 if(shake>0&&!$("reduced").checked&&mode==="playing"){
  const trauma=Math.min(1,shake)**2;
  ctx.translate(Math.sin(now*.053)*trauma*14,Math.sin(now*.071)*trauma*11);
 }

 drawWorld();
 ctx.restore();

 if(mapOpen&&mode==="playing")drawMap();
if (mode === "playing") {
    renderPerformanceOverlay();
}


 requestAnimationFrame(frame);
}

requestAnimationFrame(frame);

})();
