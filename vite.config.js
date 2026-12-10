import {createHash} from 'node:crypto';
import {defineConfig} from 'vite';

export default defineConfig({
  base:'./',
  plugins:[{
    name:'agenda-offline',
    generateBundle(_,bundle) {
      const assets=['./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',...Object.keys(bundle).map(file=>'./'+file)];
      const cache='agenda-gaby-'+createHash('sha256').update(assets.join('|')).digest('hex').slice(0,16);
      this.emitFile({type:'asset',fileName:'sw.js',source:`
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(assets)};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('agenda-gaby-') && name !== CACHE).map(name => caches.delete(name))))));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(new URL('index.html',self.registration.scope),{ignoreVary:true}))));
    return;
  }
  if (FILES.some(path => new URL(path, self.registration.scope).href === request.url)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request,{ignoreVary:true})).then(response => response || fetch(request)));
  }
});
`});
    },
  }],
});
