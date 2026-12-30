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

function syncUser() {
  db.set("users/" + user.uid, { name: profile.name, email: emailKey(), year: profile.year, term: profile.term, photo: profile.photo || "" })
    .catch(() => {});
}

async function startSession() {
  if (sessionUid === user.uid) return;
  sessionUid = user.uid;
  isAdmin = false;
  if (!native) { user.email = "preview@example.com"; }
  try {
    if (await db.get("blocked/" + emailKey())) {
      if (native) await firebase("signOut").catch(() => {});
      sessionUid = null;
      show("login");
      $("#note").textContent = "تم حظر هذا الحساب. تواصل مع مسؤول التطبيق.";
      return;
    }
  } catch {}
  syncUser();
  // لا يقرأ هذا المستند إلا حساب المشرف حسب قواعد Firestore
  isAdmin = !native || (await db.get("admin/check").then(() => true, () => false));
  updateFab();
  if (isAdmin) showChoose();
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

  const step = () => {
    const question = questions[index], type = typeOf(question);
    const bar = el("div", "progress"), fill = el("i");
    fill.style.width = ((index + 1) / questions.length) * 100 + "%";
    bar.append(fill);
    const nodes = [el("p", "kicker", `${exam.title} · سؤال ${index + 1} من ${questions.length} · ${TYPES[type]}`), bar];
    if (end) nodes.push(timer);
    nodes.push(el("h2", "", question.q));
    if (type === "essay") {
      const area = el("textarea", "input");
      Object.assign(area, { rows: 6, placeholder: "اكتب إجابتك...", value: answers[index] || "" });
      area.oninput = () => (answers[index] = area.value.trim());
      nodes.push(area);
    } else {
      const options = question.options.map((text, i) => button("option" + (answers[index] === i ? " on" : ""), text, () => {
        answers[index] = i;
        options.forEach((o, j) => o.classList.toggle("on", i === j));
        buzz();
      }));
      nodes.push(...options);
    }
    const last = index === questions.length - 1;
    nodes.push(button("solid wide", last ? "إنهاء وتصحيح" : "التالي", () => {
      if (!answered(index)) return toast("أجب على السؤال أولاً");
      if (last) return result();
      index++;
      step();
    }));
    if (index) nodes.push(button("wide ghost", "السابق", () => { index--; step(); }));
    $("#sheetBody").replaceChildren(...nodes);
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
    $("#sheetBody").replaceChildren(el("p", "kicker", "نتيجتك"), el("h1", "", percent === null ? "تم التسليم" : percent + "%"),
      el("p", "mute", (total ? `${got} من ${total} درجة` : "") + (essays ? " · المقالي تقارنه بالإجابة النموذجية" : "")),
      ...review, button("solid wide", "إغلاق", closeSheet));
    $("#sheet").scrollTop = 0;
    if (section) renderSection(section, true);
  };

  openSheet();
  step();
  if (end) { clock = setInterval(tick, 500); tick(); }
}

/* ===== لوحة المطور ===== */
let devTab = 0, devLevel = null, devRequest = 0, dirty = false;
const DEV_TABS = ["نظرة عامة", "الحسابات", "النتائج", "الاختبارات"];
const levelName = (l) => `الفرقة ${YEARS[l.year]} · الترم ${TERMS[l.term]}`;
const LEVELS = YEARS.flatMap((_, year) => TERMS.map((_, term) => ({ year, term })));

function openDev() {
  devLevel = { year: profile.year, term: profile.term };
  show("dev");
  drawDev();
}
const leaveEditor = () => !dirty || confirm("هناك تعديلات لم تُنشر. تجاهلها؟");
$("#devBack").onclick = () => { if (!leaveEditor()) return; dirty = false; showChoose(); };

function drawDev() {
  devRequest++;
  dirty = false;
  $("#devTabs").replaceChildren(...DEV_TABS.map((name, i) => button(i === devTab ? "on" : "", name, () => {
    if (!leaveEditor()) return;
    devTab = i;
    drawDev();
  })));
  const body = $("#devBody");
  body.replaceChildren();
  [devHome, devUsers, devResults, devExams][devTab](body);
  $("#dev").scrollTop = 0;
}

function stat(value, label, dark) {
  const box = el("div", "stat" + (dark ? " dark" : ""));
  box.append(el("strong", "", String(value)), el("span", "", label));
  return box;
}

