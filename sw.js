// ApiMorpho — fonctionnement hors ligne (version installable uniquement).
// Changer VERSION à chaque mise à jour des fichiers : l'ancien cache est alors remplacé.
const VERSION = "apimorpho-1.06-4";   // 1.06 : nouveau modèle de points, référence belge, sous-espèce probable, répartition du CI
const FICHIERS = ["./", "index.html", "moteur.js", "travailleur.js", "manifest.json",
  "modeles/classifieur.json", "modeles/cadrage.json", "modeles/modele.json",
  "ressources/reperes.jpg", "ressources/exemple_planche.jpg", "ressources/icone-180.png", "ressources/icone-192.png", "ressources/icone-512.png",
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
  if (u.origin === location.origin && /\.(html|js|json)$|\/$/.test(u.pathname)) {
    // page, scripts et réglages : d'abord le réseau (mise à jour dès l'ouverture), sinon la copie gardée
    const reseau = fetch(r).then(rep => { if (rep.ok) { const copie = rep.clone(); caches.open(VERSION).then(c => c.put(r, copie)); } return rep; });
    const delai = new Promise(ok => setTimeout(ok, 4000)).then(() => caches.match(r, { ignoreSearch: true }));
    e.respondWith(Promise.race([reseau.catch(() => caches.match(r, { ignoreSearch: true })), delai.then(c => c || reseau)]));
  } else if (u.origin === location.origin) {
    // gros fichiers (réseau de points, moteur, images) : d'abord le cache, sinon le réseau
    e.respondWith(caches.match(r, { ignoreSearch: true }).then(c => c || fetch(r)));
  } else if (u.hostname.endsWith("fonts.googleapis.com") || u.hostname.endsWith("fonts.gstatic.com")) {
    // polices : le réseau si possible, sinon la copie gardée
    e.respondWith(caches.open(VERSION).then(c => fetch(r).then(rep => { c.put(r, rep.clone()); return rep; }).catch(() => c.match(r))));
  }
});
