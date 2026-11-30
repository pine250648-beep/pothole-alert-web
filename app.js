'use strict';
/* ===== ตั้งค่า (พอร์ตค่าจากโค้ด Flutter เดิม) ===== */
const MODEL_URL='./models/pothole.onnx', S=320;        // S ต้องตรงกับ --imgsz ตอน export
const FRAME_GAP=400, HITS_NEEDED=2, REALERT=90e3, MERGE_M=12, IOU=.5; // 400ms ≈ 2.5 FPS (เหมาะกับ iPhone เก่า)
const ORT_CDN='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/';
const OPT={dist:[50,100,200],sens:[['ต่ำ',.6],['ปานกลาง',.45],['สูง',.3]]};
const $=id=>document.getElementById(id);
const get=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}}, set=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch{}};
let cfg={sound:true,dist:1,sens:1,...get('pa_cfg',{})}, user=get('pa_user',null), pots=get('potholes_v1',[]);
let map,me,layer,osm,sat,follow=true,first=true,pos=null,session,running=false,stream,wake,hits=0,lastReport=0,lastAlert=0,lastDets=[],alertedAt={};

/* ===== บัญชี (เก็บในเครื่อง ไม่มี backend) ===== */
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
function show(id){document.querySelectorAll('.scr').forEach(s=>s.classList.toggle('on',s.id===id))}
async function register(){const n=$('rn').value.trim(),e=$('re').value.trim().toLowerCase(),p=$('rp').value,E=m=>$('rerr').textContent=m,U=get('pa_users',{});
 if(!n||!e)return E('กรอกชื่อและอีเมล');if(p.length<8)return E('รหัสผ่านอย่างน้อย 8 ตัวอักษร');
 if(p!==$('rp2').value)return E('รหัสผ่านไม่ตรงกัน');if(U[e])return E('อีเมลนี้ถูกใช้แล้ว');
 U[e]={n,h:await hash(p)};set('pa_users',U);enter({n,e})}
async function login(){const e=$('le').value.trim().toLowerCase(),u=get('pa_users',{})[e];
 if(!u||u.h!==await hash($('lp').value))return $('lerr').textContent='อีเมลหรือรหัสผ่านไม่ถูกต้อง';enter({n:u.n,e})}
function enter(u){user=u;set('pa_user',u);show('main');initMain()}
function logout(){stop();set('pa_user',null);user=null;sheet(0);show('login')}

/* ===== UI ===== */
function toast(t){const e=$('toast');e.textContent=t;e.style.display='block';clearTimeout(toast.t);toast.t=setTimeout(()=>e.style.display='none',3000)}
function sheet(o){$('sh').classList.toggle('on',!!o);if(o)refresh()}
function refresh(){if(!user)return;$('av').textContent=$('av2').textContent=user.n[0];$('nm').textContent=user.n;$('em').textContent=user.e;
 $('cnt').textContent=$('cnt2').textContent=pots.length;$('swS').classList.toggle('on',cfg.sound);
 $('vDist').textContent=OPT.dist[cfg.dist]+' เมตร ›';$('vSens').textContent=OPT.sens[cfg.sens][0]+' ›'}
function tgl(k){cfg[k]=!cfg[k];set('pa_cfg',cfg);refresh()}
function cyc(k){cfg[k]=(cfg[k]+1)%OPT[k].length;set('pa_cfg',cfg);refresh()}
function setAI(t,c){$('ait').textContent='AI '+t;$('aid').className='dot '+(c||'');$('st').textContent=t;$('st').style.color=c==='bad'?'var(--rd)':'var(--gr)'}

