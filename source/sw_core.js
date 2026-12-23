/* OPENING RULE: the app always opens from the copy saved on this phone, straight away. It never waits for the
   internet. (Asking the internet first left a black screen when the phone showed signal but nothing got through.)
   Updates arrive through this file: when V changes, the whole new version is saved first, and only then used.
   Pictures and fonts already on the phone are reused, so give a changed picture a new file name. */
const PAGE='./index.html',CODE=/\.(html|js|css|webmanifest)$/;
self.addEventListener('install',e=>{e.waitUntil((async()=>{
  const c=await caches.open(V),list=CORE.filter(x=>x!=='./');let i=0;
  const one=async u=>{
    let r=CODE.test(u)?null:await caches.match(u);
    if(!r)r=await fetch(CODE.test(u)?new Request(u+'?v='+encodeURIComponent(V),{cache:'reload'}):u);
    if(!r||!r.ok)throw new Error('could not save '+u);
    await c.put(u,r)};
  await Promise.all(Array.from({length:6},async()=>{while(i<list.length)await one(list[i++])}));
  await self.skipWaiting()})())});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{
  for(const k of await caches.keys()){
    if(!k.startsWith(PRE)||k===V||KEEP.includes(k))continue;
    if(SEEN)try{const o=await caches.open(k),s=await caches.open(SEEN);for(const q of await o.keys())if(SEENRE.test(q.url)&&!(await s.match(q)))await s.put(q,await o.match(q))}catch(x){}
    await caches.delete(k)}
  await self.clients.claim()})())});
const NONET=()=>new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:17px/1.5 -apple-system,sans-serif;margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;padding:24px;background:#151512;color:#f3f1ea"><h1 style="font-size:22px">No internet right now</h1><p>Your data is safe on this phone. Connect once and the app will open again.</p><button onclick="location.reload()" style="font:600 17px -apple-system,sans-serif;padding:14px 22px;border:0;border-radius:999px">Try again</button>',{status:200,headers:{'content-type':'text/html;charset=utf-8'}});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url),scope=new URL(self.registration.scope);
  if(u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname))return; // sign-ins, AI, cloud save and the other apps are left alone
  e.respondWith((async()=>{
    const c=await caches.open(V),home=r.mode==='navigate'&&(u.pathname===scope.pathname||u.pathname===scope.pathname+'index.html');
    const m=home?await c.match(PAGE):(await c.match(r,{ignoreSearch:true})||await caches.match(r,{ignoreSearch:true}));
    if(m)return m;
    const net=fetch(r).then(res=>{if(SEEN&&res&&res.status===200&&SEENRE.test(u.pathname)){const cp=res.clone();caches.open(SEEN).then(s=>s.put(u.origin+u.pathname,cp)).catch(()=>{})}return res});
    /* a slide or picture that is not on the phone yet: say so after 12 seconds instead of loading for ever */
    if(r.mode!=='navigate')return SEEN&&SEENRE.test(u.pathname)?Promise.race([net,new Promise(ok=>setTimeout(()=>ok(Response.error()),12000))]):net;
    return Promise.race([net.catch(NONET),new Promise(ok=>setTimeout(()=>ok(NONET()),20000))])})())});
