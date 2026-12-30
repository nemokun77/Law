// محتوى الخانات (Firestore)، زر الإضافة للمشرف، شاشة الاختيار، وقارئ PDF
const CHUNK = 700000, MAX_MB = 10;
const levelPath = (section, l) => `levels/y${l.year + 1}-t${l.term + 1}/${section}`;
const fileCache = new Map();
const requests = {};

function showChoose() {
  const card = (cls, icon, head, sub, run) => {
    const c = button("choice-card " + cls, "", run);
    c.append(el("span", "big-icon", icon), el("h2", "", head), el("p", "", sub));
    return c;
  };
  $("#choose").replaceChildren(el("p", "kicker", "أهلاً " + profile.name), el("h1", "", "ماذا ستفعل؟"),
    card("dark", "⚙︎", "المطور", "الحسابات، الحظر والحذف، النتائج والإحصائيات", openDev),
    card("", "＋", "إضافة المحتوى", "كتب ومذكرات وامتحانات وأسئلة من داخل الخانات", () => { show("main"); render(); go(0); }));
  show("choose");
}

function updateFab() {
  $("#fab").hidden = !isAdmin || !SECTION_OF[tab];
}

async function renderSection(section) {
  if (section === "exams") return renderExams(page("exams"));
  if (!section) return;
  const [head, word] = SECTIONS[section];
  const box = page(section === "questions" ? "qa" : section);
  const request = (requests[section] = (requests[section] || 0) + 1);
  const level = { year: profile.year, term: profile.term };
  let items;
  try {
    items = await db.list(levelPath(section, level));
  } catch {
    if (request === requests[section]) box.replaceChildren(heading(head, ""), emptyBox("تعذر التحميل", "تأكد من الإنترنت ثم افتح الخانة مرة أخرى"));
    return;
  }
  if (request !== requests[section]) return;
  items = items.filter((i) => i.ready !== false).sort((a, b) => b.created - a.created);
  box.replaceChildren(heading(head, items.length ? items.length + " عنصر" : ""));
  if (!items.length) return box.append(emptyBox(`لا توجد ${word} بعد`, `الفرقة ${YEARS[level.year]} · الترم ${TERMS[level.term]}`));
  const open = (item) => openItem(section, level, item);
  if (section !== "books") return items.forEach((item, i) => box.append(row(i, item.title, item.answer ? "سؤال وإجابة" : "PDF", () => open(item))));
  const shelf = el("div", "books");
  items.forEach((item, i) => {
    const b = button("book", "", () => open(item));
    b.style.setProperty("--n", i);
    const cover = el("div", "cover");
    cover.append(el("span", "small", "قانوني"), el("h3", "", item.title), el("span", "small", "PDF"));
    b.append(cover);
    shelf.append(b);
  });
  box.append(shelf);
}

async function loadFile(path, item) {
  if (fileCache.has(path)) return fileCache.get(path);
  const parts = [];
  for (let i = 0; i < item.chunks; i++) {
    toast(`جارٍ التحميل ${Math.round((i / item.chunks) * 100)}%`);
    const chunk = await db.get(`${path}/chunks/${i}`);
    if (!chunk) throw new Error("ملف ناقص");
    parts.push(chunk.data);
  }
  const data = parts.join("");
  fileCache.set(path, data);
  return data;
}
const toBytes = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));

async function removeItem(path, item) {
  for (let i = 0; i < (item.chunks || 0); i++) await db.del(`${path}/chunks/${i}`);
  await db.del(path);
}

function openItem(section, level, item) {
  const path = `${levelPath(section, level)}/${item.id}`;
  const nodes = [el("h2", "", item.title)];
  if (item.answer) nodes.push(el("p", "answer", item.answer));
  else {
    const run = (action) => async () => {
      try { await action(await loadFile(path, item)); } catch (e) { toast("تعذر فتح الملف: " + (e.message || "")); }
    };
    nodes.push(el("p", "mute", `PDF · ${(item.size / 1048576).toFixed(1)} ميجا`),
      button("solid wide", "قراءة", run((data) => readPdf(item.title, data))),
      button("wide ghost", "تنزيل / فتح بتطبيق آخر", run((data) => saveFile(item.title, data))));
  }
  if (isAdmin) nodes.push(button("wide ghost", "🗑 حذف (مشرف)", async () => {
    if (!confirm(`حذف "${item.title}"؟`)) return;
    try { await removeItem(path, item); closeSheet(); toast("تم الحذف"); renderSection(section); } catch { toast("تعذر الحذف"); }
  }));
  openSheet(...nodes);
}

