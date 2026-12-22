const cacheName='droptier-v2'
const files=['/','/style.css','/app.js','/app.webmanifest','/icon.png','/small.png']
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files)).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url)
 if(u.origin===location.origin&&files.includes(u.pathname))e.respondWith(fetch(e.request).then(async r=>{
 if(r.ok)await (await caches.open(cacheName)).put(e.request,r.clone())
 return r
 }).catch(()=>caches.match(e.request)))
})
