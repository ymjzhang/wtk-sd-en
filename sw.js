// Service worker. Cache-first offline play. Relative paths keep the app
// working under a GitHub Pages subpath such as username.github.io/sanguosha-pwa/.
const CACHE = "sanguosha-v103";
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
  "./assets/generals/cai-wenji.webp",
  "./assets/generals/cao-pi.webp",
  "./assets/generals/cao-ren.webp",
  "./assets/generals/deng-ai.webp",
  "./assets/generals/dian-wei.webp",
  "./assets/generals/dong-zhuo.webp",
  "./assets/generals/huang-zhong.webp",
  "./assets/generals/jia-xu.webp",
  "./assets/generals/jiang-wei.webp",
  "./assets/generals/liu-shan.webp",
  "./assets/generals/lu-su.webp",
  "./assets/generals/meng-huo.webp",
  "./assets/generals/pang-de.webp",
  "./assets/generals/pang-tong.webp",
  "./assets/generals/sun-ce.webp",
  "./assets/generals/sun-jian.webp",
  "./assets/generals/taishi-ci.webp",
  "./assets/generals/wei-yan.webp",
  "./assets/generals/wolong-zhuge.webp",
  "./assets/generals/xiahou-yuan.webp",
  "./assets/generals/xiao-qiao.webp",
  "./assets/generals/xu-huang.webp",
  "./assets/generals/xun-yu.webp",
  "./assets/generals/yan-liang-wen-chou.webp",
  "./assets/generals/yu-ji.webp",
  "./assets/generals/yuan-shao.webp",
  "./assets/generals/zhang-he.webp",
  "./assets/generals/zhang-jiao.webp",
  "./assets/generals/zhang-zhao-zhang-hong.webp",
  "./assets/generals/zhou-tai.webp",
  "./assets/generals/zhu-rong.webp",
  "./assets/cards/feathered-fan.webp",
  "./assets/cards/fire-attack.webp",
  "./assets/cards/flame-tactic.webp",
  "./assets/cards/guding-blade.webp",
  "./assets/cards/hua-liu.webp",
  "./assets/cards/iron-chains.webp",
  "./assets/cards/rattan-armor.webp",
  "./assets/cards/silver-lion-helmet.webp",
  "./assets/cards/starvation.webp",
  "./assets/cards/thunder-attack.webp",
  "./assets/cards/wine.webp",
  "./assets/roles/monarch.webp",
  "./assets/roles/minister.webp",
  "./assets/roles/rebel.webp",
  "./assets/roles/turncoat.webp",
  "./assets/effects/chain.webp",
  "./assets/effects/flame.webp",
  "./assets/effects/thunderbolt.webp",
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
