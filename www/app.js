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
function show(id) { ["login", "setup", "main"].forEach((s) => ($("#" + s).hidden = s !== id)); }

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
}
function home() {
  show("main");
  header();
  go(2);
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
  buildProfile(form, profile, "حفظ التغييرات", () => { header(); closeSheet(); toast("تم الحفظ"); });
  const out = button("solid wide ghost", "تسجيل الخروج", async () => {
    if (native) await firebase("signOut").catch(() => {});
    closeSheet();
    show("login");
    $("#note").textContent = "";
  });
  out.style.cssText = "background:#fff;color:#060608";
  openSheet(el("h2", "", "الإعدادات"), form, out);
};

// محتوى توضيحي للتصميم فقط
function title(page, text, note) {
  const t = el("div", "title");
  t.append(el("h2", "", text), el("span", "mute", note));
  page.append(t);
}
function card(page, n, badge, head, sub, onclick) {
  const c = button("card", "", onclick);
  c.style.setProperty("--n", n);
  const g = el("div", "grow");
  g.append(el("h3", "", head), el("p", "mute", sub));
  c.append(el("div", "badge", badge), g, el("span", "", "‹"));
  page.append(c);
}
function chips(page, items) {
  const row = el("div", "chips");
  items.forEach((item, i) => row.append(button(i ? "" : "on", item, (e) => {
    [...row.children].forEach((c) => c.classList.toggle("on", c === e.currentTarget));
    buzz();
  })));
  page.append(row);
}
const page = (name) => $(`[data-page=${name}]`);

const books = page("books");
title(books, "الكتب الدراسية", "أمثلة للتصميم");
chips(books, ["الكل", "تقرأ الآن", "المحفوظة"]);
const shelf = el("div", "books");
["المادة الأولى", "المادة الثانية", "المادة الثالثة", "المادة الرابعة"].forEach((name, i) => {
  const b = button("book", "", () => openSheet(el("h2", "", name), el("p", "mute", "كتاب تجريبي"),
    button("solid wide", "قراءة", soon), button("wide ghost", "تنزيل", soon)));
  b.style.setProperty("--n", i);
  const cover = el("div", "cover");
  cover.append(el("span", "small", "قانوني"), el("h2", "", "كتاب " + (i + 1)), el("span", "small", "PDF"));
  b.append(cover, el("h3", "", name));
  shelf.append(b);
});
books.append(shelf);

const notes = page("notes");
title(notes, "المذكرات", "أمثلة للتصميم");
chips(notes, ["الكل", "ملخصات", "مراجعات نهائية"]);
["ملخص الفصل الأول", "مراجعة منتصف الترم", "خرائط ذهنية"].forEach((n, i) =>
  card(notes, i, "0" + (i + 1), n, "مذكرة تجريبية · PDF", soon));

const exams = page("exams");
title(exams, "الامتحانات", "أمثلة للتصميم");
const stat = el("div", "card dark");
const ring = el("div", "ring");
ring.append(el("span", "", "0%"));
const sg = el("div", "grow");
sg.append(el("h3", "", "مستوى تقدمك"), el("p", "mute", "ابدأ أول امتحان ليظهر تقدمك"));
stat.append(ring, sg);
exams.append(stat);
function question() {
  const options = ["الاختيار الأول", "الاختيار الثاني", "الاختيار الثالث"].map((o) =>
    button("option", o, (e) => { options.forEach((x) => x.classList.toggle("on", x === e.currentTarget)); buzz(); }));
  openSheet(el("p", "kicker", "سؤال 1 من 1"), el("h2", "", "نص السؤال يظهر هنا"), ...options,
    button("solid wide", "تأكيد الإجابة", () => { closeSheet(); soon(); }));
}
["امتحان تجريبي 1", "امتحان تجريبي 2", "امتحان شامل"].forEach((n, i) =>
  card(exams, i + 1, "✓", n, "اضغط لمعاينة شكل السؤال", question));

const qa = page("qa");
title(qa, "الأسئلة", "أمثلة للتصميم");
chips(qa, ["الأكثر تكراراً", "امتحانات سابقة", "المحفوظة"]);
["سؤال مقالي", "سؤال قارن بين", "سؤال علّل"].forEach((n, i) =>
  card(qa, i, "؟", n, "اضغط لعرض نموذج الإجابة", () =>
    openSheet(el("h2", "", n), el("p", "mute", "هنا تظهر الإجابة النموذجية من كتب التطبيق."))));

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
