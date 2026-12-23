// Culture Club Worker, version 3. One free Cloudflare Worker: AI (Gemini -> Groq -> OpenRouter -> Workers AI, always a model that exists today), cloud save, push subscriptions, hourly coach note.
// Secrets (Settings -> Variables and Secrets): GEMINI_KEY, GROQ_KEY, OPENROUTER_KEY, VAPID_PRIVATE_JWK. Text: VAPID_PUBLIC, VAPID_SUBJECT, ALLOW_ORIGIN, SEND_HOURS, AI_DAILY.
// Bindings: KV = SUBS, Workers AI = AI. Cron: 0 * * * *
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const cors = (env, req) => { const o = env.ALLOW_ORIGIN || ''; const ok = !o || req.headers.get('origin') === o; return { 'access-control-allow-origin': ok ? (o || '*') : 'null', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', vary: 'origin' }; };
const OK_CODE = /^[a-f0-9]{24}$/;

/* ---------- AI that looks after itself (v3) ----------
   Free AI models are switched off every few months. So this part tries the usual names first and, when they are gone,
   asks each company which models exist today and uses a free one. No model name here has to be right for ever.
   Keys live only in Cloudflare (Settings, Variables and Secrets): GEMINI_KEY, GROQ_KEY, OPENROUTER_KEY. Binding AI = Workers AI.
   Optional text variables, only if you want to force a model: GEMINI_MODEL, GROQ_MODELS, OR_MODELS, CF_MODEL (comma lists). */
const AI_V=3,AI_ORDER=['gemini','groq','openrouter','cloudflare'],AI_GONE={},AI_LIST={},AI_KEEP=6*36e5;
const aiReady=env=>AI_ORDER.filter(p=>({gemini:env.GEMINI_KEY,groq:env.GROQ_KEY,openrouter:env.OPENROUTER_KEY,cloudflare:env.AI})[p]);
const aiCsv=(...a)=>a.filter(Boolean).join(',').split(',').map(x=>x.trim()).filter(Boolean);
const aiFree=id=>id==='openrouter/free'||String(id).endsWith(':free');
const AI_FIRST={
  gemini:env=>[...aiCsv(env.GEMINI_MODEL),'gemini-flash-latest','gemini-flash-lite-latest'],
  groq:env=>[...aiCsv(env.GROQ_MODEL,env.GROQ_MODELS),'openai/gpt-oss-120b','openai/gpt-oss-20b'],
  openrouter:env=>[...aiCsv(env.OR_MODELS),'openrouter/free'].filter(aiFree),
  cloudflare:env=>[...aiCsv(env.CF_MODEL),'@cf/google/gemma-4-26b-a4b-it','@cf/qwen/qwen3.8-27b','@cf/meta/llama-3.3-70b-instruct-fp8-fast']};
const aiFetch=async(url,opt,ms)=>{const r=await fetch(url,Object.assign({signal:AbortSignal.timeout(Math.max(2000,Math.round(ms)||20000))},opt));
  if(!r.ok){let b='';try{b=(await r.text()).replace(/\s+/g,' ')}catch(e){}const er=new Error(r.status+' '+((b.match(/"message"\s*:\s*"([^"]{0,110})/)||[])[1]||b.slice(0,80)));er.status=r.status;er.gone=r.status===404||r.status===410||(r.status===400&&/decommission|deprecat|not found|does not exist|no longer|retired|not supported/i.test(b));throw er}
  return r.json()};
