
const CACHE = "gaby-hml-7880b7b6ad26f0ea";
const FILES = ["./agenda/","./painel/","./capa.webp","./catalogo.webp","./","./index.html","./manifest.webmanifest","./icon-192.png","./icon-512.png","./assets/index-C0lLvLk4.js","./assets/browser-BIMgWuMJ.js","./assets/browser-Bfnoe9i8.js","./assets/html2canvas-BW6LSk74.js","./assets/index.es-xE8XXS8C.js","./assets/jspdf.es.min-C38JvEyP.js","./assets/purify.es-BE41VYJF.js","./assets/sha2-BhHzHeyf.js","./assets/cormorant-garamond-latin-wght-italic-C-nL33vl.woff2","./assets/cormorant-garamond-latin-wght-normal-CUoBjw-S.woff2","./assets/great-vibes-latin-400-normal-BAZ173uY.woff","./assets/great-vibes-latin-400-normal-q5-78SH_.woff2","./assets/index-B3sMOwWj.css","./assets/inter-latin-400-normal-C38fXH4l.woff2","./assets/inter-latin-400-normal-CyCys3Eg.woff","./assets/inter-latin-500-normal-BL9OpVg8.woff","./assets/inter-latin-500-normal-Cerq10X2.woff2","./assets/inter-latin-600-normal-CiBQ2DWP.woff","./assets/inter-latin-600-normal-LgqL8muc.woff2","./assets/inter-latin-700-normal-BLAVimhd.woff","./assets/inter-latin-700-normal-Yt3aPRUw.woff2","./assets/manrope-latin-wght-normal-B6Sd7_ZV.woff2"];
self.addEventListener('push', event => event.waitUntil(self.registration.showNotification('Agenda Gaby', {
 body:'Há novidades na central de solicitações.', tag:'agenda-gaby-pedidos', icon:'./icon-192.png'
})));
self.addEventListener('notificationclick', event => {
 event.notification.close();
 event.waitUntil(self.clients.openWindow(new URL('./agenda/',self.registration.scope).href));
});
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener('activate', event => event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('gaby-hml-') && name !== CACHE).map(name => caches.delete(name))))));
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method === 'POST' && request.url === new URL('share-message',self.registration.scope).href) {
    event.respondWith((async () => {
      const data = await request.formData();
      const message = [data.get('title'),data.get('text'),data.get('url')].filter(value => typeof value === 'string' && value.trim()).join('\n').slice(0,5000);
      const target = new URL('./agenda/',self.registration.scope);
      target.hash = new URLSearchParams({mensagem:message}).toString();
      return Response.redirect(target.href,303);
    })());
    return;
  }
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(cache => cache.match(request,{ignoreSearch:true,ignoreVary:true}).then(hit=>hit||cache.match(new URL('index.html',self.registration.scope),{ignoreVary:true})))));
    return;
  }
  if (FILES.some(path => new URL(path, self.registration.scope).href === request.url)) {
    event.respondWith(caches.open(CACHE).then(cache => cache.match(request,{ignoreVary:true})).then(response => response || fetch(request)));
  }
});
