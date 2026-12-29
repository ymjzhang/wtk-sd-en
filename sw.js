// Service worker. Cache-first offline play. Relative paths keep the app
// working under a GitHub Pages subpath such as username.github.io/sanguosha-pwa/.
const CACHE = "sanguosha-v78";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./src/bundle.js",
  "./src/rules.js",
  "./src/data.js",
  "./src/engine.js",
  "./src/ai.js",
  "./src/history.js",
  "./src/autolabel.js",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/start-art.webp",
  "./assets/table-background.webp",
  "./assets/table-background-light.webp",
  "./assets/generals/cao-cao.webp",
  "./assets/generals/da-qiao.webp",
  "./assets/generals/diao-chan.webp",
  "./assets/generals/gan-ning.webp",
  "./assets/generals/gongsun-zan.webp",
  "./assets/generals/guan-yu.webp",
  "./assets/generals/guo-jia.webp",
  "./assets/generals/hua-tuo.webp",
  "./assets/generals/hua-xiong.webp",
  "./assets/generals/huang-gai.webp",
  "./assets/generals/huang-yueying.webp",
  "./assets/generals/lady-gan.webp",
  "./assets/generals/liu-bei.webp",
  "./assets/generals/lu-xun.webp",
  "./assets/generals/lv-bu.webp",
  "./assets/generals/lv-meng.webp",
  "./assets/generals/ma-chao.webp",
  "./assets/generals/pan-feng.webp",
  "./assets/generals/sima-yi.webp",
  "./assets/generals/sun-quan.webp",
  "./assets/generals/sun-shangxiang.webp",
  "./assets/generals/xiahou-dun.webp",
  "./assets/generals/yue-jin.webp",
  "./assets/generals/zhang-fei.webp",
  "./assets/generals/zhang-liao.webp",
  "./assets/generals/zhao-yun.webp",
  "./assets/generals/zhen-ji.webp",
  "./assets/generals/zhou-yu.webp",
  "./assets/generals/zhuge-liang.webp",
  "./assets/generals/xu-chu.webp",
  "./assets/cards/acedia.webp",
  "./assets/cards/attack.webp",
  "./assets/cards/barbarian-invasion.webp",
  "./assets/cards/blue-steel-sword.webp",
  "./assets/cards/borrowed-sword.webp",
  "./assets/cards/bumper-harvest.webp",
  "./assets/cards/burning-bridges.webp",
  "./assets/cards/da-wan.webp",
  "./assets/cards/di-lu.webp",
  "./assets/cards/dodge.webp",
  "./assets/cards/duel.webp",
  "./assets/cards/eight-trigrams-formation.webp",
  "./assets/cards/frost-sword.webp",
  "./assets/cards/green-dragon-blade.webp",
  "./assets/cards/jue-ying.webp",
  "./assets/cards/kirin-bow.webp",
  "./assets/cards/lightning-hoof.webp",
  "./assets/cards/lightning.webp",
  "./assets/cards/negation.webp",
  "./assets/cards/nio-shield.webp",
  "./assets/cards/peach-garden.webp",
  "./assets/cards/peach.webp",
  "./assets/cards/raining-arrows.webp",
  "./assets/cards/red-hare.webp",
  "./assets/cards/rock-cleaving-axe.webp",
  "./assets/cards/serpent-spear.webp",
  "./assets/cards/sky-piercing-halberd.webp",
  "./assets/cards/something-from-nothing.webp",
  "./assets/cards/steal.webp",
  "./assets/cards/yin-yang-swords.webp",
  "./assets/cards/zhuge-crossbow.webp",
  "./assets/cards/zi-xing.webp",
  "./assets/roles/monarch.webp",
  "./assets/roles/minister.webp",
  "./assets/roles/rebel.webp",
  "./assets/roles/turncoat.webp",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(ASSETS.map((asset) => cache.add(asset))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((response) => {
        if (response.ok && new URL(event.request.url).origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      }).catch(() => {
        if (event.request.mode === "navigate") return caches.match("./index.html");
        return Response.error();
      });
    })
  );
});