async function devHome(body) {
  const request = devRequest;
  body.append(el("p", "mute center", "جارٍ جمع الإحصائيات..."));
  try {
    const [users, blocked, results, ...perLevel] = await Promise.all([db.list("users"), db.list("blocked"), db.list("results"),
      ...LEVELS.map((l) => db.list(examsPath(l.year, l.term, "exams")))]);
    if (request !== devRequest) return;
    perLevel.forEach((list, i) => (perLevel[i] = list.filter((e) => e.questions)));
    const exams = perLevel.flat();
    const grid = el("div", "stats");
    grid.append(stat(users.length, "طالب مسجل", true), stat(exams.length, "امتحان"),
      stat(results.length, "نتيجة"), stat(results.length ? Math.round(results.reduce((n, r) => n + r.best, 0) / results.length) + "%" : "—", "متوسط النتائج"),
      stat(blocked.length, "حساب محظور"));
    const bars = el("div", "panel");
    bars.append(el("h3", "", "الامتحانات حسب الفرقة · اضغط للإدارة"));
    const max = Math.max(1, ...perLevel.map((e) => e.length));
    LEVELS.forEach((l, i) => {
      const line = button("barline", "", () => { devLevel = { ...l }; devTab = 3; drawDev(); });
      const track = el("span", "track"), fill = el("i");
      fill.style.width = (perLevel[i].length / max) * 100 + "%";
      track.append(fill);
      line.onclick = () => { devLevel = { ...l }; devSection = "exams"; devTab = 3; drawDev(); };
      line.append(el("span", "", levelName(l)), track, el("b", "", String(perLevel[i].length)));
      bars.append(line);
    });
    body.replaceChildren(grid, button("solid wide", "＋ امتحان جديد", () => { devTab = 3; drawDev(); examForm(); }), bars);
  } catch (e) {
    if (request === devRequest) body.replaceChildren(emptyBox("تعذر التحميل", e.message || "تأكد من الإنترنت وقواعد Firestore"));
  }
}

function levelPicker(onchange) {
  const wrap = el("div", "panel");
  for (const [key, names, label] of [["year", YEARS, "الفرقة"], ["term", TERMS, "الترم"]]) {
    const seg = el("div", "switch");
    names.forEach((name, i) => seg.append(button(devLevel[key] === i ? "on" : "", `${label} ${name}`, () => {
      devLevel[key] = i;
      onchange();
    })));
    wrap.append(seg);
  }
  return wrap;
}

const clean = ({ id, ...data }) => data;