/* ===== คำนวณพิกัด ===== */
const rad=x=>x*Math.PI/180, deg=x=>x*180/Math.PI;
function dist(a,b,c,d){const x=Math.sin(rad(c-a)/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(rad(d-b)/2)**2;return 12742e3*Math.asin(Math.sqrt(x))}
function bearing(a,b,c,d){const y=Math.sin(rad(d-b))*Math.cos(rad(c)),x=Math.cos(rad(a))*Math.sin(rad(c))-Math.sin(rad(a))*Math.cos(rad(c))*Math.cos(rad(d-b));return(deg(Math.atan2(y,x))+360)%360}
function offset(lat,lng,brg,m){const dd=m/6371e3,b=rad(brg),l1=rad(lat),g1=rad(lng),l2=Math.asin(Math.sin(l1)*Math.cos(dd)+Math.cos(l1)*Math.sin(dd)*Math.cos(b));
 return[deg(l2),deg(g1+Math.atan2(Math.sin(b)*Math.sin(dd)*Math.cos(l1),Math.cos(dd)-Math.sin(l1)*Math.sin(l2)))]}
const moving=()=>pos&&pos.sp>1.5&&pos.h!=null&&!isNaN(pos.h);

/* ===== ที่เก็บหลุม (รวมหลุมที่อยู่ใกล้กัน ≤12 ม.) ===== */
function addPothole(lat,lng,c){const near=pots.find(p=>dist(lat,lng,p.lat,p.lng)<=MERGE_M);let p=near;
 if(near){near.n++;near.t=Date.now();near.c=Math.max(near.c,c)}else{p={id:String(Date.now()),lat,lng,c,n:1,t:Date.now()};pots.push(p)}
 set('potholes_v1',pots);drawPots();refresh();return p}
function clearP(){pots=[];set('potholes_v1',pots);drawPots();refresh()}
function drawPots(){if(!layer)return;layer.clearLayers();pots.forEach(p=>L.circleMarker([p.lat,p.lng],{radius:8,color:'#ff5252',fillColor:'#ffb524',fillOpacity:.9}).bindPopup('หลุม · พบ '+p.n+' ครั้ง').addTo(layer))}

/* ===== แผนที่ + GPS ===== */
function initMain(){refresh();
 if(!map){map=L.map('map',{zoomControl:false}).setView([13.7563,100.5018],15);
  osm=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OSM'}).addTo(map);
  sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19});
  layer=L.layerGroup().addTo(map);me=L.circleMarker([0,0],{radius:9,color:'#fff',weight:3,fillColor:'#2f7bff',fillOpacity:1});
  map.on('dragstart',()=>{follow=false;$('fLoc').classList.remove('on')});
  if(navigator.geolocation)navigator.geolocation.watchPosition(onGPS,()=>{$('gd').className='dot bad';toast('ต้องอนุญาตการเข้าถึงตำแหน่ง')},{enableHighAccuracy:true,maximumAge:1000});
  loadModel()}
 setTimeout(()=>map.invalidateSize(),100);drawPots()}
function layerToggle(){const s=map.hasLayer(sat);if(s){map.removeLayer(sat);map.addLayer(osm)}else{map.removeLayer(osm);map.addLayer(sat)}$('map').classList.toggle('dk',s)}
function locate(){follow=true;$('fLoc').classList.add('on');if(pos)map.setView([pos.lat,pos.lng],Math.max(map.getZoom(),17))}
function onGPS(p){const c=p.coords;pos={lat:c.latitude,lng:c.longitude,sp:c.speed||0,h:c.heading};
 $('gd').className='dot ok';$('spd').textContent=Math.round(pos.sp*3.6);me.setLatLng([pos.lat,pos.lng]).addTo(map);
 if(first){first=false;map.setView([pos.lat,pos.lng],18);$('fLoc').classList.add('on')}else if(follow)map.panTo([pos.lat,pos.lng]);
 checkKnown()}
function checkKnown(){if(!running||!moving())return;const now=Date.now(),ahead=OPT.dist[cfg.dist];
 for(const q of pots){const d=dist(pos.lat,pos.lng,q.lat,q.lng);if(d>ahead||d<3)continue;
  let df=Math.abs(bearing(pos.lat,pos.lng,q.lat,q.lng)-pos.h)%360;if(df>180)df=360-df;if(df>35)continue; // ต้องอยู่ในทิศที่ขับไป
  if(now-(alertedAt[q.id]||0)<REALERT)continue;alertedAt[q.id]=now;
  raise('ระวัง หลุมอยู่ข้างหน้า ประมาณ '+Math.max(10,Math.min(999,Math.round(d/10)*10))+' เมตร')}}

