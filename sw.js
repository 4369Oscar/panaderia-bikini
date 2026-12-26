/* Service worker de la tienda: con conexión manda siempre la página publicada; sin conexión (o si tarda
   más de WAIT) abre la última copia guardada en el móvil. La lista de fotos y archivos a guardar sale de la
   propia página, así que no hay que tocar este archivo al cambiar productos o fotos. */
const CACHE = 'bikini-tienda-4', WAIT = 4000;
const ROOT = new URL('./', self.location).href;
const FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const isPage = u => u.origin + u.pathname === ROOT || u.origin + u.pathname === ROOT + 'index.html';
const match = async k => (await caches.open(CACHE)).match(k, {ignoreVary: true});

self.addEventListener('install', e => {
  // Activate only after a real page and required scripts have been cached.
  e.waitUntil((async () => { const r = await freshPage(); if (!r.saved) throw new Error('Página no disponible'); await saveAssets(r.saved); const c=await caches.open(CACHE); for (const k of ['js/qrcode.js','js/jspdf.umd.min.js','js/jsqr.js','manifest.webmanifest']) { const u=new URL(k,ROOT).href, res=await fetch(u,{cache:'no-cache'}); if(!res.ok) throw new Error('Recurso requerido: '+k); await c.put(u,res); } await self.skipWaiting(); })());
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('bikini-tienda-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

/* Pide la página al servidor y la guarda. Una página ajena (p. ej. el acceso a una wifi pública) no se guarda.
   «saved» es el texto guardado, o null. */
async function freshPage(req) {
  const res = await fetch(req || ROOT, {cache: 'no-cache'});
  let saved = null;
  if (res.ok && !res.redirected && res.type === 'basic') {
    const text = await res.clone().text();
    if (text.includes('<script id="state"') && text.includes('</html>')) {
      saved = text;
      try {
        await (await caches.open(CACHE)).put(ROOT, new Response(text, {headers: {'Content-Type': 'text/html; charset=utf-8', 'X-Saved': String(Date.now())}}));
      } catch (_) {}
    }
  }
  return {res, saved};
}

/* La copia guardada lleva su fecha y su huella en <html>, para que la página avise y busque precios nuevos. */
async function savedPage() {
  const r = await match(ROOT);
  if (!r) return null;
  const orig = await r.text();
  const ver = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(orig)))].map(v => v.toString(16).padStart(2, '0')).join('');
  const text = orig.replace('<html', '<html data-saved="' + r.headers.get('X-Saved') + '" data-ver="' + ver + '"');
  return new Response(text, {headers: {'Content-Type': 'text/html; charset=utf-8'}});
}

async function openPage(e) {
  const net = freshPage(e.request);
  e.waitUntil(net.then(r => saveAssets(r.saved)).catch(() => {}));
  const slow = new Promise(r => setTimeout(r, WAIT, null));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first && first.res.status < 500) return first.res;
  return (await savedPage()) || (await net).res;
}

/* Guarda lo que falta de lo que usa la página y borra lo que ya no usa. */
async function saveAssets(text) {
  if (!text) return;
  const c = await caches.open(CACHE), want = new Set([ROOT]);
  for (const m of text.matchAll(/["'(]((?:img|icons|js)\/[\w./-]+\.(?:jpg|png|svg|webp|js))["')]/g)) want.add(new URL(m[1], ROOT).href);
  want.add(new URL('manifest.webmanifest', ROOT).href);
  const get = async u => {
    want.add(u);
    const old = await c.match(u, {ignoreVary: true});
    if (old) return old;
    const r = await fetch(u);
    if (r.ok) await c.put(u, r.clone());
    return r;
  };
  let whole = true;
  await Promise.all([...want].filter(u => u !== ROOT).map(u => get(u).catch(() => {})));
  for (const m of text.matchAll(/href="(https:\/\/fonts\.googleapis\.com\/css2[^"]+)"/g)) {
    try {
      const css = await (await get(m[1].replace(/&amp;/g, '&'))).text();
      const latin = [...css.matchAll(/\/\* latin \*\/[^}]*?url\((https:[^)]+)\)/g)].map(x => x[1]);
      await Promise.all(latin.map(get));
    } catch (_) { whole = false; }
  }
  if (whole) for (const k of await c.keys()) if (!want.has(k.url)) await c.delete(k);
}

async function asset(e, u) {
  const old = await match(e.request.url);
  const critical = u.origin === self.location.origin && (u.pathname.endsWith('.js') || u.pathname.endsWith('manifest.webmanifest'));
  if (critical) {
    /* Con conexión manda el servidor; si falla o tarda más de WAIT, se usa la copia guardada. */
    const net = fetch(e.request.url, {cache: 'no-cache'}).then(async r => { if (r.ok) await (await caches.open(CACHE)).put(e.request.url, r.clone()); return r; });
    if (!old) return net;
    e.waitUntil(net.catch(() => {}));
    const r = await Promise.race([net.catch(() => null), new Promise(f => setTimeout(f, WAIT, null))]);
    return r && r.ok ? r : old;
  }
  if (!old) return fetch(e.request);
  /* Se enseña la copia guardada y se pide la del servidor para la próxima vez, fotos .jpg incluidas: así una
     foto cambiada con el mismo nombre también se renueva sola. */
  if (u.origin === self.location.origin)
    e.waitUntil(fetch(e.request.url, {cache: 'no-cache'}).then(async r => { if (r.ok) await (await caches.open(CACHE)).put(e.request.url, r); }).catch(() => {}));
  return old;
}

self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET') return;
  if (isPage(u)) {
    if (req.mode === 'navigate') e.respondWith(openPage(e));
    else e.respondWith(freshPage(req).then(r => { e.waitUntil(saveAssets(r.saved).catch(() => {})); return r.res; }));
  } else if (req.mode === 'navigate') {
    e.respondWith(fetch(req, {cache: 'no-cache'}).catch(() => fetch(req)));
  } else if (!req.headers.has('range') && (FONTS.test(req.url) || (req.url.startsWith(ROOT) && /^(img|icons|js)\/|^manifest/.test(req.url.slice(ROOT.length))))) {
    e.respondWith(asset(e, u));
  }
});