async function devExams(body) {
  const request = devRequest;
  const path = examsPath(devLevel.year, devLevel.term);
  const search = el("input", "input");
  search.placeholder = "🔍 ابحث في الامتحانات";
  const list = el("div", "grid");
  const kinds = el("div", "switch");
  [["exams", "الامتحانات السابقة"], ["questions", "الأسئلة التدريبية"]].forEach(([key, name]) =>
    kinds.append(button(devSection === key ? "on" : "", name, () => { devSection = key; drawDev(); })));
  body.append(kinds, levelPicker(drawDev), button("solid wide", "＋ اختبار جديد", () => examForm()), search, list);
  let exams;
  try {
    exams = (await db.list(path)).filter((e) => e.questions).sort((a, b) => b.created - a.created);
  } catch (e) {
    return list.append(emptyBox("تعذر التحميل", e.message || "تأكد من إعداد Firestore"));
  }
  if (request !== devRequest) return;
  const action = (label, run) => button("chip", label, async () => {
    try { await run(); } catch (e) { toast("تعذر تنفيذ العملية"); }
  });
  const draw = () => {
    const shown = exams.filter((e) => e.title.includes(search.value.trim()));
    list.replaceChildren(...shown.map((exam) => {
      const card = el("div", "xcard");
      const live = exam.published !== false;
      const counts = Object.entries(TYPES).map(([type, name]) => {
        const n = exam.questions.filter((q) => typeOf(q) === type).length;
        return n ? `${n} ${name}` : "";
      }).filter(Boolean).join(" · ");
      const target = el("select", "chip");
      target.append(new Option("نسخ إلى...", ""), ...LEVELS.map((l, i) => new Option(levelName(l), i)));
      target.onchange = async () => {
        const l = LEVELS[target.value];
        try {
          await db.set(`${examsPath(l.year, l.term)}/e${Date.now()}`, { ...clean(exam), created: Date.now(), published: false });
          toast("تم النسخ كمسودة");
          drawDev();
        } catch { toast("تعذر النسخ"); }
      };
      const tools = el("div", "tools");
      tools.append(
        action("✎ تعديل", () => examForm(exam)),
        action("▶ تجربة", () => takeExam(exam, null, true)),
        action(live ? "إخفاء" : "نشر", async () => {
          await db.set(`${path}/${exam.id}`, { ...clean(exam), published: !live });
          drawDev();
        }),
        target,
        action("🗑 حذف", async () => {
          if (!confirm(`حذف "${exam.title}" نهائياً؟`)) return;
          await db.del(`${path}/${exam.id}`);
          toast("تم الحذف");
          drawDev();
        }));
      card.append(el("span", "pill" + (live ? " live" : ""), live ? "● منشور" : "○ مسودة"), el("h3", "", exam.title),
        el("p", "mute", counts + (exam.minutes ? ` · ${exam.minutes} دقيقة` : "")), tools);
      return card;
    }));
    if (!shown.length) list.append(emptyBox("لا توجد امتحانات", levelName(devLevel)));
  };
  search.oninput = draw;
  draw();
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

function examForm(exam) {
  devRequest++;
  const body = $("#devBody");
  const level = { ...devLevel };
  let path = examsPath(level.year, level.term);
  const draftKey = `draft:${path}:${exam?.id || "new"}`;
  const saved = store.get(draftKey);
  const source = saved && confirm("توجد مسودة محفوظة تلقائياً. استعادتها؟") ? saved : exam;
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
  const isPast = devSection === "exams";
  const kind = el("select", "input");
  kind.append(new Option("امتحان ميد تيرم", "mid"), new Option("امتحان فاينل", "final"));
  kind.value = source?.kind || "final";
  const examYear = field("input", { placeholder: "سنة الامتحان مثل 2025 (اختياري)", value: source?.examYear || "", maxLength: 20 });
  const list = el("div");

  const data = () => ({ title: title.value.trim(), minutes: Math.max(0, Math.round(+minutes.value || 0)), shuffle: mix.checked,
    published: live.checked, questions, created: exam?.created || Date.now(),
    ...(isPast ? { kind: kind.value, examYear: examYear.value.trim() } : {}) });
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
        button("mini", "✕", () => { if (confirm("حذف السؤال؟")) { questions.splice(i, 1); draw(); } }));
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
      drawDev();
    } catch (e) {
      save.disabled = false;
      toast("تعذر الحفظ: " + (e.message || ""));
    }
  });
  const bar = el("div", "savebar");
  bar.append(save, button("wide ghost", "إلغاء", () => { if (leaveEditor()) { store.set(draftKey, null); drawDev(); } }));
  [title, minutes, examYear].forEach((n) => (n.oninput = changed));
  [mix, live, kind].forEach((n) => (n.onchange = changed));
  const settings = el("div", "panel");
  settings.append(el("h3", "", (exam ? "تعديل · " : "جديد · ") + (isPast ? "امتحان سابق" : "أسئلة تدريبية")), title, ...(isPast ? [kind, examYear] : []), minutes, mixLine, liveLine);
  // وجهة النشر ظاهرة وقابلة للتغيير داخل المحرر
  if (!exam) {
    const target = el("div");
    const drawTarget = () => target.replaceChildren(el("p", "mute", "سيظهر لطلاب:"), ...[["year", YEARS, "الفرقة"], ["term", TERMS, "الترم"]].map(([key, names, label]) => {
      const seg = el("div", "switch");
      names.forEach((name, i) => seg.append(button(level[key] === i ? "on" : "", `${label} ${name}`, () => {
        level[key] = devLevel[key] = i;
        path = examsPath(level.year, level.term);
        drawTarget();
        changed();
      })));
      return seg;
    }));
    drawTarget();
    settings.append(target);
  }
  body.replaceChildren(summary, settings, list, add, bulk, bar);
  draw();
  dirty = false;
  $("#dev").scrollTop = 0;
}