const aiClean=t=>{t=String(t==null?'':typeof t==='object'?JSON.stringify(t):t).replace(/<think>[\s\S]*?<\/think>/g,'').trim();if(!t)throw new Error('empty answer');return t};
const aiNum=s=>+((String(s).match(/\d+(\.\d+)?/)||['0'])[0]);
// Which models exist today. Kept for 6 hours while this Worker is awake.
async function aiFind(env,p,ms){
  const c=AI_LIST[p];if(c&&Date.now()-c.at<AI_KEEP)return c.list;let L=[];
  if(p==='gemini'){const j=await aiFetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',{headers:{'x-goog-api-key':env.GEMINI_KEY}},ms);
    const n=(j.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>String(m.name).replace(/^models\//,'')).filter(x=>/^gemini-/.test(x)&&!/image|tts|audio|live|embed|robot|computer|transcri|speech|latest/.test(x));
    const rank=x=>(/flash/.test(x)?1e4:0)+(/preview|exp|-\d{3,}/.test(x)?0:5e3)+aiNum(x)*100-(/lite/.test(x)?1:0);L=n.sort((a,b)=>rank(b)-rank(a))}
  if(p==='groq'){const j=await aiFetch('https://api.groq.com/openai/v1/models',{headers:{authorization:'Bearer '+env.GROQ_KEY}},ms);
    const rank=x=>/gpt-oss/.test(x)?3:/qwen/.test(x)?2:/llama/.test(x)?1:0;
    L=(j.data||[]).filter(m=>m.active!==false).map(m=>m.id).filter(x=>!/whisper|guard|tts|orpheus|speech|playai|embed|ocr/i.test(x)).sort((a,b)=>rank(b)-rank(a))}
  if(p==='openrouter'){const j=await aiFetch('https://openrouter.ai/api/v1/models',{},ms);
    L=(j.data||[]).filter(m=>aiFree(m.id)&&m.id!=='openrouter/free'&&!(+((m.pricing||{}).prompt)>0)&&!(+((m.pricing||{}).completion)>0)&&!/guard|safety|embed|code|image|audio/i.test(m.id)).sort((a,b)=>(b.created||0)-(a.created||0)).map(m=>m.id)}
  if(p==='cloudflare'&&env.AI&&env.AI.models){const a=await env.AI.models({task:'Text Generation',per_page:100});
    const old=m=>(m.properties||[]).some(x=>/deprecat/i.test(x.property_id||'')&&Date.parse(x.value)<Date.now()),rank=x=>/gemma/.test(x)?4:/qwen/.test(x)?3:/llama/.test(x)?2:/mistral|gpt-oss/.test(x)?1:0;
    L=(a||[]).filter(m=>!old(m)&&(!m.task||/text generation/i.test(m.task.name||''))).map(m=>String(m.name)).filter(x=>x.startsWith('@cf/')&&!/lora|guard|embed|code/i.test(x)).sort((a,b)=>rank(b)-rank(a))}
  if(L.length)AI_LIST[p]={at:Date.now(),list:L};return L}
// One question to one model. q = {system, msgs, json, max, img, search}
const aiOpen=async(url,key,m,q,ms,extra,more)=>{
  const h=Object.assign({'content-type':'application/json',authorization:'Bearer '+key},extra||{}),base={model:m,messages:[...(q.system?[{role:'system',content:q.system}]:[]),...q.msgs],max_tokens:Math.min(q.max+1024,2560)},plus=Object.assign({temperature:.8},more||{},q.json?{response_format:{type:'json_object'}}:{});
  const go=b=>aiFetch(url,{method:'POST',headers:h,body:JSON.stringify(b)},ms);let j;
  try{j=await go(Object.assign({},base,plus))}catch(e){if(e.status!==400||e.gone)throw e;j=await go(base)}
  return{text:aiClean((((j.choices||[])[0]||{}).message||{}).content)}};
const AI_CALL={
  async gemini(env,m,q,ms){
    const contents=q.msgs.map(x=>({role:x.role==='assistant'?'model':'user',parts:[{text:x.content}]}));if(q.img)contents[contents.length-1].parts.push({inline_data:{mime_type:'image/jpeg',data:q.img}});
    const body=Object.assign({contents,generationConfig:Object.assign({temperature:.8,maxOutputTokens:Math.max(q.max,1024)*2+1024},q.json&&!q.search?{responseMimeType:'application/json'}:{})},q.system?{systemInstruction:{parts:[{text:q.system}]}}:{},q.search?{tools:[{google_search:{}}]}:{});
    const j=await aiFetch('https://generativelanguage.googleapis.com/v1beta/models/'+m+':generateContent',{method:'POST',headers:{'content-type':'application/json','x-goog-api-key':env.GEMINI_KEY},body:JSON.stringify(body)},ms);
    const c0=(j.candidates||[])[0]||{},text=aiClean(((c0.content||{}).parts||[]).filter(x=>!x.thought).map(x=>x.text||'').join(''));
    return{text,sources:((c0.groundingMetadata||{}).groundingChunks||[]).map(g=>g.web).filter(Boolean).slice(0,8).map(w=>({uri:w.uri,title:w.title||''}))}},
  groq:(env,m,q,ms)=>aiOpen('https://api.groq.com/openai/v1/chat/completions',env.GROQ_KEY,m,q,ms,null,/gpt-oss/.test(m)?{reasoning_effort:'low'}:null),
  openrouter:(env,m,q,ms)=>aiOpen('https://openrouter.ai/api/v1/chat/completions',env.OPENROUTER_KEY,m,q,ms,{'X-Title':'Culture Club'}),
  async cloudflare(env,m,q,ms){let t;const r=await Promise.race([env.AI.run(m,{messages:[...(q.system?[{role:'system',content:q.system}]:[]),...q.msgs],max_tokens:Math.min(q.max+800,2048)}),new Promise((_,no)=>{t=setTimeout(()=>no(new Error('too slow')),ms)})]).finally(()=>clearTimeout(t));
    return{text:aiClean(r&&(r.response||(r.result&&r.result.response)||(((r.choices||[])[0]||{}).message||{}).content))}}};
// Ask: the app's pick first, then the others. o = {prefer, only}. Gives {text,src,model,sources} or null, and fills why[].
async function aiAsk(env,q,o,why){
  o=o||{};why=why||[];const all=o.ms||44000,end=Date.now()+all,rd=aiReady(env),pick=AI_ORDER.includes(o.prefer)?o.prefer:'';
  const order=(q.img||q.search?['gemini']:o.only&&pick?[pick]:[pick,...AI_ORDER]).filter((x,i,a)=>x&&a.indexOf(x)===i&&rd.includes(x));
  for(const p of order){const seen=new Set();let dead=false;
    const go=async L=>{for(const m of L){if(dead||seen.has(m)||seen.size>=5||Date.now()-(AI_GONE[p+m]||0)<AI_KEEP||end-Date.now()<3000)continue;seen.add(m);
      try{const r=await AI_CALL[p](env,m,q,Math.min(q.search||q.img?30000:Math.min(20000,all*.5),end-Date.now()));return Object.assign({src:p,model:m,sources:[]},r)}
      catch(e){why.push(p+' '+String(e&&e.message||e).slice(0,120)+' ('+m+')');if(e&&e.gone||/no such model|not found|deprecat/i.test(String(e&&e.message)))AI_GONE[p+m]=Date.now();if(e&&(e.status===401||/api key/i.test(e.message||'')||/Timeout|Abort/.test(e.name||'')||e.message==='too slow'))dead=true}}return null};
    let r=await go(AI_FIRST[p](env));if(r)return r;
    if(!dead&&end-Date.now()>4000){let L=[];try{L=await aiFind(env,p,Math.min(10000,end-Date.now()))}catch(e){why.push(p+' '+String(e&&e.message||e).slice(0,80)+' (list of models)')}r=await go(L);if(r)return r}}
  return null}
async function askAI(env, prefer, prompt, only, why) {
  const r = await aiAsk(env, { system: '', msgs: [{ role: 'user', content: prompt }], json: false, max: 1500 }, { prefer, only, ms: 44000 }, why);
  return r ? { text: r.text, ai: r.src, model: r.model } : null;
}
async function underCap(env, code) {
  const key = 'cap:' + code + ':' + new Date().toISOString().slice(0, 10), n = +(await env.SUBS.get(key)) || 0, cap = +env.AI_DAILY || 80;
  if (n >= cap) return false; await env.SUBS.put(key, String(n + 1), { expirationTtl: 172800 }); return true;
}

/* ---------- Riyadh clock (for send hours only) ---------- */
function riyadhNow(now = new Date()) { const r = new Date(now.getTime() + 3 * 3600000); return { ymd: [r.getUTCFullYear(), r.getUTCMonth() + 1, r.getUTCDate()], hour: r.getUTCHours() }; }
function inSendHours(env, hour) { const [a, b] = (env.SEND_HOURS || '9-21').split('-').map(Number); return hour >= a && hour <= b; }

/* ---------- Web Push (RFC 8030 + 8291 aes128gcm + VAPID) ---------- */
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length } return o; };
async function hkdf(salt, ikm, info, len) { const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8)); }
async function encryptPayload(sub, text) {
  const ua = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth), salt = crypto.getRandomValues(new Uint8Array(16));
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), epub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uk = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uk }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(new TextEncoder().encode('WebPush: info\0'), ua, epub), 32);
  const cek = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, new TextEncoder().encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(new TextEncoder().encode(text), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]); return cat(salt, rs, new Uint8Array([epub.length]), epub, ct);
}
async function vapidHeader(env, endpoint) {
  const aud = new URL(endpoint).origin, jwk = JSON.parse(env.VAPID_PRIVATE_JWK);
  const h = b64u(new TextEncoder().encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), p = b64u(new TextEncoder().encode(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT })));
  const k = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, new TextEncoder().encode(h + '.' + p));
  return 'vapid t=' + h + '.' + p + '.' + b64u(sig) + ', k=' + env.VAPID_PUBLIC;
}
async function sendPush(env, sub, payload) {
  const body = await encryptPayload(sub, JSON.stringify(payload));
  return fetch(sub.endpoint, { method: 'POST', headers: { authorization: await vapidHeader(env, sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '3600', urgency: 'normal' }, body });
}

/* ---------- coach note (made from numbers the phone sends, no study text) ---------- */
async function coachText(env, st) {
  const base = `${st.days} days to the exam. ${st.done} of ${st.total} topics done. ${st.thisWeek ? 'This week: ' + st.thisWeek + '.' : ''}`;
  const r = await askAI(env, 'gemini', 'Write one warm, short coach message (max 25 words, no emoji, plain English) for a student preparing for a medical laboratory licensing exam. Facts: ' + base);
  return (r && r.text.trim().slice(0, 160)) || base;
}

// ---- Cloud save (automatic, no sign-in) ----------------------------------------------------
// PUT  /save/<code>?score=&dev=&seen=[&force=1]  saves the app's data (the code is 24 random hex from the app)
// GET  /save/<code>                               latest copy   ->  {"meta":{...},"data":{...}}
// GET  /save/<code>/days                          end-of-day copies kept for 31 days
// GET  /save/<code>/day/YYYY-MM-DD                one of those copies
// Never lets a copy with clearly less in it, or an older copy from another phone, overwrite the
// cloud without the person agreeing (409). Uses the SUBS KV binding. One KV write per save.
async function cloudSave(req,env,c){
  const u=new URL(req.url),m=u.pathname.match(/^\/save\/([a-f0-9]{24})(?:\/(days|day\/(\d{4}-\d\d-\d\d)))?$/);if(!m)return null;
  const jh={...c,'Access-Control-Allow-Methods':'GET,PUT,OPTIONS','content-type':'application/json','cache-control':'no-store'},J=(o,s)=>new Response(JSON.stringify(o),{status:s||200,headers:jh});
  if(req.method==='OPTIONS')return new Response(null,{headers:jh});
  if(!env.SUBS)return J({error:'no storage'},503);
  const k='save:'+m[1],q=u.searchParams;
  if(req.method==='GET'){
    if(m[2]==='days'){const l=await env.SUBS.list({prefix:k+':'});return J({days:l.keys.map(x=>Object.assign({day:x.name.slice(-10)},x.metadata||{})).sort((a,b)=>b.day.localeCompare(a.day))})}
    const r=await env.SUBS.getWithMetadata(m[3]?k+':'+m[3]:k);if(r.value==null)return J({error:'none'},404);
    return new Response('{"meta":'+JSON.stringify(r.metadata||{})+',"data":'+r.value+'}',{headers:jh})}
  if(req.method==='PUT'){
    const t=await req.text();if(t.length>20e6)return J({error:'too big'},413);try{JSON.parse(t)}catch(e){return J({error:'bad json'},400)}
    const score=+q.get('score')||0,dev=String(q.get('dev')||'').slice(0,64),seen=+q.get('seen')||0,force=q.get('force')==='1';
    const old=await env.SUBS.getWithMetadata(k,{type:'stream'}),om=old.metadata;try{if(old.value)await old.value.cancel()}catch(e){}
    if(om&&!force){
      if(om.dev&&om.dev!==dev&&om.at>seen)return J({error:'other',meta:om},409);
      if(score<(om.score||0)-Math.max(3,Math.round((om.score||0)*.05)))return J({error:'less',meta:om},409)}
    const at=Date.now(),day=new Date(at+3*36e5).toISOString().slice(0,10),meta={at,score,dev,day};
    if(om&&om.day&&om.day!==day){const prev=await env.SUBS.get(k);if(prev)await env.SUBS.put(k+':'+om.day,prev,{metadata:om,expirationTtl:31*86400})}
    await env.SUBS.put(k,t,{metadata:meta});
    return J({ok:true,at})}
  return J({error:'method'},405)}

export default {
  async fetch(req, env) {
    const c = cors(env, req), url = new URL(req.url), parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'OPTIONS') return new Response(null, { headers: c });
    if (env.ALLOW_ORIGIN && req.headers.get('origin') && req.headers.get('origin') !== env.ALLOW_ORIGIN) return J({ error: 'Not allowed' }, 403, c);
    { const sv = await cloudSave(req, env, c); if (sv) return sv; }
    const code = parts[1];
    if (!parts[0] || !OK_CODE.test(code || '')) return J({ ok: true, app: 'culture-club' }, 200, c);
    if (parts[0] === 'ai' && req.method === 'GET') return J({ ready: true, v: AI_V, ai: aiReady(env) }, 200, c);
    if (parts[0] === 'ai' && req.method === 'POST') {
      let b; try { b = await req.json(); } catch (e) { return J({ error: 'Bad request' }, 400, c); }
      const prompt = String(b.prompt || '').slice(0, 4000); if (!prompt) return J({ error: 'Empty' }, 400, c);
      if (!(await underCap(env, code))) return J({ error: 'Daily AI limit reached. Try tomorrow.' }, 429, c);
      const why = [], r = await askAI(env, b.prefer, prompt, !!b.only, why); return r ? J({ ...r, v: AI_V }, 200, c) : J({ error: 'Every AI is busy or out of free use right now.', why, v: AI_V }, 503, c);
    }
    if (parts[0] === 'sub' && req.method === 'POST') {
      let b; try { b = await req.json(); } catch (e) { return J({ error: 'Bad request' }, 400, c); }
      if (!b.sub?.endpoint || !b.sub?.keys) return J({ error: 'Bad subscription' }, 400, c);
      await env.SUBS.put('sub:' + code, JSON.stringify({ sub: b.sub, stats: b.stats || {} })); return J({ ok: true }, 200, c);
    }
    if (parts[0] === 'sub' && req.method === 'DELETE') { await env.SUBS.delete('sub:' + code); return J({ ok: true }, 200, c); }
    return J({ error: 'Not found' }, 404, c);
  },
  async scheduled(ev, env) {
    const now = new Date(), { hour, ymd } = riyadhNow(now);
    if (!inSendHours(env, hour)) return;
    const list = await env.SUBS.list({ prefix: 'sub:' });
    for (const k of list.keys) {
      const raw = await env.SUBS.get(k.name); if (!raw) continue; const { sub, stats } = JSON.parse(raw);
      const dayKey = 'sent:' + k.name + ':' + ymd.join('-'); if (await env.SUBS.get(dayKey)) continue; // one coach note a day
      // random time of day: each hour has a 1-in-4 chance among send hours, so notes land at varied times
      if (Math.random() > 0.25 && hour < (+(env.SEND_HOURS || '9-21').split('-')[1])) continue;
      const res = await sendPush(env, sub, { title: 'Culture Club', body: await coachText(env, stats || {}), url: './' });
      if (res.status === 404 || res.status === 410) await env.SUBS.delete(k.name); else if (res.ok) await env.SUBS.put(dayKey, '1', { expirationTtl: 172800 });
    }
  },
};
export { encryptPayload };
