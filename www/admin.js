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
  list: async (path) => [...memory].filter(([k]) => k.startsWith(path + "/")).map(([k, v]) => ({ id: k.split("/").pop(), ...v })),
  set: async (path, data) => void memory.set(path, data),
  del: async (path) => void memory.delete(path),
};

let isAdmin = false, sessionUid = null;
const examsPath = (year, term) => `levels/y${year + 1}-t${term + 1}/exams`;
const emailKey = () => (user.email || "").toLowerCase();

function syncUser() {
  db.set("users/" + user.uid, { name: profile.name, email: emailKey(), year: profile.year, term: profile.term })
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
  if (isAdmin) openDev();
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

let examsRequest = 0;
async function renderExams(box) {
  const request = ++examsRequest;
  box.replaceChildren(heading("الامتحانات", ""), el("p", "mute center", "جارٍ التحميل..."));
  let exams;
  try {
    exams = await db.list(examsPath(profile.year, profile.term));
  } catch {
    if (request !== examsRequest) return;
    box.replaceChildren(heading("الامتحانات", ""), emptyBox("تعذر تحميل الامتحانات", "تأكد من الإنترنت ثم حاول مرة أخرى"),
      button("solid wide", "إعادة المحاولة", () => renderExams(box)));
    return;
  }
  if (request !== examsRequest) return;
  exams.sort((a, b) => b.created - a.created);
  box.replaceChildren(heading("الامتحانات", exams.length ? exams.length + " امتحان" : ""));
  if (!exams.length) return box.append(emptyBox("لا توجد امتحانات بعد", `الفرقة ${YEARS[profile.year]} · الترم ${TERMS[profile.term]}`));
  exams.forEach((exam, i) => {
    const best = store.get(`score:${user.uid}:${exam.id}`);
    const sub = exam.questions.length + " سؤال" + (best === null ? "" : ` · أفضل نتيجة ${best}%`);
    box.append(row(i, exam.title, sub, () => takeExam(exam, box)));
  });
}

function takeExam(exam, box) {
  const chosen = [];
  let index = 0;
  const step = () => {
    const question = exam.questions[index];
    const options = question.options.map((text, i) => button("option" + (chosen[index] === i ? " on" : ""), text, () => {
      chosen[index] = i;
      options.forEach((o, j) => o.classList.toggle("on", i === j));
      buzz();
    }));
    const last = index === exam.questions.length - 1;
    const next = button("solid wide", last ? "إنهاء وتصحيح" : "التالي", () => {
      if (chosen[index] === undefined) return toast("اختر إجابة أولاً");
      if (last) return result();
      index++;
      step();
    });
    const nodes = [el("p", "kicker", `${exam.title} · سؤال ${index + 1} من ${exam.questions.length}`), el("h2", "", question.q), ...options, next];
    if (index) nodes.push(button("wide ghost", "السابق", () => { index--; step(); }));
    $("#sheetBody").replaceChildren(...nodes);
  };
  const result = () => {
    const right = exam.questions.filter((q, i) => q.answer === chosen[i]).length;
    const percent = Math.round((right / exam.questions.length) * 100);
    const key = `score:${user.uid}:${exam.id}`;
    store.set(key, Math.max(percent, store.get(key) || 0));
    const review = exam.questions.map((q, i) => {
      const card = el("div", "card review");
      card.append(el("h3", "", (q.answer === chosen[i] ? "✓ " : "✕ ") + q.q), el("p", "mute", "الإجابة الصحيحة: " + q.options[q.answer]));
      return card;
    });
    $("#sheetBody").replaceChildren(el("p", "kicker", "نتيجتك"), el("h1", "", percent + "%"),
      el("p", "mute", `${right} من ${exam.questions.length} إجابة صحيحة`), ...review, button("solid wide", "إغلاق", closeSheet));
    renderExams(box);
  };
  openSheet();
  step();
}

/* ===== صفحة المطور ===== */
let devTab = 0, devLevel = null;
function openDev() {
  devLevel ||= { year: profile.year, term: profile.term };
  show("dev");
  drawDev();
}
$("#devBack").onclick = () => { show("main"); render(); };

function drawDev() {
  $("#devTabs").replaceChildren(...["الامتحانات", "الحسابات", "الملفات"].map((name, i) =>
    button(i === devTab ? "on" : "", name, () => { devTab = i; drawDev(); })));
  const body = $("#devBody");
  body.replaceChildren();
  [devExams, devUsers, devFiles][devTab](body);
}

function levelPicker(onchange) {
  const wrap = el("div");
  for (const [key, label, names] of [["year", "الفرقة", YEARS], ["term", "الترم", TERMS]]) {
    const seg = el("div", "chips");
    names.forEach((name, i) => seg.append(button(devLevel[key] === i ? "on" : "", `${label} ${name}`, () => {
      devLevel[key] = i;
      onchange();
    })));
    wrap.append(seg);
  }
  return wrap;
}

let devRequest = 0;
async function devExams(body) {
  const request = ++devRequest;
  const path = examsPath(devLevel.year, devLevel.term);
  const list = el("div");
  body.append(levelPicker(drawDev), button("solid wide", "＋ إضافة امتحان", () => examForm(path)), list);
  try {
    const exams = await db.list(path);
    if (request !== devRequest) return;
    exams.sort((a, b) => b.created - a.created);
    if (!exams.length) list.append(emptyBox("لا توجد امتحانات", "لهذه الفرقة وهذا الترم"));
    exams.forEach((exam, i) => list.append(row(i, exam.title, exam.questions.length + " سؤال · اضغط للتعديل", () => examForm(path, exam))));
  } catch (e) {
    list.append(emptyBox("تعذر التحميل", e.message || "تأكد من إعداد Firestore"));
  }
}

function examForm(path, exam) {
  const body = $("#devBody");
  devRequest++;
  const form = el("form");
  const title = el("input", "input");
  Object.assign(title, { placeholder: "عنوان الامتحان", value: exam?.title || "", maxLength: 120 });
  const questions = el("div");
  const addQuestion = (data = { q: "", options: ["", "", "", ""], answer: 0 }) => {
    const card = el("fieldset", "question");
    const text = el("textarea", "input");
    Object.assign(text, { placeholder: "نص السؤال", value: data.q, rows: 2 });
    const group = "answer" + Math.random().toString(36).slice(2);
    card.append(text, el("p", "mute", "اكتب الاختيارات (2 على الأقل) وحدد الصحيح"));
    for (let i = 0; i < 4; i++) {
      const line = el("div", "choice"), radio = el("input"), input = el("input", "input");
      Object.assign(radio, { type: "radio", name: group, checked: data.answer === i });
      radio.setAttribute("aria-label", "الإجابة الصحيحة");
      Object.assign(input, { placeholder: "اختيار " + (i + 1), value: data.options[i] || "" });
      line.append(radio, input);
      card.append(line);
    }
    card.append(button("chip", "حذف السؤال", () => card.remove()));
    questions.append(card);
  };
  (exam?.questions || [undefined]).forEach((q) => addQuestion(q));

  const save = el("button", "solid wide", exam ? "حفظ التعديلات" : "نشر الامتحان");
  form.append(title, questions, button("wide ghost", "＋ سؤال آخر", () => addQuestion()), save);
  if (exam) form.append(button("wide ghost", "حذف الامتحان", async () => {
    if (!confirm("حذف الامتحان نهائياً؟")) return;
    try { await db.del(`${path}/${exam.id}`); toast("تم الحذف"); drawDev(); } catch { toast("تعذر الحذف"); }
  }));
  form.append(button("wide ghost", "إلغاء", drawDev));

  form.onsubmit = async (event) => {
    event.preventDefault();
    const data = [];
    for (const card of questions.children) {
      const q = card.querySelector("textarea").value.trim();
      const filled = [...card.querySelectorAll(".choice")]
        .map((line) => ({ text: line.children[1].value.trim(), right: line.children[0].checked }))
        .filter((o) => o.text);
      const answer = filled.findIndex((o) => o.right);
      if (!q || filled.length < 2 || answer < 0) {
        card.scrollIntoView({ behavior: "smooth" });
        return toast("أكمل السؤال: نص واختياران وإجابة صحيحة");
      }
      data.push({ q, options: filled.map((o) => o.text), answer });
    }
    if (!title.value.trim() || !data.length) return toast("اكتب العنوان وسؤالاً على الأقل");
    save.disabled = true;
    try {
      const id = exam?.id || "e" + Date.now();
      await db.set(`${path}/${id}`, { title: title.value.trim(), questions: data, created: exam?.created || Date.now() });
      toast("تم النشر");
      drawDev();
    } catch (e) {
      save.disabled = false;
      toast("تعذر النشر: " + (e.message || ""));
    }
  };
  const level = path.split("/")[1];
  body.replaceChildren(el("p", "kicker", `${exam ? "تعديل" : "امتحان جديد"} · فرقة ${level[1]} ترم ${level[4]}`), form);
}

async function devUsers(body) {
  const request = ++devRequest;
  const input = el("input", "input");
  Object.assign(input, { type: "email", placeholder: "بريد الحساب المراد حظره", dir: "ltr" });
  const setBlocked = async (email, blocked) => {
    if (email === emailKey()) return toast("لا يمكنك حظر حسابك");
    try {
      await (blocked ? db.set("blocked/" + email, { at: Date.now() }) : db.del("blocked/" + email));
      toast(blocked ? "تم الحظر" : "تم إلغاء الحظر");
      drawDev();
    } catch { toast("تعذر تنفيذ العملية"); }
  };
  body.append(input, button("solid wide", "حظر", () => {
    const email = input.value.trim().toLowerCase();
    if (!/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(email)) return toast("اكتب بريداً صحيحاً");
    setBlocked(email, true);
  }));
  try {
    const [users, blocked] = await Promise.all([db.list("users"), db.list("blocked")]);
    if (request !== devRequest) return;
    const banned = new Set(blocked.map((b) => b.id));
    const people = new Map(users.map((u) => [u.email, u]));
    banned.forEach((email) => people.has(email) || people.set(email, { email, name: "حساب محظور" }));
    body.append(heading("المستخدمون", String(people.size)));
    [...people.values()].forEach((u, i) => body.append(row(i, u.name, u.email + (banned.has(u.email) ? " · محظور" : ""), () => {
      if (confirm((banned.has(u.email) ? "إلغاء حظر " : "حظر ") + u.email + "؟")) setBlocked(u.email, !banned.has(u.email));
    })));
  } catch {
    body.append(emptyBox("تعذر تحميل المستخدمين", "تأكد من إعداد Firestore"));
  }
}

function devFiles(body) {
  devRequest++;
  body.append(emptyBox("رفع الملفات", "المرحلة القادمة"));
}
