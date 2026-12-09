const CACHE = "workout-v15";

const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./logic.js",
  "./speech.js",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/apple-touch-icon.png",
  "./data/week.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      const manifestURL = "./images/exercises/manifest.json";
      const response = await fetch(manifestURL);
      const map = await response.json();
      const files = [...new Set(Object.values(map))].filter((name) => !String(name).endsWith(".gif"));
      await cache.addAll([manifestURL, ...files.map((name) => "./images/exercises/" + name)]);
    }).then(() => self.skipWaiting())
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
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isWeekData(url) || isAppDocument(url, request)) {
    event.respondWith(networkFirst(request));
    return;
  }
  event.respondWith(cacheFirst(request));
});

function isWeekData(url) {
  return url.pathname.endsWith("/data/week.json");
}

function isAppDocument(url, request) {
  if (request.mode === "navigate") return true;
  return url.pathname.endsWith("/index.html") || url.pathname.endsWith("/");
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const url = new URL(request.url);
  const networkRequest = isWeekData(url)
    ? new Request(url.toString(), { cache: "no-store", credentials: "same-origin" })
    : request;
  try {
    const response = await fetch(networkRequest);
    if (response.ok && response.type === "basic" && !response.redirected) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request)
      || (request.mode === "navigate" ? await cache.match("./index.html") || await cache.match("./") : null);
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === "basic" && !response.redirected) {
    await cache.put(request, response.clone());
  }
  return response;
}
