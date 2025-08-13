'use strict';

/* ====================== DOM ====================== */
const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d', { alpha: false });

const hud       = document.getElementById('hud');
const timer     = document.getElementById('timer');
const itemTimer = document.getElementById('itemTimer');
const banner    = document.getElementById('banner');

const btnStop   = document.getElementById('btnStop');
const btnResume = document.getElementById('btnResume');

/* ====================== Helpers ====================== */
const clamp = (v,a,b)=>Math.min(b,Math.max(a,v));
const rand  = (a,b)=>a+Math.random()*(b-a);

/* DPR-safe resize: CSS size == window, backing store scaled by DPR */
function resize() {
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  canvas.style.width  = innerWidth + 'px';
  canvas.style.height = innerHeight + 'px';
  canvas.width  = Math.floor(innerWidth  * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  computeMapRect();
}
addEventListener('resize', resize, { passive: true });

/* Contain-fit rectangle (no crop, centered) */
function containRect(imgW, imgH, boxW, boxH){
  if (!imgW || !imgH || !boxW || !boxH) return {x:0,y:0,w:boxW,h:boxH,scale:1};
  const s = Math.min(boxW/imgW, boxH/imgH);     // contain (letterboxed)
  const w = imgW * s, h = imgH * s;
  return { x:(boxW-w)/2, y:(boxH-h)/2, w, h, scale:s };
}

/* ====================== Image loader (define BEFORE use) ====================== */
function load(src){
  const img = new Image();
  img.onload  = () => { img.__ready = true; computeMapRect(); };
  img.onerror = () => { img.__ready = true; img.__failed = true; computeMapRect(); };
  img.src = src;
  return img;
}

/* ====================== Assets ====================== */
const background = load('map_background.png');
const enemyImg   = load('enemy_image.png');
const lifeImg    = load('life_item.png');

/* Visible play area (letterboxed map) */
let mapRect = { x:0, y:0, w:innerWidth, h:innerHeight, scale:1 };
function computeMapRect(){
  if (background.__ready && !background.__failed && background.naturalWidth){
    mapRect = containRect(background.naturalWidth, background.naturalHeight, innerWidth, innerHeight);
  } else {
    mapRect = { x:0, y:0, w:innerWidth, h:innerHeight, scale:1 };
  }
}

/* ====================== Input ====================== */
const mouse = { x: innerWidth/2, y: innerHeight/2 };
addEventListener('mousemove', e => { mouse.x=e.clientX; mouse.y=e.clientY; }, { passive:true });
addEventListener('touchmove', e => { const t=e.touches[0]; if(!t) return; mouse.x=t.clientX; mouse.y=t.clientY; }, { passive:true });

/* ====================== Effects (optional) ====================== */
const particles=[];
function spawnParticles(x,y,color){ for(let i=0;i<50;i++) particles.push({x,y,vx:(Math.random()-.5)*6,vy:(Math.random()-.5)*6,life:60+Math.random()*40,color}); }
function updateParticles(){ for(let i=particles.length-1;i>=0;i--){const p=particles[i]; p.x+=p.vx; p.y+=p.vy; p.vy+=.05; if(--p.life<=0) particles.splice(i,1);} }
function drawParticles(){ for(const p of particles){ ctx.fillStyle=p.color; ctx.globalAlpha=Math.max(p.life/100,0); ctx.beginPath(); ctx.arc(p.x,p.y,3,0,Math.PI*2); ctx.fill(); } ctx.globalAlpha=1; }

/* ====================== Enemy size tweak ====================== */
const ENEMY_SIZE   = 112;  // drawn size in px (bigger than default 90)
const ENEMY_RADIUS = 36;   // collision radius

/* ====================== Pause / Stop & Difficulty ====================== */
let paused  = false;
let stopped = false;
let rafId   = 0;

// Enemy spawn difficulty
let enemySpawnInterval = 15;   // seconds between spawns (starts at 15)
const MIN_ENEMY_SPAWN   = 7;   // floor for interval (hardest spawn rate)

// Speed difficulty
let enemySpeedBonus     = 0;   // added to each enemy's base speed
const ENEMY_SPEED_CAP   = 5.0; // absolute cap for max speed

// Difficulty clock (20s per tick)
const DIFF_TICK_MS = 20000;
let diffClock = 0;

/* STOP / RESUME controls */
function stopGame(reason = 'STOPPED') {
  // do NOT change 'running'—we only freeze the loop
  stopped = true;
  paused  = false;
  banner.textContent = reason;
  banner.style.color = '#ffd86b';
  banner.classList.add('visible');
}
function resumeGame() {
  if (!stopped) return;
  stopped = false;
  paused  = false;
  banner.classList.remove('visible');
  rafId = requestAnimationFrame(animate); // continue from last state
}
btnStop.addEventListener('click', () => stopGame());
btnResume.addEventListener('click', () => resumeGame());

/* Pause (P), Stop (S), Resume (Enter) */
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'p') {
    paused = !paused;
    if (paused) { banner.textContent='PAUSED'; banner.style.color='#ffd86b'; banner.classList.add('visible'); }
    else { banner.classList.remove('visible'); }
  } else if (k === 's') {
    stopGame();
  } else if (k === 'enter') {
    resumeGame();
  }
});
/* ====================== Worm ====================== */
class Segment{ constructor(x,y,l){ this.x=x; this.y=y; this.len=l; } }
class Worm{
  constructor(n=40,l=12){ this.nodes=[]; this.segLen=l; this.speed=4; this.time=0;
    const cx = innerWidth/2, cy = innerHeight/2;
    for(let i=0;i<n;i++) this.nodes.push(new Segment(cx,cy,l));
  }
  resetTo(x,y){ for(const s of this.nodes){ s.x=x; s.y=y; } this.time=0; }
  head(){ return this.nodes[0]; }
  move(){
    this.time += .1;
    const h=this.head();
    const tx = clamp(mouse.x, mapRect.x, mapRect.x+mapRect.w);
    const ty = clamp(mouse.y, mapRect.y, mapRect.y+mapRect.h);
    const dx=tx-h.x, dy=ty-h.y, a=Math.atan2(dy,dx), wig=Math.sin(this.time*6)*3;
    h.x += Math.cos(a)*this.speed + Math.cos(a+Math.PI/2)*wig;
    h.y += Math.sin(a)*this.speed + Math.sin(a+Math.PI/2)*wig;

    for(let i=1;i<this.nodes.length;i++){
      const A=this.nodes[i-1], B=this.nodes[i];
      const dx=A.x-B.x, dy=A.y-B.y, d=Math.hypot(dx,dy);
      if(d>this.segLen){ const ang=Math.atan2(dy,dx); B.x=A.x-Math.cos(ang)*this.segLen; B.y=A.y-Math.sin(ang)*this.segLen; }
    }
    // clamp all segments to visible map
    for(const s of this.nodes){
      s.x = clamp(s.x, mapRect.x+2, mapRect.x+mapRect.w-2);
      s.y = clamp(s.y, mapRect.y+2, mapRect.y+mapRect.h-2);
    }
  }
  draw(){
    ctx.shadowBlur=10; ctx.shadowColor="#ff4444";
    for(let i=1;i<this.nodes.length;i++){
      const a=this.nodes[i-1], b=this.nodes[i], w=4+Math.sin(this.time*5+i*.5)*2;
      const g=ctx.createLinearGradient(a.x,a.y,b.x,b.y); g.addColorStop(0,"#ff5555"); g.addColorStop(1,"#aa0000");
      ctx.strokeStyle=g; ctx.lineWidth=w; ctx.beginPath(); ctx.moveTo(a.x,a.y); ctx.lineTo(b.x,b.y); ctx.stroke();
    }
    ctx.shadowBlur=0;
  }
}