/* ===== เตือน (เสียงพูดไทย + สั่น + แบนเนอร์) ===== */
let audio,at;
function beep(){try{audio=audio||new AudioContext();const o=audio.createOscillator(),g=audio.createGain();o.frequency.value=880;g.gain.value=.2;o.connect(g).connect(audio.destination);o.start();o.stop(audio.currentTime+.2)}catch{}}
function raise(text){const now=Date.now();
 $('asub').textContent=text;$('alert').style.display='block';$('alert').classList.add('on');clearTimeout(at);at=setTimeout(()=>{$('alert').style.display='none';$('alert').classList.remove('on')},4000);
 if(now-lastAlert<3000)return;lastAlert=now;
 if(navigator.vibrate)navigator.vibrate([250,100,250]);
 if(!cfg.sound)return;beep();
 if('speechSynthesis'in window){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='th-TH';u.rate=.9;speechSynthesis.speak(u)}}
function manualReport(){if(!pos)return toast('ยังไม่ได้ตำแหน่ง GPS');addPothole(pos.lat,pos.lng,1);toast('บันทึกหลุมที่ตำแหน่งนี้แล้ว')}

/* ===== โมเดล YOLO (ONNX Runtime Web: WebGPU → WASM) ===== */
async function loadModel(){if(session)return;setAI('กำลังโหลด');ort.env.wasm.wasmPaths=ORT_CDN;
 for(const ep of navigator.gpu?[['webgpu','wasm'],['wasm']]:[['wasm']]){
  try{session=await ort.InferenceSession.create(MODEL_URL,{executionProviders:ep});setAI('พร้อมใช้งาน','ok');return}catch(e){console.warn(ep,e)}}
 setAI('ไม่พบโมเดล','bad')}
const off=document.createElement('canvas');off.width=off.height=S;const octx=off.getContext('2d',{willReadFrequently:true});
async function infer(){const v=$('vid');if(!v.videoWidth)return null;octx.drawImage(v,0,0,S,S); // บีบเป็นสี่เหลี่ยมจัตุรัสเหมือนเวอร์ชัน Flutter
 const px=octx.getImageData(0,0,S,S).data,n=S*S,f=new Float32Array(3*n);
 for(let i=0;i<n;i++){f[i]=px[i*4]/255;f[n+i]=px[i*4+1]/255;f[2*n+i]=px[i*4+2]/255}
 const r=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',f,[1,3,S,S])}),o=r[session.outputNames[0]],d=o.data;
 const cf=o.dims[1]<o.dims[2],C=cf?o.dims[1]:o.dims[2],N=cf?o.dims[2]:o.dims[1],at=(c,i)=>cf?d[c*N+i]:d[i*C+c];
 let mx=0;for(let i=0;i<N;i+=10)mx=Math.max(mx,at(2,i));const div=mx>1.5?S:1,th=OPT.sens[cfg.sens][1],cands=[];
 for(let i=0;i<N;i++){let s=0;for(let c=4;c<C;c++)s=Math.max(s,at(c,i));if(s<th)continue;
  const cx=at(0,i)/div,cy=at(1,i)/div,w=at(2,i)/div,h=at(3,i)/div;
  cands.push({x1:Math.max(0,cx-w/2),y1:Math.max(0,cy-h/2),x2:Math.min(1,cx+w/2),y2:Math.min(1,cy+h/2),s})}
 return nms(cands)}
function iou(a,b){const w=Math.min(a.x2,b.x2)-Math.max(a.x1,b.x1),h=Math.min(a.y2,b.y2)-Math.max(a.y1,b.y1);if(w<=0||h<=0)return 0;
 const i=w*h,u=(a.x2-a.x1)*(a.y2-a.y1)+(b.x2-b.x1)*(b.y2-b.y1)-i;return u<=0?0:i/u}
