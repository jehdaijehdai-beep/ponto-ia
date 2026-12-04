/* Ponto.IA — service worker: recebe notificações push e abre o painel ao tocar.
   Também guarda a tela do tablet (/quiosque) e os arquivos dela para abrir sem internet.
   SOMENTE o quiosque: páginas do painel e do Meu ponto nunca são guardadas (dados pessoais). */

const CACHE_QUIOSQUE = "pia-quiosque-v1";

self.addEventListener("message", (event) => {
  const msg = event.data || {};
  if (msg.tipo !== "guardar-quiosque" || !Array.isArray(msg.arquivos)) return;
  const arquivos = msg.arquivos.filter((u) => typeof u === "string" && u.startsWith(self.location.origin + "/_next/static/"));
  event.waitUntil(
    caches.open(CACHE_QUIOSQUE).then(async (cache) => {
      // A própria tela (na primeira abertura ela veio antes do service worker existir).
      await cache.add("/quiosque").catch(() => undefined);
      await Promise.all(arquivos.map((u) => cache.match(u).then((achou) => achou || cache.add(u).catch(() => undefined))));
      // Remove arquivos de versões antigas do app (fica só o que a versão atual usa).
      const manter = new Set(arquivos);
      for (const req of await cache.keys()) {
        if (req.url.includes("/_next/static/") && !manter.has(req.url)) await cache.delete(req);
      }
    }),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Tela do tablet: tenta a internet; sem internet, abre a última versão guardada.
  if (req.mode === "navigate" && url.pathname === "/quiosque") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            event.waitUntil(caches.open(CACHE_QUIOSQUE).then((c) => c.put("/quiosque", copia)));
          }
          return res;
        })
        .catch(() => caches.open(CACHE_QUIOSQUE).then((c) => c.match("/quiosque")).then((r) => r || Response.error())),
    );
    return;
  }

  // Arquivos do app (nomes com versão, nunca mudam): só responde do cache se já estiverem guardados para o quiosque.
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(caches.open(CACHE_QUIOSQUE).then((c) => c.match(req)).then((achou) => achou || fetch(req)));
  }
});

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let dados = {};
  try {
    dados = event.data ? event.data.json() : {};
  } catch {
    dados = { titulo: "Ponto.IA", corpo: event.data ? event.data.text() : "" };
  }
  const titulo = dados.titulo || "Ponto.IA";
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: dados.corpo || "",
      icon: "/icone-192.png",
      badge: "/icone-192.png",
      tag: dados.tag || undefined,
      renotify: !!dados.tag,
      lang: "pt-BR",
      data: { url: typeof dados.url === "string" && dados.url.startsWith("/") ? dados.url : "/painel" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destino = new URL(event.notification.data?.url || "/painel", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      for (const j of janelas) {
        if (j.url.startsWith(self.location.origin) && "focus" in j) {
          j.navigate(destino);
          return j.focus();
        }
      }
      return self.clients.openWindow(destino);
    }),
  );
});
