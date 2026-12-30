import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const readAsset=(path:string)=>readFileSync(`dist/${path==='/'?'index.html':path.slice(1).split('?')[0]}`);
const versioned=(path:string)=>`${path}?v=${createHash('sha256').update(readAsset(path)).digest('hex').slice(0,12)}`;
// Os ícones de public/ mantêm o nome no Vite. Uma URL por conteúdo renova também o cache próprio de favicons do navegador.
const iconPaths=['/icon.svg','/icon-192.png','/icon-512.png'];
const publicUrls=new Map(iconPaths.map(path=>[path,versioned(path)]));
const manifest=JSON.parse(readAsset('/manifest.webmanifest').toString());
for(const icon of manifest.icons){const path=icon.src.split('?')[0];if(publicUrls.has(path))icon.src=publicUrls.get(path);}
writeFileSync('dist/manifest.webmanifest',JSON.stringify(manifest));
publicUrls.set('/manifest.webmanifest',versioned('/manifest.webmanifest'));
let html=readAsset('/index.html').toString();
for(const [path,url] of publicUrls){
 const pattern=new RegExp(`href="${path.replaceAll('.','\\.')}(?:\\?v=[a-f0-9]+)?"`,'g');
 html=html.replace(pattern,`href="${url}"`);
}
writeFileSync('dist/index.html',html);
const assets = ['/','/index.html',publicUrls.get('/manifest.webmanifest')!,publicUrls.get('/icon.svg')!,'/logo-independente.svg',publicUrls.get('/icon-192.png')!,publicUrls.get('/icon-512.png')!,...readdirSync('dist/assets').map(name=>`/assets/${name}`)];
const version = createHash('sha256').update(Buffer.concat(assets.map(readAsset))).digest('hex').slice(0,16);
writeFileSync('dist/sw.js', `// Generated public-shell allowlist. No process data or API responses are cached.
const CACHE='sigfacil-shell-${version}';
const ASSETS=${JSON.stringify(assets)};
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('sigfacil-shell-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname==='/dados-config'||url.pathname==='/dados-config/') return;
 const key=url.pathname+url.search;
 if(url.search&&!ASSETS.includes(key))return;
 if(event.request.mode==='navigate'){event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html')));return;}
 if(ASSETS.includes(key))event.respondWith(caches.match(key).then(cached=>cached||fetch(event.request)));
});
`);
console.log(`Service worker: ${assets.length} recursos públicos; cache ${version}`);
