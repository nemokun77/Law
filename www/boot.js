// يشغّل النسخة المرفقة مع التطبيق، أو تحديثاً أحدث نُزِّل سابقاً
(() => {
  const BUILD = 13;
  const FILES = ["app.js", "admin.js", "content-admin.js", "note.js", "library.js", "ai.js"];
  let pack = null;
  try { pack = JSON.parse(localStorage.getItem("ota")); } catch {}
  const bundled = () => {
    window.APP_VERSION = BUILD;
    FILES.forEach((src) => document.body.append(Object.assign(document.createElement("script"), { src, async: false })));
  };
  if (!pack || !(pack.version > BUILD) || !window.Capacitor?.isNativePlatform?.()) return bundled();
  const original = document.body.innerHTML;
  document.head.append(Object.assign(document.createElement("style"), { textContent: pack.css }));
  document.body.innerHTML = pack.body;
  window.APP_VERSION = pack.version;
  let failed = false;
  const watch = () => (failed = true);
  addEventListener("error", watch);
  pack.js.forEach((code) => document.body.append(Object.assign(document.createElement("script"), { textContent: code })));
  removeEventListener("error", watch);
  // تحديث معطوب يُحذف ويعود التطبيق للنسخة الأصلية
  if (failed) {
    localStorage.removeItem("ota");
    localStorage.setItem("ota-bad", JSON.stringify(pack.version));
    location.reload();
  }
})();