function nms(ds){ds.sort((a,b)=>b.s-a.s);const k=[];for(const d of ds){if(k.every(x=>iou(x,d)<IOU)){k.push(d);if(k.length>=10)break}}return k}
async function loop(){if(!running)return;const t=performance.now();
 try{const dets=await infer();if(dets){lastDets=dets;const p=$('pip').getContext('2d');p.drawImage(off,0,0,320,320);p.strokeStyle='#ff5252';p.lineWidth=4;
  dets.forEach(d=>p.strokeRect(d.x1*320,d.y1*320,(d.x2-d.x1)*320,(d.y2-d.y1)*320));
  hits=dets.length?hits+1:0;if(hits>=HITS_NEEDED&&Date.now()-lastReport>3000){lastReport=Date.now();confirmed(dets[0])}}}
 catch(e){console.error(e)}
 setTimeout(loop,Math.max(0,FRAME_GAP-(performance.now()-t)))}
function confirmed(d){if(!pos)return raise('ระวัง หลุมอยู่ข้างหน้า');
 const m=Math.max(4,Math.min(30,30-26*d.y2));let{lat,lng}=pos; // ขอบล่างกรอบต่ำ = ใกล้ (ประมาณ 4–30 ม.)
 if(moving())[lat,lng]=offset(lat,lng,pos.h,m);
 alertedAt[addPothole(lat,lng,d.s).id]=Date.now();
 raise('ระวัง หลุมอยู่ข้างหน้า ประมาณ '+Math.max(5,Math.min(30,Math.round(m/5)*5))+' เมตร')}

/* ===== เริ่ม/หยุด (iOS ต้องขอสิทธิ์จากการกดปุ่ม) ===== */
async function toggle(){running?stop():await start()}
async function start(){
 if(!session)return toast('ยังไม่มีไฟล์โมเดล (models/pothole.onnx)');
 try{if(window.DeviceMotionEvent&&DeviceMotionEvent.requestPermission)await DeviceMotionEvent.requestPermission()}catch{}
 addEventListener('devicemotion',onMotion);
 try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:640},height:{ideal:480}},audio:false});
  $('vid').srcObject=stream;await $('vid').play()}catch(e){toast('เปิดกล้องไม่สำเร็จ: '+e.message);return}
 try{wake=await navigator.wakeLock.request('screen')}catch{}
 try{audio=audio||new AudioContext();if('speechSynthesis'in window)speechSynthesis.speak(new SpeechSynthesisUtterance(''))}catch{} // ปลดล็อกเสียงบน iOS
 running=true;hits=0;$('pip').style.display='block';$('go').textContent='■ หยุดตรวจจับ';$('go').className='btn red';loop()}
function stop(){running=false;removeEventListener('devicemotion',onMotion);
 if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;if(wake){wake.release().catch(()=>{});wake=null}
 lastDets=[];$('pip').style.display='none';$('go').textContent='▶ เริ่มตรวจจับ';$('go').className='btn'}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&running)stop()}); // กล้องทำงานเบื้องหลังไม่ได้
let lz=0;function onMotion(e){const a=e.accelerationIncludingGravity;if(!a||a.z==null)return;const d=Math.abs(a.z-lz);lz=a.z;
 if(d>9&&pos&&pos.sp>2.8&&Date.now()-lastReport>3000){lastReport=Date.now();addPothole(pos.lat,pos.lng,.8);raise('ตรวจพบแรงกระแทก บันทึกหลุมแล้ว')}}

/* ===== เริ่มต้น / PWA / debug ===== */
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
if(/iPad|iPhone|iPod/.test(navigator.userAgent)&&!(navigator.standalone||matchMedia('(display-mode: standalone)').matches))$('a2hs').style.display='block';
if(location.search.includes('debug')){const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/eruda';s.onload=()=>eruda.init();document.head.append(s)}
if(user)enter(user);
