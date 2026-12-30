// Atelier 3D hors ligne : la page, le lecteur de fichiers et three.js restent disponibles sans connexion.
const CACHE = "atelier-3d-v42";
const FILES = [
  "./", "./index.html", "./manifest.webmanifest", "./parser.js", "./formats.js", "./cut.js", "./sculpt.js", "./parts.js", "./supports.js",
  "./hollow.js", "./loopcut.js", "./weld.js", "./fit.js", "./lib/cdt.js", "./lib/manifold.js", "./lib/manifold.wasm",
  "./fonts/inter.woff2", "./lib/three.module.js", "./lib/OrbitControls.js", "./lib/TransformControls.js", "./lib/fflate.module.js", "./lib/earcut.js",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon.png", "./icons/favicon-32.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("atelier-3d-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("./index.html")))
  );
});
