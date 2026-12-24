const CACHE = "workout-preview-v6";
const CACHE_PREFIX = "workout-preview-";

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
  "../data/week.json",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      const photosURL = "../images/exercises/manifest.json";
      const motionURL = "./images/exercises/gifs/manifest.json";
      const [photos, motion] = await Promise.all([fetch(photosURL), fetch(motionURL)]);
      const photoMap = photos.ok ? await photos.json() : {};
      const motionMap = motion.ok ? await motion.json() : {};
      const posters = [...new Set(Object.values(motionMap))].map((name) => {
        return "./images/exercises/stills/" + String(name).replace(/\.(mp4|gif)$/, ".jpg");
      });
      const files = [...new Set(Object.values(photoMap))].filter((name) => {
        const file = String(name);
        return !file.endsWith(".gif") && !file.endsWith(".mp4");
      });
      await cache.addAll([
        photosURL,
        motionURL,
        ...posters,
        ...files.map((name) => "../images/exercises/" + name),
      ]);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
          .map((key) => caches.delete(key))
      ))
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
