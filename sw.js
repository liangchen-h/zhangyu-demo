/* 帐语的 Service Worker —— 只做两件事：让 App 能"装到桌面"，以及断网时还能打开。
 *
 * 为什么要有它：
 * 1) 安卓 / 桌面「安装应用」的前提是页面有 SW。没有 SW，Chrome 只会给
 *    "添加到主屏幕"（一个书签快捷方式），有 SW 才会变成独立窗口的 App。
 * 2) 后端在本机 8000 端口。后端没起来的时候，至少让壳子能打开，
 *    而不是浏览器那句"无法访问此网站"。
 *
 * 缓存策略只有两条，不做花活：
 * - 导航请求（打开页面）：network first —— 开发时改了代码要能立刻看到，
 *   断网时才退到缓存
 * - 静态资源（js/css/png）：cache first —— 文件名带 hash，内容变了文件名就变，
 *   不存在"缓存了旧版本"
 *
 * 后端的 /api 之类请求一律不碰：账目数据必须实时，缓存一份旧的比没有更糟。
 */

const CACHE = "zhangyu-shell-v1";
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/favicon-32.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // 只接管自己的静态资源。后端（8000 端口）和别的域一概放过
  if (url.origin !== self.location.origin) return;
  if (url.port === "8000" || url.pathname.startsWith("/api/")) return;

  // 打开页面：先走网络，拿到新的就用新的；断网才吃缓存
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html").then((hit) => hit || caches.match("/")))
    );
    return;
  }

  // 静态资源：缓存优先
  e.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