async function devUsers(body) {
  const request = devRequest;
  const search = el("input", "input");
  search.placeholder = "🔍 ابحث بالاسم أو البريد";
  const years = el("div", "switch"), list = el("div", "grid");
  const email = el("input", "input");
  Object.assign(email, { type: "email", placeholder: "حظر بريد لم يسجل بعد", dir: "ltr" });
  const manual = el("div", "panel");
  const setBlocked = async (address, blocked) => {
    if (address === emailKey()) return toast("لا يمكنك حظر حسابك");
    try {
      await (blocked ? db.set("blocked/" + address, { at: Date.now() }) : db.del("blocked/" + address));
      toast(blocked ? "تم الحظر" : "تم إلغاء الحظر");
      drawDev();
    } catch { toast("تعذر تنفيذ العملية"); }
  };
  manual.append(email, button("wide ghost", "حظر", () => {
    const value = email.value.trim().toLowerCase();
    if (!/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(value)) return toast("اكتب بريداً صحيحاً");
    setBlocked(value, true);
  }));
  body.append(search, years, list, manual);
  let users, blocked;
  try {
    [users, blocked] = await Promise.all([db.list("users"), db.list("blocked")]);
  } catch {
    return list.append(emptyBox("تعذر تحميل المستخدمين", "تأكد من إعداد Firestore"));
  }
  if (request !== devRequest) return;
  const banned = new Set(blocked.map((b) => b.id));
  const people = new Map(users.map((u) => [u.email, u]));
  banned.forEach((a) => people.has(a) || people.set(a, { email: a, name: "حساب محظور" }));
  let year = -1;
  const draw = () => {
    years.replaceChildren(...["الكل", ...YEARS, "المحظورون"].map((name, i) => button(year === i - 1 ? "on" : "", name, () => { year = i - 1; draw(); })));
    const text = search.value.trim().toLowerCase();
    const shown = [...people.values()].filter((u) => (u.name + " " + u.email).toLowerCase().includes(text) &&
      (year < 0 || (year === 3 ? banned.has(u.email) : u.year === year)));
    list.replaceChildren(el("p", "summary", shown.length + " حساب"), ...shown.map((u) => {
      const card = el("div", "xcard person");
      const off = banned.has(u.email);
      const info = el("div", "grow");
      info.append(el("h3", "", u.name), el("p", "mute", u.email),
        el("p", "mute", u.year === undefined ? "" : levelName(u)));
      const remove = button("chip", "حذف", async () => {
        if (u.email === emailKey()) return toast("لا يمكنك حذف حسابك");
        if (!confirm(`حذف بيانات ${u.email} ونتائجه؟`)) return;
        const ban = confirm("وهل تريد حظره أيضاً حتى لا يسجل من جديد؟");
        try {
          const results = await db.list("results");
          await Promise.all(results.filter((r) => r.email === u.email).map((r) => db.del("results/" + r.id)));
          if (ban) await db.set("blocked/" + u.email, { at: Date.now() });
          if (u.id) await db.del("users/" + u.id);
          toast("تم الحذف");
          drawDev();
        } catch { toast("تعذر الحذف"); }
      });
      const face = el("div", "badge", u.name.trim()[0] || "؟");
      if (u.photo?.startsWith("data:image/")) { face.textContent = ""; face.style.background = `center/cover url("${u.photo}")`; }
      card.append(face, info, remove,
        button("chip" + (off ? " on" : ""), off ? "إلغاء الحظر" : "حظر", () => {
          if (confirm((off ? "إلغاء حظر " : "حظر ") + u.email + "؟")) setBlocked(u.email, !off);
        }));
      return card;
    }));
  };
  search.oninput = draw;
  draw();
}

async function devResults(body) {
  const request = devRequest;
  const search = el("input", "input");
  search.placeholder = "🔍 ابحث بالطالب أو الامتحان";
  const list = el("div", "grid");
  body.append(search, list);
  let results;
  try {
    results = (await db.list("results")).sort((a, b) => b.at - a.at);
  } catch {
    return list.append(emptyBox("تعذر تحميل النتائج", "تأكد من تحديث قواعد Firestore"));
  }
  if (request !== devRequest) return;
  const draw = () => {
    const text = search.value.trim().toLowerCase();
    const shown = results.filter((r) => `${r.name} ${r.email} ${r.title}`.toLowerCase().includes(text));
    list.replaceChildren(el("p", "summary", shown.length + " نتيجة"), ...shown.map((r) => {
      const card = el("div", "xcard person"), info = el("div", "grow");
      info.append(el("h3", "", r.name), el("p", "mute", r.title), el("p", "mute", `${levelName(r)} · آخر ${r.percent}% · أفضل ${r.best}%`));
      card.append(el("div", "badge", r.best + "%"), info);
      return card;
    }));
    if (!shown.length) list.append(emptyBox("لا توجد نتائج", "تظهر هنا بعد حل الطلاب للامتحانات"));
  };
  search.oninput = draw;
  draw();
}
