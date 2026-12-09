import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const assets = ['/','/index.html','/manifest.webmanifest','/icon.svg','/logo-independente.svg','/icon-192.png','/icon-512.png',...readdirSync('dist/assets').map(name=>`/assets/${name}`)];
const version = createHash('sha256').update(assets.map(path=>readFileSync(`dist/${path==='/'?'index.html':path.slice(1)}`)).reduce((a,b)=>Buffer.concat([a,b]))).digest('hex').slice(0,16);
writeFileSync('dist/sw.js', `// Generated public-shell allowlist. No process data or API responses are cached.
const CACHE='sigfacil-shell-${version}';
const ASSETS=${JSON.stringify(assets)};
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('sigfacil-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.search) return;
 if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html')));return;}
 if(ASSETS.includes(url.pathname))event.respondWith(caches.match(url.pathname).then(cached=>cached||fetch(event.request)));
});
`);
console.log(`Service worker: ${assets.length} recursos públicos; cache ${version}`);
