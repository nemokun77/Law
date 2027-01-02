// الامتحانات (Firestore) وصفحة المطور. الصلاحيات تحميها قواعد Firestore وليس هذا الملف.
const memory = new Map(); // للمعاينة فقط
const fs = (method, options) => window.Capacitor.nativePromise("FirebaseFirestore", method, options);
const db = native ? {
  get: async (reference) => (await fs("getDocument", { reference })).snapshot.data,
  list: async (reference) => (await fs("getCollection", { reference })).snapshots.map((s) => ({ id: s.id, ...s.data })),
  set: (reference, data) => fs("setDocument", { reference, data }),
  del: (reference) => fs("deleteDocument", { reference }),
} : {
  get: async (path) => memory.get(path) || null,
  list: async (path) => [...memory].filter(([k]) => k.startsWith(path + "/") && !k.slice(path.length + 1).includes("/")).map(([k, v]) => ({ id: k.split("/").pop(), ...v })),
  set: async (path, data) => void memory.set(path, data),
  del: async (path) => void memory.delete(path),
};

let isAdmin = false, sessionUid = null;
let devSection = "exams";
const examsPath = (year, term, section = devSection) => `levels/y${year + 1}-t${term + 1}/${section}`;
const emailKey = () => (user.email || "").toLowerCase();

// سجل الدخول وآخر النشاط يظهر في صفحة المطور
let account = null;
function syncUser() {
  if (!account) return;
  Object.assign(account, { name: profile.name, email: emailKey(), year: profile.year, term: profile.term, photo: profile.photo || "", lastSeen: Date.now() });
  db.set("users/" + user.uid, account).catch(() => {});
}
function track(text) {
  if (!account) return;
  account.recent = [{ text, at: Date.now() }, ...(account.recent || [])].slice(0, 15);
  syncUser();
}

async function startSession() {
  if (sessionUid === user.uid) return;
  sessionUid = user.uid;
  isAdmin = false;
  if (!native) { user.email = "preview@example.com"; }
  try {
    const ban = await db.get("blocked/" + emailKey());
    if (ban) {
      if (native) await firebase("signOut").catch(() => {});
      sessionUid = null;
      show("login");
      $("#note").textContent = "تم حظر هذا الحساب." + (ban.reason ? " السبب: " + ban.reason : " تواصل مع مسؤول التطبيق.");
      return;
    }
  } catch {}
  const old = (await db.get("users/" + user.uid).catch(() => null)) || {};
  account = { firstSeen: Date.now(), ...old, visits: (old.visits || 0) + 1 };
  track("دخل التطبيق");
  // لا يقرأ هذا المستند إلا حساب المشرف حسب قواعد Firestore
  isAdmin = !native || (await db.get("admin/check").then(() => true, () => false));
  updateFab();
  render();
  loadNews();
  loadUsage();
  checkUpdate();
}

function emptyBox(head, note) {
  const box = el("div", "empty");
  box.append(el("div", "badge", "∅"), el("h3", "", head), el("p", "mute", note));
  return box;
}
function heading(text, note) {
  const top = el("div", "title");
  top.append(el("h2", "", text), el("span", "mute", note));
  return top;
}
function row(n, head, sub, onclick) {
  const c = button("card", "", onclick);
  c.style.setProperty("--n", n);
  const g = el("div", "grow");
  g.append(el("h3", "", head), el("p", "mute", sub));
  c.append(el("div", "badge", String(n + 1)), g, el("span", "", "‹"));
  return c;
}

const TYPES = { mcq: "اختيار من متعدد", tf: "صح وخطأ", essay: "مقالي" };
const typeOf = (q) => q.type || "mcq";
const pointsOf = (q) => q.points || 1;
const shuffled = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((v) => v[1]);

