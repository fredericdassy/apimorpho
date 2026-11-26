// ApiMorpho — fonctionnement hors ligne (version installable uniquement).
// Changer VERSION à chaque mise à jour des fichiers : l'ancien cache est alors remplacé.
const VERSION = "apimorpho-1.01-2";   // 2 : découpage des planches
const FICHIERS = ["./", "index.html", "moteur.js", "travailleur.js", "manifest.json",
  "modeles/classifieur.json", "modeles/cadrage.json", "modeles/modele.json",
  "ressources/reperes.jpg", "ressources/icone-180.png", "ressources/icone-192.png", "ressources/icone-512.png",
  "ort/ort.wasm.min.js", "ort/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.wasm"];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    const frais = u => new Request(u, { cache: "reload" });             // pas de copie périmée du navigateur
    await c.addAll(FICHIERS.map(frais));
    const d = await (await fetch(frais("modeles/modele.json"))).json();      // morceaux du réseau de détection
    await c.addAll(d.fichiers.map(f => frais("modeles/" + f)));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== VERSION).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // fichiers de l'appli : d'abord le cache (hors ligne), sinon le réseau
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(c => c || fetch(r)));
  } else if (u.hostname.endsWith("fonts.googleapis.com") || u.hostname.endsWith("fonts.gstatic.com")) {
    // polices : le réseau si possible, sinon la copie gardée
    e.respondWith(caches.open(VERSION).then(c => fetch(r).then(rep => { c.put(r, rep.clone()); return rep; }).catch(() => c.match(r))));
  }
});
