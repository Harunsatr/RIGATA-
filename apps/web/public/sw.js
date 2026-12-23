const settings = new URL(self.location.href).searchParams;
const positive = (name, fallback) => {
  const value = Number(settings.get(name));
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};
const TTL = positive('ttl', 7 * 24 * 60 * 60000);
const LIMIT = positive('bytes', 16 * 1024 * 1024);
const CACHE = 'rigata-shell-v2-' + TTL + '-' + LIMIT;
const STAMP = '/__rigata_shell_stamp__';
const ASSETS = ['/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];
let staging;

function prepare(page) {
  if (!staging) staging = writeShell(page).catch(() => undefined).finally(() => { staging = undefined; });
  return staging;
}

async function writeShell(page) {
  if (!page.ok) return;
  const html = await page.clone().text();
  const paths = [...new Set([...ASSETS, ...Array.from(html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g), x => x[1])])];
  const cache = await caches.open(CACHE);
  let size = (await page.clone().arrayBuffer()).byteLength;
  const messages = [];
  for (const path of paths) {
    const response = (await cache.match(path)) ?? await fetch(path, { cache:'reload' });
    if (!response.ok) return;
    size += (await response.clone().arrayBuffer()).byteLength;
    if (size > LIMIT) return;
    messages.push([path, response]);
  }
  for (const key of await cache.keys()) {
    const url = new URL(key.url);
    if (url.pathname!=='/' && !paths.includes(url.pathname+url.search)) await cache.delete(key);
  }
  for (const [path,response] of messages) await cache.put(path,response);
  await cache.put('/',page);
  await cache.put(STAMP,new Response(String(Date.now())));
}

async function readShell(path) {
  const cache = await caches.open(CACHE);
  const marker = await cache.match(STAMP);
  const time = Number(marker && await marker.text());
  if (time && Date.now()-time<TTL) return cache.match(path);
  if (!staging) await caches.delete(CACHE);
}

self.addEventListener('install', event => event.waitUntil(
  fetch('/', {cache:'reload'}).then(prepare).catch(()=>undefined).then(()=>self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith('rigata-shell-') && key!==CACHE) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method!=='GET' || url.origin!==self.location.origin || url.pathname.startsWith('/api/')) return;
  if (event.request.mode==='navigate' && url.pathname==='/') {
    const fresh = fetch(event.request);
    event.waitUntil(fresh.then(response=>prepare(response.clone())).catch(()=>undefined));
    event.respondWith(fresh.then(async response=>response.ok ? response : (await readShell('/')) ?? response)
      .catch(async ()=>(await readShell('/')) ?? Response.error()));
  } else if (url.pathname.startsWith('/_next/static/') || ASSETS.includes(url.pathname)) {
    event.respondWith(readShell(event.request).then(cached=>cached ?? fetch(event.request)));
  }
});
