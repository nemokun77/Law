const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const native = window.Capacitor?.isNativePlatform?.() === true;
const firebase = (method) => window.Capacitor.nativePromise("FirebaseAuthentication", method, {});
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const YEARS = ["الأولى", "الثانية", "الثالثة"], TERMS = ["الأول", "الثاني"];
const I = {
  book: "M12 6C9 4 6 4 3 5v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1zM12 6v14",
  note: "M6 3h9l4 4v14H6zM15 3v4h4M9 11h7M9 15h5",
  ai: "M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 15l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z",
  spark: "M12 3l2.200 6.800L21 12l-6.800 2.200L12 21l-2.200-6.800L3 12l6.800-2.200z",
  exam: "M9 4h6v3H9zM9 5H6v16h12V5h-3M9 14l2 2 4-4",
  ask: "M4 5h16v12H10l-5 4v-4H4zM10 9.500a2 2 0 113 1.700c-.7.4-1 .8-1 1.300M12 15h.01",
  sliders: "M4 7h10M18 7h2M4 17h4M12 17h8M16 5v4M10 15v4",
  up: "M12 19V5M6 11l6-6 6 6",
};
$$("[data-i]").forEach((n) => n.insertAdjacentHTML("afterbegin", `<svg viewBox="0 0 24 24"><path d="${I[n.dataset.i]}"/></svg>`));

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const buzz = () => navigator.vibrate?.(8);
let toastTimer;
function toast(text) {
  $("#toast").textContent = text;
  $("#toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 2600);
}
const soon = () => toast("سنبرمج هذه الخاصية في المرحلة القادمة");

let user = null, profile = null, tab = 2;
function show(id) { ["login", "setup", "main", "dev"].forEach((s) => ($("#" + s).hidden = s !== id)); }

function enter(account) {
  user = account;
  profile = store.get("profile:" + user.uid);
  if (profile) return home();
  show("setup");
  buildProfile($("#profile"), { name: user.displayName || "", year: 0, term: 0 }, "حفظ والبدء", home);
}

$("#google").onclick = async () => {
  if (!native) return enter({ uid: "preview", displayName: "" });
  $("#note").textContent = "جارٍ فتح Google...";
  try {
    const result = await firebase("signInWithGoogle");
    $("#note").textContent = "";
    enter(result.user);
  } catch (e) {
    $("#note").textContent = "تعذر الدخول: " + (e.message || e.code);
  }
};
if (!native) $("#note").textContent = "معاينة للتصميم: الدخول هنا تجريبي ولا يتصل بـ Google";

function buildProfile(form, values, action, done) {
  form.replaceChildren();
  const label = el("label", "field", "الاسم");
  const name = el("input", "input");
  Object.assign(name, { value: values.name, required: true, maxLength: 40, placeholder: "اكتب اسمك" });
  label.append(name);
  form.append(label);
  const group = (title, key, items) => {
    form.append(el("label", "field", title));
    const seg = el("div", "seg");
    items.forEach((item, i) => {
      const l = el("label"), r = el("input");
      Object.assign(r, { type: "radio", name: key, value: i, checked: values[key] === i });
      r.onchange = buzz;
      l.append(r, el("span", "", item));
      seg.append(l);
    });
    form.append(seg);
  };
  group("الفرقة", "year", YEARS);
  group("الترم", "term", TERMS);
  form.append(el("button", "solid wide", action));
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!name.value.trim()) return toast("اكتب اسمك أولاً");
    const data = new FormData(form);
    profile = { name: name.value.trim(), year: +data.get("year"), term: +data.get("term") };
    store.set("profile:" + user.uid, profile);
    done();
  };
}

function header() {
  $("#hello").textContent = "أهلاً، " + profile.name;
  $("#level").replaceChildren(el("span", "", "الفرقة " + YEARS[profile.year]), el("span", "", "الترم " + TERMS[profile.term]));
  $("#avatar").textContent = profile.name.trim()[0];
  render();
}
function home() {
  show("main");
  header();
  go(2);
  startSession();
}

function go(next) {
  next = Math.max(0, Math.min(4, next));
  // الترتيب من اليمين إلى اليسار
  $$(".page").forEach((p, i) => {
    p.style.setProperty("--from", i < next ? "48px" : "-48px");
    p.classList.toggle("on", i === next);
  });
  $$("nav button").forEach((b, i) => b.classList.toggle("on", i === next));
  $("#composer").classList.toggle("off", next !== 2);
  tab = next;
  if (next === 3 && profile && user) renderExams(page("exams"));
  $("nav").style.setProperty("--tab", next);
  $("#pill").classList.toggle("hide", next === 2);
}
$$("nav button").forEach((b) => (b.onclick = () => { buzz(); go(+b.dataset.tab); }));

let start = null;
$("#pager").addEventListener("touchstart", (e) => (start = e.target.closest(".chips") ? null : e.touches[0]), { passive: true });
$("#pager").addEventListener("touchend", (e) => {
  if (!start) return;
  const dx = e.changedTouches[0].clientX - start.clientX, dy = e.changedTouches[0].clientY - start.clientY;
  if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) { buzz(); go(tab + (dx > 0 ? 1 : -1)); }
});

