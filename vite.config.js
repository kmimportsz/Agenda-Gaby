import {createHash} from 'node:crypto';
import {defineConfig} from 'vite';

export default defineConfig({
  base:'./',
  build:{target:'safari15'},
  plugins:[{
    name:'agenda-offline',
    generateBundle(_,bundle) {
      const hml=process.env.VITE_STAGE==='supabase';
      const ns=hml?'gaby-hml-':'agenda-gaby-';
      const assets=['./agenda/','./painel/','./capa.webp','./catalogo.webp',...(hml?[]:['./agendar/']),'./','./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png',...Object.keys(bundle).map(file=>'./'+file)];
      const cache=ns+createHash('sha256').update(assets.join('|')).digest('hex').slice(0,16);
      this.emitFile({type:'asset',fileName:'sw.js',source:`
const CACHE = ${JSON.stringify(cache)};
const FILES = ${JSON.stringify(assets)};
self.addEventListener('push', event => event.waitUntil(self.registration.showNotification('Agenda Gaby', {
 body:'Há novidades na central de solicitações.', tag:'agenda-gaby-pedidos', icon:'./icon-192.png'
})));
self.addEventListener('notificationclick', event => {
 event.notification.close();
 event.waitUntil(self.clients.openWindow(new URL('${hml?'./agenda/':'?agenda'}',self.registration.scope).href));
});
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(path=>new Request(new URL(path,self.registration.scope),{cache:"reload"}))))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('${ns}') && name !== CACHE).map(name => caches.delete(name))))));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method === 'POST' && request.url === new URL('share-message',self.registration.scope).href) {
    event.respondWith((async () => {
      const data = await request.formData();
      const message = [data.get('title'),data.get('text'),data.get('url')].filter(value => typeof value === 'string' && value.trim()).join('\\n').slice(0,5000);
      const target = new URL('${hml?'./agenda/':'./'}',self.registration.scope);
      target.hash = new URLSearchParams({mensagem:message}).toString();
      return Response.redirect(target.href,303);
    })());
    return;
  }
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    // Keep offline HTML and its assets in the same version; don't force activation
    // during an active editing session. Never substitute the agenda for another route.
    const fallback=()=>caches.open(CACHE).then(cache=>cache.match(request,{ignoreSearch:true,ignoreVary:true}));
    event.respondWith(fetch(request,{cache:"no-store"}).then(async response=>{
      if(response.ok) return response;
      if(response.status===404||response.status>=500) return (await fallback().catch(()=>null))||response;
      return response;
    },async()=> (await fallback().catch(()=>null))||new Response('Sem conexão. Tente novamente.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})));
    return;
  }
  if (FILES.some(path => new URL(path, self.registration.scope).href === request.url)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request,{ignoreVary:true})).catch(()=>null).then(response => response || fetch(request)));
  }
});
`});
    },
  }],
});
