const prefix = "nova-web-shell-";
const cacheName = prefix + "__NOVA_BUILD__";
const files = new Set(/* NOVA_ASSETS */ []);

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...files].map(path => new Request(new URL(path, self.location.origin), {
      credentials: "omit", cache: "reload", redirect: "error",
    })));
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      request.headers.has("Authorization") || url.search) return;
  if (files.has(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(url.pathname)) || fetch(request)));
  } else if (request.mode === "navigate" &&
      /^\/(?:|auth|playlists(?:\/[\w-]+)?|saved|import|settings|history|downloads|profile|people|admin|u\/[\w-]+)\/?$/.test(url.pathname)) {
    event.respondWith(fetch(request).catch(async () =>
      (await (await caches.open(cacheName)).match("/nova-shell.html")) || Response.error()));
  }
});