/* ====================== Enemy ====================== */
class Enemy{
  constructor(){
    this.x=rand(mapRect.x+30,mapRect.x+mapRect.w-30);
    this.y=rand(mapRect.y+30,mapRect.y+mapRect.h-30);
    this.vx=0; this.vy=0;
    this.r = ENEMY_RADIUS;

    // Base speed roll + global bonus, clamped
    this.baseMaxSpeed = 2.5 + Math.random()*1.5;
    this.maxSpeed     = Math.min(this.baseMaxSpeed + enemySpeedBonus, ENEMY_SPEED_CAP);

    this.turnRate=.04+Math.random()*.05;
    this.bias=(Math.random()-.5)*.4;
    this.predict=Math.random()<.5;
  }
  update(tx,ty,tvx=0,tvy=0){
    if(this.predict){ tx+=tvx*8; ty+=tvy*8; }
    const dx=tx-this.x, dy=ty-this.y, a=Math.atan2(dy,dx)+this.bias+(Math.random()-.5)*.05;
    this.vx+=Math.cos(a)*this.turnRate; this.vy+=Math.sin(a)*this.turnRate;
    const sp=Math.hypot(this.vx,this.vy); if(sp>this.maxSpeed){ this.vx*=this.maxSpeed/sp; this.vy*=this.maxSpeed/sp; }
    this.x+=this.vx; this.y+=this.vy;
    // clamp to map with soft bounce
    if(this.x<mapRect.x+this.r){this.x=mapRect.x+this.r; this.vx=Math.abs(this.vx);}
    if(this.x>mapRect.x+mapRect.w-this.r){this.x=mapRect.x+mapRect.w-this.r; this.vx=-Math.abs(this.vx);}
    if(this.y<mapRect.y+this.r){this.y=mapRect.y+this.r; this.vy=Math.abs(this.vy);}
    if(this.y>mapRect.y+mapRect.h-this.r){this.y=mapRect.y+this.r; this.vy=-Math.abs(this.vy);}
  }
  draw(){
    ctx.save(); ctx.translate(this.x,this.y); ctx.rotate(Math.atan2(this.vy,this.vx)+Math.PI/2);
    if(enemyImg.__ready && !enemyImg.__failed){
      ctx.drawImage(enemyImg, -ENEMY_SIZE/2, -ENEMY_SIZE/2, ENEMY_SIZE, ENEMY_SIZE);
    } else {
      ctx.fillStyle="#ff3a3a"; ctx.beginPath(); ctx.ellipse(0,0,ENEMY_RADIUS*.6,ENEMY_RADIUS*.8,0,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
  }
}

/* ====================== Life Item ====================== */
class LifeItem{
  constructor(){ this.x=rand(mapRect.x+30,mapRect.x+mapRect.w-30); this.y=rand(mapRect.y+30,mapRect.y+mapRect.h-30); this.r=20; this.active=true; this.t=0; }
  draw(){ if(!this.active) return; this.t+=.05;
    const s=1+Math.sin(this.t*6)*.1; ctx.save(); ctx.translate(this.x,this.y); ctx.scale(s,s);
    if(lifeImg.__ready && !lifeImg.__failed) ctx.drawImage(lifeImg,-20,-20,40,40); else { ctx.fillStyle="#00ffb4"; ctx.beginPath(); ctx.arc(0,0,14,0,Math.PI*2); ctx.fill(); }
    ctx.restore();
  }
}

/* ====================== Game State ====================== */
let worm=new Worm();
let enemies=[new Enemy()];
let lifeItem=new LifeItem();

let lives=3, enemyCount=1, timeLeftEnemy=15, timeLeftItem=20, running=true, invulnTime=0;
const updateHUD=()=>{ hud.textContent=`Lives: ${lives} • Enemies: ${enemyCount}/5`; };
const setBanner=(t,show=true,c="#fff")=>{ banner.textContent=t; banner.style.color=c; banner.classList.toggle('visible',!!show); };
updateHUD();

function restartGame(){
  lives=3; enemyCount=1; updateHUD(); invulnTime=0;
  setBanner("",false);

  // Reset difficulty on restart
  enemySpawnInterval = 15;
  enemySpeedBonus    = 0;
  diffClock          = 0;

  // Clear stops/pauses and run
  stopped = false;
  paused  = false;

  worm=new Worm(); enemies=[new Enemy()]; lifeItem=new LifeItem();
  timeLeftEnemy=15; timeLeftItem=20; running=true;

  // if we were stopped, ensure RAF restarts
  if (!rafId) rafId = requestAnimationFrame(animate);
}

/* ====================== Collision ====================== */
function headCollisionCircle(cx,cy,r){ const h=worm.head(); return Math.hypot(cx-h.x, cy-h.y) < (r + 12); }

/* ====================== Main Loop ====================== */
let lastT = performance.now();
function animate(t=performance.now()){
  const dt = Math.min(40, t - lastT); lastT = t;

  // compute map rect (robust once image loads)
  if (background.__ready && !background.__failed && background.naturalWidth){
    mapRect = containRect(background.naturalWidth, background.naturalHeight, innerWidth, innerHeight);
  } else {
    mapRect = { x:0, y:0, w:innerWidth, h:innerHeight, scale:1 };
  }

  // draw background (9-arg drawImage; no crop; letterboxed)
  ctx.clearRect(0,0,innerWidth,innerHeight);
  if (background.__ready && !background.__failed && background.naturalWidth){
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(background, 0,0, background.naturalWidth, background.naturalHeight, mapRect.x, mapRect.y, mapRect.w, mapRect.h);
  } else {
    ctx.fillStyle = '#111'; ctx.fillRect(0,0,innerWidth,innerHeight);
  }

  // ===== Updates (respect pause/stop) =====
  if (running && !paused){
    // move worm
    worm.move();

    // enemies update (use clamped head target)
    const h=worm.head(), hvx=(clamp(mouse.x,mapRect.x,mapRect.x+mapRect.w)-h.x), hvy=(clamp(mouse.y,mapRect.y,mapRect.y+mapRect.h)-h.y);
    enemies.forEach(e=>e.update(h.x,h.y,hvx,hvy));

    // timers (seconds)
    timeLeftEnemy = Math.max(0, timeLeftEnemy - dt/1000);
    timeLeftItem  = Math.max(0, timeLeftItem  - dt/1000);
    timer.textContent     = `Next enemy: ${Math.ceil(timeLeftEnemy)}s`;
    itemTimer.textContent = `Next life item: ${Math.ceil(timeLeftItem)}s`;

    // enemy spawn
    if (timeLeftEnemy===0){
      enemyCount++;
      if (enemyCount>5){
        running=false; setBanner("🎉 Congratulations! 🎉",true,"#00ff88");
      } else {
        enemies.push(new Enemy());
        timeLeftEnemy = enemySpawnInterval; // adaptive interval
      }
      updateHUD();
    }

    // life item respawn
    if (timeLeftItem===0){ lifeItem=new LifeItem(); timeLeftItem=20; }

    // collisions
    if (invulnTime>0) invulnTime -= dt;
    for(const e of enemies){
      if (invulnTime<=0 && headCollisionCircle(e.x,e.y,e.r)){
        lives--; updateHUD(); invulnTime=900; e.vx*=-0.6; e.vy*=-0.6;
        setBanner("HIT!",true,"#ff3333"); setTimeout(()=>setBanner("",false),280);
        if (lives<=0){ running=false; setBanner("GAME OVER",true,"#ff3333"); }
      }
    }
    if (lifeItem && lifeItem.active && headCollisionCircle(lifeItem.x,lifeItem.y,lifeItem.r)){
      lives++; updateHUD(); setBanner("+1 LIFE",true,"#00ffb4"); setTimeout(()=>setBanner("",false),350);
      lifeItem.active=false;
    }

    // --- Difficulty progression every 20s ---
    diffClock += dt;
    if (diffClock >= DIFF_TICK_MS) {
      diffClock = 0;

      // First: tighten spawn interval down to a floor
      if (enemySpawnInterval > MIN_ENEMY_SPAWN) {
        enemySpawnInterval = Math.max(MIN_ENEMY_SPAWN, enemySpawnInterval - 1);
      } else {
        // Then: increase enemy speed bonus (capped)
        enemySpeedBonus = Math.min(enemySpeedBonus + 0.1, ENEMY_SPEED_CAP);

        // Apply new speed to existing enemies too
        for (const e of enemies) {
          e.maxSpeed = Math.min(e.baseMaxSpeed + enemySpeedBonus, ENEMY_SPEED_CAP);
        }
      }
    }
  } else {
    // paused or not running: keep HUD text stable
    timer.textContent     = `Next enemy: ${Math.ceil(timeLeftEnemy)}s`;
    itemTimer.textContent = `Next life item: ${Math.ceil(timeLeftItem)}s`;
  }

  // ===== Draw =====
  worm.draw();
  enemies.forEach(e=>e.draw());
  if(lifeItem && lifeItem.active) lifeItem.draw();
  updateParticles(); drawParticles();

  if (!stopped) rafId = requestAnimationFrame(animate);
}

/* Kick things off */
resize();
rafId = requestAnimationFrame(animate);

/* Restart after end (but not when STOPPED) */
addEventListener('click', ()=>{ if(!running && !stopped) restartGame(); });
