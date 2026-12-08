const CACHE = "workout-shell-v1";

const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./logic.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./data/week.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const url = new URL(req.url);
  const isWeek = url.pathname.endsWith("/data/week.json");
  try {
    const res = await fetch(isWeek ? new Request(url.toString(), { cache: "no-store", credentials: "same-origin" }) : req);
    if (res.ok && res.type === "basic") await cache.put(req, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(req) || (req.mode === "navigate" ? await cache.match("./index.html") : null);
    if (cached) return cached;
    throw err;
  }
}