async function saveFile(title, data) {
  const name = title.replace(/[\\/:*?"<>|]/g, " ") + ".pdf";
  if (!native) {
    const a = el("a");
    a.href = URL.createObjectURL(new Blob([toBytes(data)], { type: "application/pdf" }));
    a.download = name;
    return a.click();
  }
  const { uri } = await window.Capacitor.nativePromise("Filesystem", "writeFile", { path: name, data, directory: "CACHE" });
  await window.Capacitor.nativePromise("Share", "share", { title: name, files: [uri] });
}

async function readPdf(title, data) {
  const lib = window.pdfjsLib;
  if (!lib) return toast("القارئ يعمل داخل التطبيق المثبت");
  lib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  const pdf = await lib.getDocument({ data: toBytes(data) }).promise;
  const view = $("#viewer"), canvas = el("canvas"), stage = el("div", "stage"), count = el("span");
  let number = 1, busy = false;
  const draw = async () => {
    if (busy) return;
    busy = true;
    const p = await pdf.getPage(number);
    const width = Math.min(stage.clientWidth || innerWidth, 900) * Math.min(devicePixelRatio || 1, 2);
    const viewport = p.getViewport({ scale: width / p.getViewport({ scale: 1 }).width });
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await p.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    count.textContent = `${number} / ${pdf.numPages}`;
    stage.scrollTop = 0;
    busy = false;
  };
  const turn = (d) => { if (!busy && number + d >= 1 && number + d <= pdf.numPages) { number += d; draw(); } };
  const bar = el("div", "vbar"), top = el("div", "vbar");
  top.append(el("strong", "", title), button("chip", "إغلاق", () => { view.hidden = true; view.replaceChildren(); pdf.destroy(); }));
  bar.append(button("chip", "التالي", () => turn(1)), count, button("chip", "السابق", () => turn(-1)));
  stage.append(canvas);
  view.replaceChildren(top, stage, bar);
  view.hidden = false;
  hideSheet();
  draw();
}

const readBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

function addForm(section) {
  const level = { year: profile.year, term: profile.term };
  const form = el("form");
  const title = el("input", "input"), answer = el("textarea", "input"), file = el("input", "input");
  Object.assign(title, { placeholder: section === "questions" ? "نص السؤال أو عنوان الملف" : "العنوان", maxLength: 150 });
  Object.assign(answer, { placeholder: "الإجابة (اتركها فارغة لو سترفع ملفاً)", rows: 4 });
  Object.assign(file, { type: "file", accept: "application/pdf" });
  file.onchange = () => { if (!title.value && file.files[0]) title.value = file.files[0].name.replace(/\.pdf$/i, ""); };
  const pickers = el("div");
  const drawPickers = () => pickers.replaceChildren(...[["year", YEARS, "الفرقة"], ["term", TERMS, "الترم"]].map(([key, names, label]) => {
    const seg = el("div", "switch");
    names.forEach((name, i) => seg.append(button(level[key] === i ? "on" : "", `${label} ${name}`, () => { level[key] = i; drawPickers(); })));
    return seg;
  }));
  drawPickers();
  const save = el("button", "solid wide", "نشر");
  form.append(pickers, file, title, ...(section === "questions" ? [answer] : []), save);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const picked = file.files[0], name = title.value.trim(), text = section === "questions" ? answer.value.trim() : "";
    if (!name) return toast("اكتب العنوان");
    if (!picked && !text) return toast("اختر ملف PDF");
    if (picked && picked.size > MAX_MB * 1048576) return toast(`الحد الأقصى ${MAX_MB} ميجا للملف`);
    save.disabled = true;
    const path = `${levelPath(section, level)}/f${Date.now()}`;
    let uploaded = 0;
    try {
      const item = { title: name, created: Date.now(), ready: true };
      if (picked) {
        const data = await readBase64(picked);
        item.chunks = Math.ceil(data.length / CHUNK);
        item.size = picked.size;
        for (let i = 0; i < item.chunks; i++) {
          save.textContent = `جارٍ الرفع ${Math.round((i / item.chunks) * 100)}%`;
          await db.set(`${path}/chunks/${i}`, { data: data.slice(i * CHUNK, (i + 1) * CHUNK) });
          uploaded++;
        }
      } else item.answer = text;
      await db.set(path, item);
      closeSheet();
      toast("تم النشر");
      renderSection(section);
    } catch (e) {
      for (let i = 0; i < uploaded; i++) db.del(`${path}/chunks/${i}`).catch(() => {});
      save.disabled = false;
      save.textContent = "نشر";
      toast("تعذر الرفع: " + (e.message || ""));
    }
  };
  openSheet(el("h2", "", "إضافة إلى " + SECTIONS[section][0]), form);
}

$("#fab").onclick = () => {
  const section = SECTION_OF[tab];
  if (section !== "exams") return addForm(section);
  devLevel = { year: profile.year, term: profile.term };
  devTab = 3;
  openDev();
  examForm();
};
