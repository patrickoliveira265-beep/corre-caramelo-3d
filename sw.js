/*
 * Corre Caramelo 3D: funciona sem internet depois da primeira visita (aplicativo instalado no celular).
 * Página: tenta a rede e, sem ela, usa a cópia guardada. Resto (jogo, motor 3D, fontes, bandeiras,
 * músicas): usa a cópia guardada e, se não houver, baixa e guarda. Os arquivos do próprio jogo são
 * conferidos por trás a cada visita: uma versão publicada chega na visita seguinte.
 * Trocar o número em CACHE joga fora todas as cópias antigas de uma vez.
 */
const CACHE = "corre-caramelo-v8";
const CORE = ["./", "index.html", "assets/app.js", "assets/app.css", "manifest.webmanifest", "icones/icone-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(CORE.map((url) => cache.add(url).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;
  // Ranking (Firebase): sempre direto na rede, nunca cópia guardada.
  if (/(^|\.)googleapis\.com$/.test(url.hostname) && !url.hostname.startsWith("fonts.")) return;
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("index.html"))),
    );
    return;
  }
  // Áudio pedido em pedaços (Range) vai direto à rede: a cópia guardada é a do arquivo inteiro.
  if (req.headers.has("range")) return;
  const save = (res) => {
    if (res.ok || res.type === "opaque") {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
    }
    return res;
  };
  event.respondWith(
    caches.match(req).then((hit) => {
      if (!hit) return fetch(req).then(save);
      // Arquivos do próprio jogo: usa a cópia e, por trás, busca a versão nova para a próxima visita.
      if (url.origin === self.location.origin) event.waitUntil(fetch(req).then(save).catch(() => undefined));
      return hit;
    }),
  );
});