function openSheet(...nodes) {
  $("#sheetBody").replaceChildren(...nodes);
  $("#shade").hidden = false;
  $("#sheet").scrollTop = 0;
  $("#sheet").classList.add("open");
  history.pushState({ sheet: true }, "");
}
function hideSheet() { $("#sheet").classList.remove("open"); $("#shade").hidden = true; }
const closeSheet = () => (history.state?.sheet ? history.back() : hideSheet());
addEventListener("popstate", hideSheet);
$("#shade").onclick = closeSheet;
let pull = null;
$(".grab").addEventListener("touchstart", (e) => (pull = e.touches[0].clientY), { passive: true });
$(".grab").addEventListener("touchend", (e) => { if (pull !== null && e.changedTouches[0].clientY - pull > 50) closeSheet(); });
$(".grab").onclick = closeSheet;

const button = (cls, text, onclick) => Object.assign(el("button", cls, text), { type: "button", onclick });

$("#settings").onclick = () => {
  const form = el("form");
  buildProfile(form, profile, "حفظ التغييرات", () => { header(); syncUser(); closeSheet(); toast("تم الحفظ"); });
  const out = button("solid wide ghost", "تسجيل الخروج", async () => {
    if (native) await firebase("signOut").catch(() => {});
    closeSheet();
    show("login");
    $("#note").textContent = "";
  });
  out.style.cssText = "background:#fff;color:#060608";
  const extra = isAdmin ? [button("solid wide", "صفحة المطور", () => { closeSheet(); openDev(); })] : [];
  openSheet(el("h2", "", "الإعدادات"), ...extra, form, out);
};

// الملفات تظهر حسب فرقة الطالب وترمه فقط
const page = (name) => $(`[data-page=${name}]`);
const SECTIONS = {
  books: ["الكتب الدراسية", "كتب"],
  notes: ["المذكرات", "مذكرات"],
  exams: ["الامتحانات", "امتحانات"],
  questions: ["الأسئلة", "أسئلة"],
};
const openFile = (item) => openSheet(el("h2", "", item.title), el("p", "mute", "ملف PDF"),
  button("solid wide", "قراءة", soon), button("solid wide", "تنزيل", soon));

function render() {
  for (const [section, [heading, word]] of Object.entries(SECTIONS)) {
    const box = page(section === "questions" ? "qa" : section);
    const files = (window.CONTENT || []).filter((f) =>
      f.section === section && f.year === profile.year && f.term === profile.term);
    if (section === "exams") { renderExams(box); continue; }
    const top = el("div", "title");
    top.append(el("h2", "", heading), el("span", "mute", files.length ? files.length + " ملف" : ""));
    box.replaceChildren(top);
    if (!files.length) {
      const empty = el("div", "empty");
      empty.append(el("div", "badge", "∅"), el("h3", "", "لا توجد " + word + " بعد"),
        el("p", "mute", `لم تُضف ملفات للفرقة ${YEARS[profile.year]} · الترم ${TERMS[profile.term]}`));
      box.append(empty);
    } else if (section === "books") {
      const shelf = el("div", "books");
      files.forEach((item, i) => {
        const b = button("book", "", () => openFile(item));
        b.style.setProperty("--n", i);
        const cover = el("div", "cover");
        cover.append(el("span", "small", "قانوني"), el("h3", "", item.title), el("span", "small", "PDF"));
        b.append(cover);
        shelf.append(b);
      });
      box.append(shelf);
    } else {
      files.forEach((item, i) => {
        const c = button("card", "", () => openFile(item));
        c.style.setProperty("--n", i);
        const g = el("div", "grow");
        g.append(el("h3", "", item.title), el("p", "mute", "PDF"));
        c.append(el("div", "badge", String(i + 1)), g, el("span", "", "‹"));
        box.append(c);
      });
    }
  }
}

function message(text, who) {
  const m = el("div", "msg " + who, text);
  $("#chat").append(m);
  m.scrollIntoView({ behavior: "smooth", block: "center" });
}
function ask(text) {
  message(text, "me");
  setTimeout(() => message("هذا رد تجريبي. في المرحلة القادمة سأجيبك اعتماداً على كتب التطبيق.", "bot"), 550);
}
$$("[data-ask]").forEach((b) => (b.onclick = () => ask(b.dataset.ask)));
$("#composer").onsubmit = (e) => {
  e.preventDefault();
  const text = $("#ask").value.trim();
  if (text) ask(text);
  $("#ask").value = "";
};

if (native) firebase("getCurrentUser").then((r) => r.user && enter(r.user)).catch(() => {});

// ميل ثلاثي الأبعاد يتبع الإصبع
if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let held = null;
  const release = () => { held?.classList.remove("tilt"); held = null; };
  addEventListener("pointerdown", (e) => {
    held = e.target.closest(".card, .bento button, .hero .orb");
    move(e);
  });
  function move(e) {
    if (!held) return;
    const r = held.getBoundingClientRect();
    held.style.setProperty("--ry", ((e.clientX - r.left) / r.width - 0.5) * 16 + "deg");
    held.style.setProperty("--rx", (0.5 - (e.clientY - r.top) / r.height) * 16 + "deg");
    held.classList.add("tilt");
  }
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
}
