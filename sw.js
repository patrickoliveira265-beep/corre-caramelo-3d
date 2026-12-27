/*
 * Corre Caramelo 3D: funciona sem internet depois da primeira visita (aplicativo instalado no celular).
 * Página: tenta a rede e, sem ela, usa a cópia guardada. Resto (jogo, motor 3D, fontes, bandeiras,
 * músicas): usa a cópia guardada e, se não houver, baixa e guarda. Os arquivos do próprio jogo são
 * conferidos por trás a cada visita: uma versão publicada chega na visita seguinte.
 * Trocar o número em CACHE joga fora todas as cópias antigas de uma vez.
 */
const CACHE = "corre-caramelo-v40";
/** O motor 3D fica à parte: não se perde quando a versão do jogo muda. Mesmos endereços do index.html. */
const MOTOR = "corre-caramelo-motor-8.56.2";
const ENGINE = [
  new URL("motor/8.56.2/babylon.js", self.location.href).href,
  "https://cdnjs.cloudflare.com/ajax/libs/babylonjs/8.56.2/babylon.js",
  "https://cdn.jsdelivr.net/npm/babylonjs@8.56.2/babylon.js",
];
const CORE = ["./", "index.html", "assets/app.js", "assets/app.css", "manifest.webmanifest", "icones/icone-192.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        // Vindo de uma versão antiga, o motor 3D estava junto com o jogo: passa para o lugar dele antes de apagar.
        for (const url of ENGINE) {
          const hit = await caches.match(url).catch(() => undefined);
          if (hit) await caches.open(MOTOR).then((c) => c.put(url, hit)).catch(() => undefined);
        }
        return keys;
      })
      // Só as cópias deste jogo: outros jogos do mesmo endereço guardam as deles.
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("corre-caramelo-") && k !== CACHE && k !== MOTOR).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** O motor 3D já guardado, venha de que endereço tiver vindo: quem já jogava não baixa outro. */
async function motorGuardado() {
  for (const url of ENGINE) {
    const hit = await caches.match(url).catch(() => undefined);
    if (hit) return hit;
  }
  return undefined;
}

/** Guarda o motor 3D e as bandeiras, poucas por vez, para o jogo abrir e perguntar tudo sem internet. */
async function keepForLater(files) {
  if (!(await motorGuardado())) {
    for (const url of ENGINE) {
      const res = await fetch(url, { mode: "cors" }).catch(() => null);
      if (!res || !res.ok) continue;
      await (await caches.open(MOTOR)).put(url, res);
      break;
    }
  }
  const cache = await caches.open(CACHE);
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(
      files.slice(i, i + 6).map(async (url) => {
        if (await cache.match(url)) return;
        const res = await fetch(url).catch(() => null);
        if (res && res.ok) await cache.put(url, res);
      }),
    );
  }
}

/** A página avisa quando o jogo já abriu (assim o download não atrasa a abertura). */
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.tipo !== "guardar" || !Array.isArray(data.arquivos)) return;
  event.waitUntil(keepForLater(data.arquivos).catch(() => undefined));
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
          // Página de erro passageira do servidor não vira a cópia de usar sem internet.
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
          }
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
      caches.open(ENGINE.includes(req.url) ? MOTOR : CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
    }
    return res;
  };
  if (ENGINE.includes(req.url)) {
    event.respondWith(motorGuardado().then((hit) => hit || fetch(req).then(save)));
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) => {
      if (!hit) return fetch(req).then(save);
      // Arquivos do próprio jogo: usa a cópia e, por trás, busca a versão nova para a próxima visita.
      if (url.origin === self.location.origin) event.waitUntil(fetch(req, { cache: "no-cache" }).then(save).catch(() => undefined));
      return hit;
    }),
  );
});