/* ===== حل الامتحان ===== */
function takeExam(exam, section, preview = false) {
  const questions = exam.shuffle ? shuffled(exam.questions) : exam.questions;
  const answers = [];
  let index = 0, done = false, clock = null;
  const end = exam.minutes ? Date.now() + exam.minutes * 60000 : 0;
  const timer = el("div", "timer");
  const tick = () => {
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    timer.textContent = `⏱ ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    if (!$("#sheet").classList.contains("open")) return clearInterval(clock);
    if (!left) { toast("انتهى الوقت"); result(); }
  };
  const answered = (i) => answers[i] !== undefined && answers[i] !== "";

  const head = (title, note) => {
    const top = el("div", "examhead"), name = el("div");
    name.append(el("strong", "", title), el("small", "", note));
    top.append(button("", "✕", async () => { if (done || !answers.some((x) => x !== undefined && x !== "") || await askConfirm("الخروج يلغي إجاباتك، متأكد؟", { ok: "خروج" })) closeSheet(); }), name);
    if (end && !done) top.append(timer);
    return top;
  };
  const step = () => {
    const question = questions[index], type = typeOf(question);
    const bar = el("div", "progress"), fill = el("i");
    fill.style.width = (questions.filter((q, i) => answered(i)).length / questions.length) * 100 + "%";
    bar.append(fill);
    const dots = el("div", "qdots");
    dots.append(...questions.map((q, i) => button((i === index ? "on " : "") + (answered(i) ? "done" : ""), String(i + 1), () => { index = i; step(); })));
    const card = el("div", "qcard");
    card.append(el("span", "qtype", TYPES[type]), el("h2", "", question.q));
    const nodes = [head(exam.title, `سؤال ${index + 1} من ${questions.length}`), bar, dots, card];
    if (type === "essay") {
      const area = el("textarea", "input");
      Object.assign(area, { rows: 8, placeholder: "اكتب إجابتك...", value: answers[index] || "" });
      area.oninput = () => (answers[index] = area.value.trim());
      nodes.push(area);
    } else {
      const options = question.options.map((text, i) => {
        const option = button("option" + (answers[index] === i ? " on" : ""), "", () => {
          answers[index] = i;
          options.forEach((o, j) => o.classList.toggle("on", i === j));
          dots.children[index].classList.add("done");
          fill.style.width = (questions.filter((q, k) => answered(k)).length / questions.length) * 100 + "%";
          buzz();
        });
        option.append(el("b", "", "أبجدهوزحطي"[i] || String(i + 1)), el("span", "", text));
        return option;
      });
      nodes.push(...options);
    }
    const last = index === questions.length - 1, move = el("div", "examnav");
    const previous = button("wide ghost", "السابق", () => { index--; step(); });
    previous.disabled = !index;
    move.append(previous, button("solid wide", last ? "إنهاء وتصحيح" : "التالي", async () => {
      if (!last) { index++; return step(); }
      const left = questions.filter((q, i) => !answered(i)).length;
      if (!left || await askConfirm(`لم تجب على ${left} سؤال، إنهاء الآن؟`, { ok: "إنهاء" })) result();
    }));
    nodes.push(move);
    $("#sheetBody").replaceChildren(...nodes);
    $("#sheet").scrollTop = 0;
  };

  const result = () => {
    if (done) return;
    done = true;
    clearInterval(clock);
    let got = 0, total = 0, essays = 0;
    const review = questions.map((q, i) => {
      const card = el("div", "card review");
      const essay = typeOf(q) === "essay";
      const right = !essay && q.answer === answers[i];
      if (essay) essays++;
      else { total += pointsOf(q); if (right) got += pointsOf(q); }
      card.append(el("h3", "", (essay ? "✎ " : right ? "✓ " : "✕ ") + q.q));
      if (essay) card.append(el("p", "mute", "إجابتك: " + (answers[i] || "لم تجب")), el("p", "", "الإجابة النموذجية: " + (q.model || "لم تُضف")));
      else card.append(el("p", "mute", "الإجابة الصحيحة: " + q.options[q.answer]));
      if (q.explain) card.append(el("p", "mute", "💡 " + q.explain));
      return card;
    });
    const percent = total ? Math.round((got / total) * 100) : null;
    if (!preview) track(`حل "${exam.title}"${percent === null ? "" : ` بنتيجة ${percent}%`}`);
    if (!preview && percent !== null) {
      const key = `score:${user.uid}:${exam.id}`;
      const best = Math.max(percent, store.get(key) || 0);
      store.set(key, best);
      const record = { uid: user.uid, email: emailKey(), name: profile.name, examId: exam.id, section: section || "exams",
        title: exam.title, year: profile.year, term: profile.term, percent, best, at: Date.now() };
      store.set(`results:${user.uid}`, { ...(store.get(`results:${user.uid}`) || {}), [exam.id]: record });
      db.set(`results/${user.uid}_${exam.id}`, record).catch(() => {});
      db.set(`users/${user.uid}/results/${exam.id}`, record).catch(() => {});
    }
    const score = el("div", "score" + (percent !== null && percent < 50 ? " low" : ""));
    score.style.setProperty("--p", percent ?? 100);
    score.append(el("b", "", percent === null ? "✓" : percent + "%"));
    $("#sheetBody").replaceChildren(head(exam.title, percent === null ? "تم التسليم" : "نتيجتك"), score,
      el("p", "mute center", (total ? `${got} من ${total} درجة` : "") + (essays ? " · المقالي تقارنه بالإجابة النموذجية" : "")),
      ...review, button("solid wide", "إغلاق", closeSheet));
    $("#sheet").scrollTop = 0;
    if (section) renderSection(section, true);
  };

  openSheet();
  $("#sheet").classList.add("exam");
  step();
  if (end) { clock = setInterval(tick, 500); tick(); }
}

/* ===== محرر الاختبارات (للمشرف من زر الإضافة) ===== */
let devLevel = null, devRequest = 0, dirty = false;
function kindPicker(value, onchange) {
  const box = el("div", "switch");
  box.dataset.value = value || "final";
  [["mid", "ميد تيرم"], ["final", "فاينل"]].forEach(([key, name]) => box.append(button(box.dataset.value === key ? "on" : "", name, (e) => {
    box.dataset.value = key;
    [...box.children].forEach((c) => c.classList.toggle("on", c === e.currentTarget));
    onchange?.();
  })));
  return box;
}
function openEditor(section, exam) {
  devSection = section;
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  examForm(exam);
}
function closeEditor() {
  dirty = false;
  show("main");
  renderSection(devSection, true);
}
/* يحوّل نصاً ملصوقاً إلى أسئلة */
function parseQuestions(text) {
  return text.split(/\n\s*\n/).map((block) => {
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return null;
    const q = lines.shift();
    if (/^=/.test(lines[0] || "")) return { type: "essay", q, model: lines.join("\n").replace(/^=\s*/, "") };
    const options = lines.map((l) => l.replace(/^[*\-•]\s*/, ""));
    const answer = Math.max(0, lines.findIndex((l) => l.startsWith("*")));
    const tf = options.length === 2 && options.includes("صح") && options.includes("خطأ");
    if (options.length < 2) return { type: "essay", q, model: "" };
    return { type: tf ? "tf" : "mcq", q, options, answer };
  }).filter(Boolean);
}

async function examForm(exam) {
  show("editor");
  const body = $("#editorBody");
  const level = { ...devLevel };
  let path = examsPath(level.year, level.term);
  const draftKey = `draft:${path}:${exam?.id || "new"}`;
  const saved = store.get(draftKey);
  const source = saved && await askConfirm("توجد مسودة محفوظة تلقائياً. استعادتها؟", { ok: "استعادة", no: "لا" }) ? saved : exam;
  let questions = structuredClone(source?.questions || []).map((q) => ({ ...q, type: typeOf(q) }));
  const blank = (type) => ({ type, q: "", points: 1, answer: 0, options: type === "tf" ? ["صح", "خطأ"] : type === "mcq" ? ["", "", "", ""] : [] });
  if (!questions.length) questions = [blank("mcq")];

  const field = (tag, props) => Object.assign(el(tag, "input"), props);
  const title = field("input", { placeholder: "عنوان الامتحان", value: source?.title || "", maxLength: 120 });
  const minutes = field("input", { type: "number", min: 0, max: 300, placeholder: "المدة بالدقائق (اختياري)", value: source?.minutes || "" });
  const toggle = (label, checked) => {
    const line = el("label", "toggle"), box = el("input");
    Object.assign(box, { type: "checkbox", checked });
    line.append(el("span", "", label), box);
    return [line, box];
  };
  const [mixLine, mix] = toggle("ترتيب عشوائي للأسئلة", !!source?.shuffle);
  const [liveLine, live] = toggle("ظاهر للطلاب", source ? source.published !== false : true);
  const summary = el("p", "summary");
  let target = null;
  const isPast = devSection === "exams";
  const kind = kindPicker(source?.kind, () => changed());
  const examYear = field("input", { placeholder: "سنة الامتحان مثل 2025 (اختياري)", value: source?.examYear || "", maxLength: 20 });
  const list = el("div");

  const data = () => ({ title: title.value.trim(), minutes: Math.max(0, Math.round(+minutes.value || 0)), shuffle: mix.checked,
    published: live.checked, questions, created: exam?.created || Date.now(), group: target?.group() ?? source?.group ?? "",
    publishedAt: exam && exam.published !== false ? exam.publishedAt || exam.created : Date.now(),
    ...(isPast ? { kind: kind.dataset.value, examYear: examYear.value.trim() } : {}) });
  const changed = () => {
    dirty = true;
    store.set(draftKey, data());
    summary.textContent = `${questions.length} سؤال · ${questions.reduce((n, q) => n + pointsOf(q), 0)} درجة · ${levelName(level)}`;
  };

  const draw = () => {
    list.replaceChildren(...questions.map((q, i) => {
      const card = el("div", "question");
      const top = el("div", "qtop");
      const move = (d) => {
        const j = i + d;
        if (j < 0 || j >= questions.length) return;
        [questions[i], questions[j]] = [questions[j], questions[i]];
        draw();
      };
      top.append(el("b", "", String(i + 1)), el("span", "", TYPES[q.type]),
        button("mini", "↑", () => move(-1)), button("mini", "↓", () => move(1)),
        button("mini", "⧉", () => { questions.splice(i + 1, 0, structuredClone(q)); draw(); }),
        button("mini", "✕", async () => { if (await askConfirm("حذف السؤال؟", { ok: "حذف" })) { questions.splice(i, 1); draw(); } }));
      const bind = (node, key) => { node.value = q[key] || ""; node.oninput = () => { q[key] = node.value; changed(); }; return node; };
      card.append(top, bind(field("textarea", { rows: 2, placeholder: "نص السؤال" }), "q"));
      if (q.type === "essay") {
        card.append(bind(field("textarea", { rows: 3, placeholder: "الإجابة النموذجية" }), "model"));
      } else {
        q.options.forEach((value, j) => {
          const line = el("div", "choice"), radio = el("input"), input = field("input", { value, placeholder: "اختيار " + (j + 1), readOnly: q.type === "tf" });
          Object.assign(radio, { type: "radio", name: "answer" + i, checked: q.answer === j });
          radio.setAttribute("aria-label", "الإجابة الصحيحة");
          radio.onchange = () => { q.answer = j; changed(); };
          input.oninput = () => { q.options[j] = input.value; changed(); };
          line.append(radio, input);
          card.append(line);
        });
        if (q.type === "mcq") card.append(button("chip", "＋ اختيار", () => { if (q.options.length < 6) { q.options.push(""); draw(); } }));
      }
      card.append(bind(field("input", { placeholder: "شرح الإجابة (اختياري)" }), "explain"));
      const points = el("label", "points"), number = field("input", { type: "number", min: 1, max: 100, value: pointsOf(q) });
      number.oninput = () => { q.points = Math.max(1, Math.round(+number.value || 1)); changed(); };
      points.append(el("span", "", "الدرجة"), number);
      card.append(points);
      return card;
    }));
    changed();
  };

  const add = el("div", "adders");
  Object.entries(TYPES).forEach(([type, name]) => add.append(button("", "＋ " + name, () => {
    questions.push(blank(type));
    draw();
    list.lastChild.scrollIntoView({ behavior: "smooth" });
  })));
  const paste = field("textarea", { rows: 7, placeholder: "السؤال\n*الإجابة الصحيحة\nاختيار آخر\n\nسؤال صح وخطأ\n*صح\nخطأ\n\nسؤال مقالي\n= الإجابة النموذجية" });
  const bulk = el("details", "panel");
  bulk.append(el("summary", "", "⚡ لصق مجموعة أسئلة مرة واحدة"),
    el("p", "mute", "سطر فارغ بين كل سؤال. علامة * قبل الإجابة الصحيحة، و = قبل إجابة المقالي."), paste,
    button("wide ghost", "إضافة الأسئلة الملصوقة", () => {
      const parsed = parseQuestions(paste.value);
      if (!parsed.length) return toast("الصق الأسئلة أولاً");
      questions = questions.filter((q) => q.q.trim()).concat(parsed);
      paste.value = "";
      bulk.open = false;
      draw();
      toast(`أضيف ${parsed.length} سؤال · راجع الإجابات`);
    }));

  const save = button("solid wide", exam ? "حفظ التعديلات" : "حفظ ونشر", async () => {
    const result = data();
    if (!result.title) { title.focus(); return toast("اكتب عنوان الامتحان"); }
    const final = [];
    for (const [i, q] of questions.entries()) {
      const item = { type: q.type, q: q.q.trim(), points: pointsOf(q), explain: (q.explain || "").trim() };
      let ok = !!item.q;
      if (q.type === "essay") item.model = (q.model || "").trim();
      else {
        const filled = q.options.map((t, j) => ({ t: t.trim(), right: j === q.answer })).filter((o) => o.t);
        item.options = filled.map((o) => o.t);
        item.answer = filled.findIndex((o) => o.right);
        ok = ok && filled.length >= 2 && item.answer >= 0;
      }
      if (!ok) {
        list.children[i].scrollIntoView({ behavior: "smooth" });
        return toast(`أكمل السؤال رقم ${i + 1}`);
      }
      final.push(item);
    }
    if (!final.length) return toast("أضف سؤالاً على الأقل");
    save.disabled = true;
    try {
      await db.set(`${path}/${exam?.id || "e" + Date.now()}`, { ...result, questions: final });
      store.set(draftKey, null);
      toast(`${result.published ? "نُشر" : "حُفظ كمسودة"} · ${isPast ? "الامتحانات" : "الأسئلة"} · ${levelName(level)}`);
      closeEditor();
    } catch (e) {
      save.disabled = false;
      toast("تعذر الحفظ: " + (e.message || ""));
    }
  });
  const bar = el("div", "savebar");
  bar.append(save, button("wide ghost", "إلغاء", async () => { if (await leaveEditor()) { store.set(draftKey, null); closeEditor(); } }));
  [title, minutes, examYear].forEach((n) => (n.oninput = changed));
  [mix, live].forEach((n) => (n.onchange = changed));
  const settings = el("div", "panel");
  settings.append(el("h3", "", (exam ? "تعديل · " : "جديد · ") + (isPast ? "امتحان سابق" : "أسئلة تدريبية")), title, ...(isPast ? [el("p", "mute", "نوع الامتحان"), kind, examYear] : []), minutes, mixLine, liveLine);
  // وجهة النشر والمادة
  target = targetPicker(devSection, level, source?.group ?? opened[devSection] ?? "", { fixed: !!exam, onchange: () => {
    Object.assign(devLevel, level);
    path = examsPath(level.year, level.term);
    changed();
  } });
  settings.append(target.node);
  body.replaceChildren(summary, settings, list, add, bulk, bar);
  draw();
  dirty = false;
  $("#editor").scrollTop = 0;
}


/* ===== صفحة المطور: الحسابات والنشاط فقط ===== */
let devTab = 0;
const DEV_TABS = ["نظرة عامة", "الطلاب", "النشاط", "النتائج", "الإعلانات"];
const DAY = 86400000;
const levelName = (l) => `الفرقة ${YEARS[l.year] || "—"} · الترم ${TERMS[l.term] || "—"}`;
const LEVELS = YEARS.flatMap((_, year) => TERMS.map((_, term) => ({ year, term })));
const average = (list) => (list.length ? Math.round(list.reduce((n, r) => n + r.best, 0) / list.length) + "%" : "—");
function ago(time) {
  if (!time) return "لم يُسجّل";
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < 2) return "الآن";
  if (minutes < 60) return `منذ ${minutes} دقيقة`;
  if (minutes < 1440) return `منذ ${Math.floor(minutes / 60)} ساعة`;
  return `منذ ${Math.floor(minutes / 1440)} يوم`;
}
function stat(value, label, dark) {
  const box = el("div", "stat" + (dark ? " dark" : ""));
  box.append(el("strong", "", String(value)), el("span", "", label));
  return box;
}
function face(person) {
  const node = el("div", "badge", (person.name || "؟").trim()[0]);
  if (person.photo?.startsWith("data:image/")) {
    node.textContent = "";
    node.style.background = `center/cover url("${person.photo}")`;
  }
  return node;
}

function openDev() {
  if (!isAdmin) return;
  show("dev");
  drawDev();
}
const leaveEditor = async () => !dirty || askConfirm("هناك تعديلات لم تُنشر. تجاهلها؟", { ok: "تجاهل" });
const leaveDev = () => { show("main"); render(); loadNews(); };
$("#devBack").onclick = leaveDev;

async function devData() {
  const [users, blocked, results] = await Promise.all([db.list("users"), db.list("blocked"), db.list("results")]);
  const banned = new Map(blocked.map((b) => [b.id, b]));
  const people = users.slice();
  banned.forEach((_, email) => people.some((u) => u.email === email) || people.push({ email, name: "حساب محظور" }));
  return { people, banned, results: results.filter((r) => !r.ai), usage: results.filter((r) => r.ai) };
}

async function drawDev() {
  const request = ++devRequest;
  $("#devTabs").replaceChildren(...DEV_TABS.map((name, i) => button(i === devTab ? "on" : "", name, () => { devTab = i; drawDev(); })));
  const body = $("#devBody");
  body.replaceChildren(el("div", "skeleton"), el("div", "skeleton"));
  $("#dev").scrollTop = 0;
  try {
    const data = await devData();
    if (request !== devRequest) return;
    body.replaceChildren();
    [devHome, devStudents, devActivity, devResults, devNews][devTab](body, data);
  } catch (e) {
    if (request === devRequest) body.replaceChildren(emptyBox("تعذر التحميل", e.message || "تأكد من الإنترنت وقواعد Firestore"),
      button("solid wide", "إعادة المحاولة", drawDev));
  }
}

// الاستهلاك كما سجله التطبيق، فحصة Google الفعلية لا يمكن قراءتها من داخله
function aiCard(usage) {
  const card = el("div", "xcard"), today = quotaDay(), month = today.slice(0, 7);
  const total = (list, key) => list.reduce((n, r) => n + (r[key] || 0), 0);
  const now = usage.filter((r) => r.day === today), monthly = usage.filter((r) => r.day?.startsWith(month));
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date()).map((p) => [p.type, +p.value]));
  const left = 1440 - (parts.hour * 60 + parts.minute), full = Math.max(0, ...now.map((r) => r.limitAt || 0));
  const line = (name, value) => { const p = el("p", "useline"); p.append(el("span", "", name), el("b", "", value)); return p; };
  const n = (value) => value.toLocaleString("ar-EG");
  card.append(el("h3", "", "🤖 استهلاك الذكاء الاصطناعي"),
    line("طلبات اليوم", n(total(now, "requests"))), line("توكنز اليوم", n(total(now, "tokens"))),
    line("طلبات هذا الشهر", n(total(monthly, "requests"))), line("توكنز هذا الشهر", n(total(monthly, "tokens"))),
    line("تتجدد حصة اليوم بعد", `${n(Math.floor(left / 60))} س ${n(left % 60)} د`),
    line("حالة الحصة", full ? `امتلأت مرة اليوم ${ago(full)}` : "لم تمتلئ اليوم"),
    el("p", "mute", "الحصة المجانية يومية لا شهرية، ولا تنتهي بانتهاء الشهر. حدودها الدقيقة في: aistudio.google.com/rate-limit"));
  return card;
}
function devHome(body, { people, banned, results, usage = [] }) {
  body.append(aiCard(usage));
  const since = (time) => people.filter((u) => u.lastSeen > time).length;
  const today = new Date().setHours(0, 0, 0, 0);
  const grid = el("div", "stats");
  grid.append(stat(people.length, "إجمالي الحسابات", true), stat(since(today), "نشط اليوم"), stat(since(Date.now() - 7 * DAY), "نشط هذا الأسبوع"),
    stat(people.filter((u) => u.firstSeen > Date.now() - 7 * DAY).length, "حسابات جديدة"), stat(results.length, "اختبار محلول"),
    stat(average(results), "متوسط النتائج"), stat(banned.size, "محظور"), stat(people.filter((u) => !(u.lastSeen > Date.now() - 14 * DAY)).length, "خامل أسبوعين"));
  const bars = el("div", "panel");
  bars.append(el("h3", "", "الطلاب حسب الفرقة"));
  const max = Math.max(1, ...YEARS.map((_, y) => people.filter((u) => u.year === y).length));
  YEARS.forEach((name, y) => {
    const count = people.filter((u) => u.year === y).length, line = el("div", "barline"), track = el("span", "track"), fill = el("i");
    fill.style.width = (count / max) * 100 + "%";
    track.append(fill);
    line.append(el("span", "", "الفرقة " + name), track, el("b", "", String(count)));
    bars.append(line);
  });
  body.append(grid, bars);
}

async function setBlocked(email, blocked, reason = "") {
  if (email === emailKey()) return toast("لا يمكنك حظر حسابك");
  try {
    await (blocked ? db.set("blocked/" + email, { at: Date.now(), reason }) : db.del("blocked/" + email));
    toast(blocked ? "تم الحظر" : "تم إلغاء الحظر");
    closeSheet();
    drawDev();
  } catch { toast("تعذر تنفيذ العملية"); }
}

function studentSheet(person, data) {
  const off = data.banned.has(person.email);
  const mine = data.results.filter((r) => r.email === person.email).sort((a, b) => b.at - a.at);
  const head = el("div", "profile-head");
  head.append(face(person), el("h2", "", person.name), el("p", "mute", person.email), el("p", "mute", levelName(person)));
  const grid = el("div", "stats");
  grid.append(stat(ago(person.lastSeen), "آخر ظهور"), stat(person.visits || 0, "مرات الدخول"), stat(mine.length, "اختبارات"), stat(average(mine), "المتوسط"));
  const joined = el("p", "mute center", person.firstSeen ? "انضم: " + new Date(person.firstSeen).toLocaleDateString("ar-EG") : "");
  const log = el("div", "panel");
  log.append(el("h3", "", "آخر النشاط"), ...(person.recent?.length ? person.recent.map((a) => el("p", "mute", `• ${a.text} — ${ago(a.at)}`)) : [el("p", "mute", "لا يوجد نشاط مسجل")]));
  const scores = el("div", "panel");
  scores.append(el("h3", "", "النتائج"), ...(mine.length ? mine.map((r) => el("p", "mute", `• ${r.title}: آخر ${r.percent}% · أفضل ${r.best}%`)) : [el("p", "mute", "لم يحل اختبارات بعد")]));
  const copy = button("wide ghost", "📋 نسخ البريد", async () => {
    try { await navigator.clipboard.writeText(person.email); toast("تم النسخ"); } catch { toast(person.email); }
  });
  const reset = button("wide ghost", "↺ تصفير النتائج", async () => {
    if (!(await askConfirm(`حذف كل نتائج ${person.name}؟`, { ok: "حذف" }))) return;
    try {
      await Promise.all(mine.map((r) => db.del("results/" + r.id)));
      toast("تم التصفير"); closeSheet(); drawDev();
    } catch { toast("تعذر التصفير"); }
  });
  const block = button("solid wide", off ? "✓ إلغاء الحظر" : "⛔ حظر الحساب", async () => {
    if (off) return setBlocked(person.email, false);
    const reason = await askText("سبب الحظر", "", { placeholder: "اختياري، يظهر للطالب", ok: "حظر", optional: true });
    if (reason !== null) setBlocked(person.email, true, reason.trim());
  });
  const remove = button("wide ghost", "🗑 حذف الحساب وبياناته", async () => {
    if (person.email === emailKey()) return toast("لا يمكنك حذف حسابك");
    if (!(await askConfirm(`حذف بيانات ${person.email} ونتائجه؟`, { ok: "حذف" }))) return;
    const ban = await askConfirm("وهل تريد حظره أيضاً حتى لا يسجل من جديد؟", { ok: "احظره", no: "لا" });
    try {
      await Promise.all(mine.map((r) => db.del("results/" + r.id)));
      if (ban) await db.set("blocked/" + person.email, { at: Date.now() });
      if (person.id) await db.del("users/" + person.id);
      toast("تم الحذف"); closeSheet(); drawDev();
    } catch { toast("تعذر الحذف"); }
  });
  openSheet(head, grid, joined, log, scores, copy, reset, block, remove);
}

async function exportCsv(name, rows) {
  // علامة الاقتباس تمنع Excel من تنفيذ النصوص كمعادلات
  const cell = (v) => `"${String(v ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const data = "\ufeff" + rows.map((r) => r.map(cell).join(",")).join("\n");
  if (!native) {
    const a = el("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "text/csv" }));
    a.download = name;
    return a.click();
  }
  try {
    const { uri } = await window.Capacitor.nativePromise("Filesystem", "writeFile", { path: name, data, directory: "CACHE", encoding: "utf8" });
    await window.Capacitor.nativePromise("Share", "share", { title: name, files: [uri] });
  } catch { toast("لم يتم التصدير"); }
}

function devStudents(body, data) {
  const search = el("input", "input");
  search.placeholder = "🔍 ابحث بالاسم أو البريد";
  const filters = el("div", "chips"), list = el("div", "grid");
  const email = el("input", "input");
  Object.assign(email, { type: "email", placeholder: "حظر بريد لم يسجل بعد", dir: "ltr" });
  const manual = el("div", "panel");
  manual.append(email, button("wide ghost", "حظر البريد", () => {
    const value = email.value.trim().toLowerCase();
    if (!/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(value)) return toast("اكتب بريداً صحيحاً");
    setBlocked(value, true);
  }));
  const tests = [["الكل", () => true], ["نشط اليوم", (u) => u.lastSeen > new Date().setHours(0, 0, 0, 0)],
    ["خامل", (u) => !(u.lastSeen > Date.now() - 14 * DAY)], ["محظور", (u) => data.banned.has(u.email)],
    ...YEARS.map((n, y) => ["فرقة " + n, (u) => u.year === y])];
  let active = 0, shown = [];
  const draw = () => {
    filters.replaceChildren(...tests.map(([name], i) => button(active === i ? "on" : "", name, () => { active = i; draw(); })));
    const text = search.value.trim().toLowerCase();
    shown = data.people.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(text) && tests[active][1](u))
      .sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    list.replaceChildren(el("p", "summary", shown.length + " حساب"), ...shown.map((u) => {
      const card = button("xcard person", "", () => studentSheet(u, data)), info = el("div", "grow");
      info.append(el("h3", "", u.name), el("p", "mute", u.email), el("p", "mute", `${ago(u.lastSeen)}${data.banned.has(u.email) ? " · ⛔ محظور" : ""}`));
      card.append(face(u), info);
      return card;
    }));
  };
  search.oninput = draw;
  body.append(search, filters, button("wide ghost", "⬇ تصدير القائمة (Excel)", () => exportCsv("students.csv",
    [["الاسم", "البريد", "الفرقة", "الترم", "آخر ظهور", "مرات الدخول", "محظور"],
      ...shown.map((u) => [u.name, u.email, YEARS[u.year], TERMS[u.term], u.lastSeen ? new Date(u.lastSeen).toLocaleString("ar-EG") : "", u.visits || 0, data.banned.has(u.email) ? "نعم" : "لا"])])), list, manual);
  draw();
}

function devActivity(body, data) {
  const events = data.people.flatMap((u) => (u.recent || []).map((a) => ({ ...a, person: u }))).sort((a, b) => b.at - a.at).slice(0, 80);
  if (!events.length) return body.append(emptyBox("لا يوجد نشاط بعد", "يظهر هنا دخول الطلاب وما يفتحونه"));
  const list = el("div", "grid");
  list.append(...events.map((e) => {
    const card = button("xcard person", "", () => studentSheet(e.person, data)), info = el("div", "grow");
    info.append(el("h3", "", e.person.name), el("p", "mute", e.text), el("p", "mute", ago(e.at)));
    card.append(face(e.person), info);
    return card;
  }));
  body.append(list);
}

function devResults(body, { results, people }) {
  if (!results.length) return body.append(emptyBox("لا توجد نتائج", "تظهر هنا بعد حل الطلاب للاختبارات"));
  const board = [...new Set(results.map((r) => r.email))].map((email) => {
    const mine = results.filter((r) => r.email === email);
    return { name: mine[0].name, count: mine.length, score: Math.round(mine.reduce((n, r) => n + r.best, 0) / mine.length) };
  }).sort((a, b) => b.score - a.score || b.count - a.count).slice(0, 10);
  const top = el("div", "panel");
  top.append(el("h3", "", "🏆 لوحة المتفوقين"), ...board.map((b, i) => el("p", "mute", `${["🥇", "🥈", "🥉"][i] || i + 1 + "."} ${b.name} — ${b.score}% · ${b.count} اختبار`)));
  const exams = el("div", "panel");
  exams.append(el("h3", "", "متوسط كل اختبار"), ...[...new Set(results.map((r) => r.examId))].map((id) => {
    const mine = results.filter((r) => r.examId === id);
    return el("p", "mute", `• ${mine[0].title}: ${average(mine)} · ${mine.length} طالب`);
  }));
  body.append(top, exams, button("wide ghost", "⬇ تصدير النتائج (Excel)", () => exportCsv("results.csv",
    [["الاسم", "البريد", "الاختبار", "آخر نتيجة", "أفضل نتيجة", "التاريخ"],
      ...results.map((r) => [r.name, r.email, r.title, r.percent, r.best, new Date(r.at).toLocaleString("ar-EG")])])));
}

/* ===== الإعلانات ===== */
const newsPath = (l) => `levels/y${l.year + 1}-t${l.term + 1}/announcements`;
async function devNews(body) {
  const request = devRequest;
  const text = el("textarea", "input");
  Object.assign(text, { rows: 3, maxLength: 300, placeholder: "اكتب الإعلان..." });
  const target = el("select", "input");
  target.append(new Option("كل الطلاب", "all"), ...LEVELS.map((l, i) => new Option(levelName(l), i)));
  const list = el("div", "grid");
  const send = button("solid wide", "📢 نشر الإعلان", async () => {
    if (!text.value.trim()) return toast("اكتب الإعلان أولاً");
    send.disabled = true;
    const id = "n" + Date.now();
    try {
      await Promise.all((target.value === "all" ? LEVELS : [LEVELS[target.value]]).map((l) => db.set(`${newsPath(l)}/${id}`, { text: text.value.trim(), at: Date.now() })));
      toast("نُشر الإعلان"); drawDev();
    } catch { toast("تعذر النشر"); send.disabled = false; }
  });
  const form = el("div", "panel");
  form.append(text, target, send);
  body.append(form, list);
  const all = await Promise.all(LEVELS.map((l) => db.list(newsPath(l)).catch(() => [])));
  if (request !== devRequest) return;
  const merged = new Map();
  all.forEach((items, i) => items.forEach((n) => merged.set(n.id, { ...n, levels: [...(merged.get(n.id)?.levels || []), LEVELS[i]] })));
  list.append(...[...merged.values()].sort((a, b) => b.at - a.at).map((n) => {
    const card = el("div", "xcard");
    card.append(el("p", "", n.text), el("p", "mute", `${n.levels.length === 6 ? "كل الطلاب" : levelName(n.levels[0])} · ${ago(n.at)}`),
      button("chip", "حذف", async () => {
        if (!(await askConfirm("حذف الإعلان؟", { ok: "حذف" }))) return;
        try { await Promise.all(n.levels.map((l) => db.del(`${newsPath(l)}/${n.id}`))); toast("تم الحذف"); drawDev(); } catch { toast("تعذر الحذف"); }
      }));
    return card;
  }));
}
async function loadNews() {
  if (!profile) return;
  const box = $("#news");
  try {
    const items = (await db.list(newsPath(profile))).sort((a, b) => b.at - a.at).slice(0, 3);
    box.replaceChildren(...items.map((n) => {
      const card = el("div", "news");
      card.append(el("b", "", "📢"), el("p", "", n.text));
      return card;
    }));
  } catch {}
}

/* ===== زر الرجوع في أندرويد ===== */
let exitAt = 0;
function onBack() {
  if (closeDialog) return closeDialog();
  if (history.state?.layer || $("#sheet").classList.contains("open") || $("#drawer").classList.contains("open") || !$("#viewer").hidden) return closeSheet();
  if (!$("#editor").hidden) return leaveEditor().then((ok) => ok && closeEditor());
  if (!$("#dev").hidden) return leaveDev();
  const section = SECTION_OF[tab];
  if (!$("#main").hidden && tab !== 2) return go(2);
  if (Date.now() - exitAt < 2000) return native && window.Capacitor.nativePromise("App", "exitApp", {});
  exitAt = Date.now();
  toast("اضغط رجوع مرة أخرى للخروج");
}
if (native) window.Capacitor.addListener("App", "backButton", onBack);
