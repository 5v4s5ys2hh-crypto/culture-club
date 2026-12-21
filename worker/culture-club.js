// Culture Club Worker. One free Cloudflare Worker: AI (Gemini -> Groq -> Workers AI), push subscriptions, hourly coach note.
// Secrets (Settings -> Variables and Secrets): GEMINI_KEY, GROQ_KEY, VAPID_PRIVATE_JWK. Text: VAPID_PUBLIC, VAPID_SUBJECT, ALLOW_ORIGIN, SEND_HOURS, AI_DAILY.
// Bindings: KV = SUBS, Workers AI = AI. Cron: 0 * * * *
const J = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
const cors = (env, req) => { const o = env.ALLOW_ORIGIN || ''; const ok = !o || req.headers.get('origin') === o; return { 'access-control-allow-origin': ok ? (o || '*') : 'null', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', vary: 'origin' }; };
const OK_CODE = /^[a-f0-9]{24}$/;

/* ---------- AI with fallback ---------- */
async function gemini(env, prompt) {
  if (!env.GEMINI_KEY) throw 0;
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }) });
  if (!r.ok) throw 0; const j = await r.json(); const t = j.candidates?.[0]?.content?.parts?.map(p => p.text).join(''); if (!t) throw 0; return t;
}
async function groq(env, prompt) {
  if (!env.GROQ_KEY) throw 0;
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.GROQ_KEY }, body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages: [{ role: 'user', content: prompt }] }) });
  if (!r.ok) throw 0; const j = await r.json(); const t = j.choices?.[0]?.message?.content; if (!t) throw 0; return t;
}
async function cf(env, prompt) {
  if (!env.AI) throw 0;
  const j = await env.AI.run('@cf/meta/llama-3.1-8b-instruct', { messages: [{ role: 'user', content: prompt }] }); if (!j?.response) throw 0; return j.response;
}
const ENGINES = { gemini, groq, cloudflare: cf };
async function askAI(env, prefer, prompt) {
  const order = [prefer, 'gemini', 'groq', 'cloudflare'].filter((x, i, a) => ENGINES[x] && a.indexOf(x) === i);
  for (const n of order) { try { return { text: await ENGINES[n](env, prompt), ai: n }; } catch (e) {} }
  return null;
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

export default {
  async fetch(req, env) {
    const c = cors(env, req), url = new URL(req.url), parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'OPTIONS') return new Response(null, { headers: c });
    if (env.ALLOW_ORIGIN && req.headers.get('origin') && req.headers.get('origin') !== env.ALLOW_ORIGIN) return J({ error: 'Not allowed' }, 403, c);
    const code = parts[1];
    if (!parts[0] || !OK_CODE.test(code || '')) return J({ ok: true, app: 'culture-club' }, 200, c);
    if (parts[0] === 'ai' && req.method === 'GET') return J({ ready: true, ai: ['gemini', 'groq', 'cloudflare'].filter(n => n === 'gemini' ? env.GEMINI_KEY : n === 'groq' ? env.GROQ_KEY : env.AI) }, 200, c);
    if (parts[0] === 'ai' && req.method === 'POST') {
      let b; try { b = await req.json(); } catch (e) { return J({ error: 'Bad request' }, 400, c); }
      const prompt = String(b.prompt || '').slice(0, 4000); if (!prompt) return J({ error: 'Empty' }, 400, c);
      if (!(await underCap(env, code))) return J({ error: 'Daily AI limit reached. Try tomorrow.' }, 429, c);
      const r = await askAI(env, b.prefer, prompt); return r ? J(r, 200, c) : J({ error: 'Every AI is busy or out of free use right now.' }, 503, c);
    }
    if (parts[0] === 'sub' && req.method === 'POST') {
      let b; try { b = await req.json(); } catch (e) { return J({ error: 'Bad request' }, 400, c); }
      if (!b.sub?.endpoint || !b.sub?.keys) return J({ error: 'Bad subscription' }, 400, c);
      await env.SUBS.put('sub:' + code, JSON.stringify({ sub: b.sub, stats: b.stats || {} })); return J({ ok: true }, 200, c);
    }
    if (parts[0] === 'save' && req.method === 'PUT') {
      const t = await req.text(); if (t.length > 2000000) return J({ error: 'Too big' }, 413, c);
      try { const o = JSON.parse(t); if (o.app !== 'culture-club' || typeof o.data !== 'object') throw 0; } catch (e) { return J({ error: 'Bad save' }, 400, c); }
      await env.SUBS.put('save:' + code, t); return J({ ok: true, at: Date.now() }, 200, c);
    }
    if (parts[0] === 'save' && req.method === 'GET') { const t = await env.SUBS.get('save:' + code); return t ? new Response(t, { status: 200, headers: { 'content-type': 'application/json', ...c } }) : J({ error: 'No cloud save yet' }, 404, c); }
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
