// Service worker do Registro de campo (PWA offline-first): guarda o shell
// da tela no Cache Storage para reabrir sem rede; os registros em si ficam
// no IndexedDB (fila) e sincronizam quando a conexão volta.
const CACHE = "netlens-campo-v1";
const SHELL = [
  "/campo",
  "/campo.html",
  "/campo.js",
  "/style.css",
  "/tema.js",
  "/campo-manifest.json",
  "/icone-campo-192.png",
  "/icone-campo-512.png",
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((chaves) => Promise.all(chaves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const req = evento.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  // Navegação: rede primeiro (atualiza o shell), cache quando offline.
  if (req.mode === "navigate") {
    evento.respondWith(
      fetch(req)
        .then((resp) => {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put("/campo", copia)).catch(() => undefined);
          return resp;
        })
        .catch(() => caches.match("/campo").then((hit) => hit || caches.match("/campo.html"))),
    );
    return;
  }
  // Demais assets: cache primeiro, rede depois (e atualiza o cache).
  evento.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((resp) => {
          if (resp.ok) {
            const copia = resp.clone();
            caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => undefined);
          }
          return resp;
        }),
    ),
  );
});
