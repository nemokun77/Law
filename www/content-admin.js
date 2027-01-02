// محتوى الخانات، القائمة الجانبية، نتائجي، الملف الشخصي، وقارئ PDF
const CHUNK = 700000, MAX_MB = 10;
const levelPath = (section, l) => `levels/y${l.year + 1}-t${l.term + 1}/${section}`;
const listCache = new Map(), memoryFiles = new Map(), requests = {};
const isQuiz = (section) => section === "exams" || section === "questions";
const KINDS = { mid: "ميد تيرم", final: "فاينل" };

/* ===== الملف الشخصي ===== */
function paintAvatar(node) {
  const photo = profile.photo?.startsWith("data:image/") ? profile.photo : "";
  node.textContent = photo ? "" : profile.name.trim()[0];
  node.style.backgroundImage = photo ? `url("${photo}")` : "";
}
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const image = new Image(), url = URL.createObjectURL(file);
    image.onload = () => {
      const side = Math.min(image.width, image.height), canvas = el("canvas");
      canvas.width = canvas.height = 192;
      canvas.getContext("2d").drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 192, 192);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.8));
    };
    image.onerror = reject;
    image.src = url;
  });
}
function openProfile() {
  const face = el("label", "face"), input = el("input");
  Object.assign(input, { type: "file", accept: "image/*", hidden: true });
  const picture = el("span", "face-img");
  paintAvatar(picture);
  face.append(picture, el("small", "", "تغيير الصورة"), input);
  let photo = profile.photo || "";
  input.onchange = async () => {
    try {
      photo = await shrinkImage(input.files[0]);
      picture.textContent = "";
      picture.style.backgroundImage = `url("${photo}")`;
    } catch { toast("تعذر قراءة الصورة"); }
  };
  const form = el("form");
  buildProfile(form, profile, "حفظ", () => {
    profile.photo = photo;
    store.set("profile:" + user.uid, profile);
    header(); syncUser(); closeSheet(); toast("تم الحفظ");
  });
  openSheet(el("h2", "", "الملف الشخصي"), face, form);
}
$("#avatar").onclick = openProfile;

/* ===== القائمة الجانبية ===== */
function openDrawer() {
  const head = el("div", "drawer-head"), face = el("span", "face-img");
  paintAvatar(face);
  head.append(face, el("strong", "", profile.name), el("small", "", `الفرقة ${YEARS[profile.year]} · الترم ${TERMS[profile.term]}`));
  const item = (icon, text, run) => {
    const b = button("drawer-item", "", run);
    b.append(el("span", "", icon), el("b", "", text));
    return b;
  };
  $("#drawer").replaceChildren(head,
    item("🏆", "النتائج", openResults),
    item("👤", "الملف الشخصي", openProfile),
    item("⬇", pendingUpdate ? "تحديث جديد متاح ●" : "تحديث التطبيق", openUpdate),
    ...(isAdmin ? [item("⚙️", "صفحة المطور", () => { closeSheet(); openDev(); })] : []),
    item("⎋", "تسجيل الخروج", logout));
  $("#shade").hidden = false;
  $("#drawer").classList.add("open");
  pushLayer();
}
$("#settings").onclick = openDrawer;

async function logout() {
  closeSheet();
  if (native) await firebase("signOut").catch(() => {});
  user = profile = null;
  sessionUid = null;
  account = null;
  $("#news").replaceChildren();
  isAdmin = false;
  listCache.clear();
  stopWatching();
  resetAi();
  Object.keys(opened).forEach((k) => delete opened[k]);
  $("#chat").replaceChildren();
  updateFab();
  show("login");
  $("#note").textContent = "";
}

async function openResults() {
  const body = el("div");
  openSheet(el("h2", "", "نتائجي"), body);
  const draw = (records) => {
    const list = Object.values(records).sort((a, b) => b.at - a.at);
    if (!list.length) return body.replaceChildren(emptyBox("لا توجد نتائج بعد", "حل امتحاناً أو أسئلة تدريبية لتظهر هنا"));
    const average = Math.round(list.reduce((n, r) => n + r.best, 0) / list.length);
    const summary = el("div", "stats");
    summary.append(stat(list.length, "اختبار"), stat(average + "%", "متوسط أفضل نتيجة", true));
    body.replaceChildren(summary, ...list.map((r) => {
      const card = el("div", "card"), info = el("div", "grow"), track = el("div", "progress"), fill = el("i");
      fill.style.width = r.best + "%";
      track.append(fill);
      info.append(el("h3", "", r.title), el("p", "mute", `${r.section === "questions" ? "تدريبي" : "امتحان"} · آخر ${r.percent}% · أفضل ${r.best}%`), track);
      card.append(info);
      return card;
    }));
  };
  const local = store.get(`results:${user.uid}`) || {};
  draw(local);
  try {
    const cloud = await db.list(`users/${user.uid}/results`);
    if (cloud.some((r) => r.examId)) draw({ ...local, ...Object.fromEntries(cloud.filter((r) => r.examId).map((r) => [r.examId, r])) });
  } catch {}
}

function updateFab() { $("#fab").hidden = !isAdmin || !SECTION_OF[tab]; }

/* ===== الخانات ===== */
// يعرض المحفوظ فوراً ثم يحدّثه في الخلفية دون وميض
async function renderSection(section, force = false) {
  if (!section || !profile) return;
  watchLevel();
  const box = page(section === "questions" ? "qa" : section);
  const level = { year: profile.year, term: profile.term };
  const path = levelPath(section, level);
  const request = (requests[section] = (requests[section] || 0) + 1);
  const offline = section === "notes" ? savedNotes(path) : [];
  const cached = listCache.get(path) || (offline.length ? offline : null);
  if (cached) drawSection(box, section, level, cached, force);
  else box.replaceChildren(heading(SECTIONS[section][0], ""), el("div", "skeleton"), el("div", "skeleton"));
  if (!cached) box.dataset.sign = "";
  try {
    const [list] = await Promise.all([db.list(path), groupKind(section) ? loadGroups(level).catch(() => []) : null]);
    const items = list.sort((a, b) => b.created - a.created);
    if (section === "notes") {
      if (!items.length && offline.length && !navigator.onLine) return;
      syncNotes(path, items);
    }
    listCache.set(path, items);
    if (request === requests[section]) drawSection(box, section, level, items);
  } catch {
    if (request === requests[section] && !cached)
      box.replaceChildren(heading(SECTIONS[section][0], ""), emptyBox("تعذر التحميل", "تأكد من الإنترنت ثم اضغط زر التحديث"));
  }
}

function drawSection(box, section, level, all, force) {
  const [head, word, note] = SECTIONS[section];
  const items = all.filter((i) => (isAdmin || i.published !== false) && (i.questions || i.chunks || i.answer || i.body));
  const kindOf = groupKind(section), groups = kindOf ? groupsOf(level, kindOf) : [];
  navDot(section, items);
  const sign = JSON.stringify([section, level, isAdmin, opened[section], groups.map((g) => [g.id, g.name, g.order]),
    items.map((i) => [i.id, i.title, i.group, isNew(i), i.questions?.length, i.kind, i.examYear, i.published, i.body, i.cover?.length, i.pages, store.get("saved:" + i.id), section === "notes" && savedNotes(levelPath(section, level)).some((n) => n.id === i.id)])]);
  if (!force && box.dataset.sign === sign) return;
  box.dataset.sign = sign;
  box.replaceChildren(heading(head, items.length ? items.length + " عنصر" : ""), el("p", "mute", note));
  const add_ = isAdmin && kindOf ? button("addgroup", `＋ ${groupWord(kindOf)} جديد${kindOf === "notes" ? "" : "ة"}`, async () => {
    const made = await createGroup(level, kindOf);
    if (!made) return;
    if (kindOf === "subjects") opened[section] = made;
    toast(kindOf === "notes" ? "أُضيف القسم" : "أُضيفت المادة");
    renderSection(section, true);
  }) : null;
  const subjects = kindOf === "subjects";
  if (!items.length && !groups.length) {
    box.append(emptyBox(`لا توجد ${word} بعد`, `الفرقة ${YEARS[level.year]} · الترم ${TERMS[level.term]}`));
    if (add_) box.append(add_);
    return;
  }
  const shelf = section === "books" || section === "notes";
  const openOf = (item) => () => {
    markSeen(section, item);
    if (item.body) return showNote(section, level, item);
    if (!item.questions) return openItem(section, level, item);
    return isAdmin ? manageQuiz(section, level, item) : takeExam(item, section);
  };
  const card = (item, i) => {
    const open = openOf(item);
    if (shelf) {
      const made = coverCard(section, level, item, open);
      if (isNew(item)) made.querySelector(".art").append(freshTag());
      return made;
    }
    let sub = store.get("saved:" + item.id) ? "PDF · ✓ محفوظ" : item.answer ? "سؤال وإجابة" : "PDF";
    if (item.questions) {
      const best = store.get(`score:${user.uid}:${item.id}`);
      sub = [item.published === false && "○ مسودة", item.examYear, `${item.questions.length} سؤال`, item.minutes && `${item.minutes} دقيقة`, best !== null && `أفضل ${best}%`].filter(Boolean).join(" · ");
    }
    const made = row(i, item.title, sub, open);
    if (KINDS[item.kind]) made.querySelector("h3").prepend(el("span", "tag " + item.kind, KINDS[item.kind]));
    if (isNew(item)) made.querySelector("h3").prepend(freshTag());
    return made;
  };
  const grid = (list, cls = shelf ? "shelf" : "grid") => {
    const node = el("div", cls);
    node.append(...list.map(card));
    return node;
  };
  // المحتوى بلا قسم أو لقسم محذوف يظهر تحت «أخرى»
  const inGroup = (list, id) => list.filter((x) => (id ? x.group === id : !groups.some((g) => g.id === x.group)));
  const title = (group, count) => {
    const line = el("div", "grouphead");
    line.append(el("h3", "", group?.name || "أخرى"), el("span", "", String(count)));
    if (group && isAdmin) line.append(button("", "✎", () => manageGroup(level, group)));
    return line;
  };
  const content = el("div", subjects ? "subjects" : "");

  let kind = "";
  const search = el("label", "search"), input = el("input");
  Object.assign(input, { type: "search", placeholder: `ابحث في ${word}...`, value: queries[section] || "", autocomplete: "off" });
  const apply = () => {
    const words = plain(input.value).split(" ").filter(Boolean);
    queries[section] = input.value;
    const shown = items.filter((x) => {
      const text = plain([x.title, x.examYear, x.answer, ...(x.questions || []).map((q) => q.q)].filter(Boolean).join(" "));
      return (!kind || x.kind === kind) && words.every((w) => text.includes(w));
    });
    const none = () => el("p", "noresult", words.length ? "لا توجد نتائج مطابقة" : "لا يوجد محتوى هنا بعد");
    if (subjects) return content.replaceChildren(...drawSubjects({ section, level, items, shown, groups, words, none, open: openOf }));
    if (words.length || !groups.length) return content.replaceChildren(shown.length ? grid(shown) : none());
    if (section === "notes") {
      const rest = inGroup(shown, "");
      content.replaceChildren(...[...groups, ...(rest.length ? [null] : [])].flatMap((group) => {
        const list = group ? inGroup(shown, group.id) : rest;
        if (!list.length && !isAdmin) return [];
        return [title(group, list.length), list.length ? grid(list, "shelf hshelf") : el("p", "noresult", "القسم فارغ")];
      }));
      if (!content.childElementCount) content.append(none());
      return;
    }
  };
  const clear = button("clear", "✕", (e) => { e.preventDefault(); input.value = ""; clear.hidden = true; apply(); input.focus(); });
  clear.hidden = !input.value;
  input.oninput = () => { clear.hidden = !input.value; apply(); };
  input.enterKeyHint = "search";
  const glass = el("i");
  glass.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
  search.append(glass, input, clear);
  box.append(search);
  if (section === "exams") {
    const filter = el("div", "switch");
    [["", "الكل"], ["mid", "ميد تيرم"], ["final", "فاينل"]].forEach(([key, name], i) => filter.append(button(i ? "" : "on", name, (e) => {
      [...filter.children].forEach((c) => c.classList.toggle("on", c === e.currentTarget));
      kind = key;
      apply();
    })));
    box.append(filter);
  }
  apply();
  if (add_ && subjects) box.append(add_);
  box.append(content);
  if (add_ && !subjects) box.append(add_);
}

/* ===== المواد: شرائط الامتحانات ومسارات التدريب ===== */
const bestOf = (item) => (item.questions ? store.get(`score:${user.uid}:${item.id}`) ?? store.get(`results:${user.uid}`)?.[item.id]?.best ?? null : null);
const metaOf = (item) => (item.questions
  ? [`${item.questions.length} سؤال`, item.minutes && `${item.minutes} دقيقة`].filter(Boolean).join(" · ")
  : store.get("saved:" + item.id) ? "PDF · ✓ محفوظ" : item.answer ? "سؤال وإجابة" : "PDF");

function drawSubjects({ section, level, items, shown, groups, words, none, open }) {
  const exams = section === "exams";
  const inGroup = (list, id) => list.filter((x) => (id ? x.group === id : !groups.some((g) => g.id === x.group)));
  const all = [...groups, ...(inGroup(items, "").length || !groups.length ? [null] : [])];
  const blocks = all.flatMap((group) => {
    const list = inGroup(shown, group?.id || ""), total = inGroup(items, group?.id || "");
    // الطالب لا يرى المواد الفارغة، ولا تظهر أثناء البحث
    if (!list.length && (words.length || !isAdmin)) return [];
    const name = group?.name || (groups.length ? "أخرى" : exams ? "امتحانات عامة" : "تدريبات عامة");
    const add = isAdmin ? button("addtile", "", () => { opened[section] = group?.id || ""; $("#fab").click(); }) : null;
    add?.append(el("b", "", "＋"), el("span", "", exams ? "أضف امتحاناً" : "أضف تدريباً"));
    return [(exams ? examStrip : drillPath)({ group, name, list, total, add, level, open })];
  });
  return blocks.length ? blocks : [none()];
}

function subjectHead(group, name, sub, level) {
  const head = el("div", "subhead"), text = el("div", "grow");
  text.append(el("h3", "", name), el("p", "", sub));
  head.append(el("i", "", name.trim().replace(/^ال/, "").charAt(0)), text);
  if (group && isAdmin) head.append(button("edit", "✎", () => manageGroup(level, group)));
  return head;
}

// الامتحانات: شريط لكل مادة، الأحدث سنة أولاً
function examStrip({ group, name, list, total, add, level, open }) {
  const block = el("section", "examrow"), strip = el("div", "strip");
  const years = total.map((x) => (x.examYear || "").trim()).filter(Boolean).sort((p, q) => p.localeCompare(q, "ar", { numeric: true }));
  const span = years.length ? (years[0] === years.at(-1) ? years[0] : `${years[0]} – ${years.at(-1)}`) : "";
  block.append(subjectHead(group, name, [`${total.length} امتحان`, span].filter(Boolean).join(" · "), level));
  const sorted = [...list].sort((p, q) => (q.examYear || "").localeCompare(p.examYear || "", "ar", { numeric: true }) || q.created - p.created);
  strip.append(...sorted.map((item) => {
    const card = button("ticket " + (item.kind || "") + (bestOf(item) === null ? "" : " solved"), "", open(item));
    const top = el("div", "top"), body = el("div", "body"), foot = el("div", "foot"), best = bestOf(item);
    top.append(el("small", "", KINDS[item.kind] || "امتحان"), el("b", "", item.examYear || "—"));
    body.append(el("h4", "", item.title), el("p", "", (item.published === false ? "○ مسودة · " : "") + metaOf(item)));
    foot.append(el("span", "go", best === null ? (item.questions ? "ابدأ ‹" : "افتح ‹") : "أعد الحل ‹"));
    if (best !== null) foot.append(el("span", "best" + (best < 50 ? " low" : ""), best + "%"));
    card.append(top, body, foot);
    if (best !== null) card.append(el("span", "donemark", "✓ تم الحل"));
    if (isNew(item)) card.append(freshTag());
    return card;
  }));
  if (add) strip.append(add);
  if (!strip.childElementCount) strip.append(el("p", "noresult", "لا توجد امتحانات بعد"));
  block.append(strip);
  return block;
}

// الأسئلة: مسار تدريبات مرقمة لكل مادة مع نسبة التقدم
function drillPath({ group, name, list, total, add, level, open }) {
  const block = el("section", "drill"), path = el("div", "path");
  const order = [...total].sort((p, q) => p.created - q.created);
  const solvable = order.filter((x) => x.questions), scores = solvable.map(bestOf).filter((v) => v !== null);
  const average = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const head = subjectHead(group, name, solvable.length
    ? `أنجزت ${scores.length} من ${solvable.length}` + (average === null ? "" : ` · متوسطك ${average}%`)
    : `${total.length} تدريب`, level);
  const meter = el("div", "meter"), fill = el("span");
  fill.style.width = (solvable.length ? (scores.length / solvable.length) * 100 : 0) + "%";
  meter.append(fill);
  path.append(...order.filter((x) => list.includes(x)).map((item) => {
    const best = bestOf(item), card = button("step" + (best === null ? "" : " solved" + (best < 50 ? " retry" : " done")), "", open(item));
    const ring = el("div", "ring"), text = el("div", "grow"), n = order.indexOf(item) + 1;
    ring.style.setProperty("--p", best ?? 0);
    ring.append(el("b", "", String(n)));
    text.append(el("h4", "", item.title), el("p", "", (item.published === false ? "○ مسودة · " : "") + metaOf(item) + (best === null ? "" : ` · أفضل ${best}%`)));
    if (isNew(item)) text.querySelector("h4").prepend(freshTag());
    card.append(ring, text, el("span", "pill", best === null ? (item.questions ? "ابدأ" : "افتح") : "أعد"));
    return card;
  }));
  if (add) path.append(add);
  if (!path.childElementCount) path.append(el("p", "noresult", "لا توجد تدريبات بعد"));
  block.append(head, meter, path);
  return block;
}

/* ===== البحث ===== */
const queries = {};
// يتجاهل التشكيل واختلاف الهمزات والتاء المربوطة
const plain = (text) => String(text).toLowerCase().replace(/[\u064b-\u065f\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();

/* ===== الأغلفة ===== */
const safeCover = (value) => (typeof value === "string" && value.startsWith("data:image/jpeg;base64,") ? value : "");
function coverCard(section, level, item, open) {
  const card = button("shelfbook", "", open), art = el("div", "art");
  const local = store.get("cover:" + item.id) || {};
  const image = safeCover(item.cover) || safeCover(local.cover);
  const pages = item.pages || local.pages;
  const info = el("span", "pages", pages ? `${pages} صفحة` : item.body ? "..." : "PDF");
  if (image) {
    const img = el("img");
    img.src = image;
    art.append(img);
  } else {
    const plain = el("div", item.body ? "plain note" : "plain");
    plain.innerHTML = SCALES;
    plain.append(el("h3", "", item.title), el("small", "", "قانوني"));
    art.append(plain);
  }
  const saved = item.body ? savedNotes(levelPath(section, level)).some((n) => n.id === item.id) : store.get("saved:" + item.id);
  const state = item.published === false ? "مسودة" : saved ? "✓ محفوظ" : "⬇ تنزيل";
  art.append(el("span", "state", state));
  card.append(art, el("strong", "", item.title), info);
  if (item.format === "page") {
    // الصورة المصغرة هي التصميم نفسه
    const frame = pageFrame(item.body);
    frame.classList.add("mini");
    info.textContent = "HTML";
    const fit = () => {
      if (!art.clientWidth) return;
      const scale = art.clientWidth / 390;
      Object.assign(frame.style, { zoom: scale, height: art.clientHeight / scale + "px" });
      fitFrame(frame);
    };
    frame.onload = () => preparePage(frame).then((pages) => { if (pages) info.textContent = `${pages} صفحة`; fit(); });
    art.querySelector(".plain").replaceWith(frame);
    new ResizeObserver(fit).observe(art);
  } else if (item.body) {
    countQueue = countQueue.then(async () => {
      const mini = await noteThumb(item);
      art.querySelector(".plain")?.replaceWith(mini);
      const fit = () => {
        if (!art.clientWidth) return;
        const scale = art.clientWidth / 360;
        Object.assign(mini.style, { zoom: scale, height: art.clientHeight / scale + "px" });
      };
      new ResizeObserver(fit).observe(art);
      fit();
      info.textContent = `${await countPages(item)} صفحة`;
    }).catch(() => {});
  } else if (!image && item.chunks) {
    countQueue = countQueue.then(() => autoCover(`${levelPath(section, level)}/${item.id}`, item, art, info)).catch(() => {});
  }
  return card;
}
let countQueue = Promise.resolve();

// غلاف الملف = صورة صفحته الأولى
async function pdfCover(data) {
  const lib = window.pdfjsLib;
  if (!lib) return {};
  try {
    lib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
    const task = lib.getDocument({ data: toBytes(data), cMapUrl: "vendor/cmaps/", cMapPacked: true, standardFontDataUrl: "vendor/standard_fonts/" });
    const pdf = await task.promise, page = await pdf.getPage(1);
    const viewport = page.getViewport({ scale: 360 / page.getViewport({ scale: 1 }).width });
    const canvas = el("canvas");
    canvas.dir = "ltr";
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const paint = canvas.getContext("2d");
    paint.direction = "ltr";
    paint.fillStyle = "#fff";
    paint.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: paint, viewport }).promise;
    const result = { cover: canvas.toDataURL("image/jpeg", 0.72), pages: pdf.numPages };
    task.destroy();
    return result;
  } catch { return {}; }
}
// غلاف تلقائي للملفات القديمة: من النسخة المحفوظة، والمشرف يولّده للجميع
async function autoCover(path, item, art, info) {
  let data = await savedData(item);
  if (!data && isAdmin) {
    const parts = [];
    for (let i = 0; i < item.chunks; i++) parts.push((await db.get(`${path}/chunks/${i}`)).data);
    data = parts.join("");
  }
  if (!data) return;
  await fillCover(path, item, data);
  const made = store.get("cover:" + item.id);
  if (!made?.cover) return;
  const img = el("img");
  img.src = safeCover(made.cover);
  art.querySelector(".plain")?.replaceWith(img);
  info.textContent = `${made.pages} صفحة`;
}
// للملفات المرفوعة قبل الأغلفة: يُصنع الغلاف عند أول فتح
async function fillCover(path, item, data) {
  if (item.cover || store.get("cover:" + item.id)) return;
  const made = await pdfCover(data);
  if (!made.cover) return;
  store.set("cover:" + item.id, made);
  if (isAdmin) { const { id, ...rest } = item; await db.set(path, { ...rest, ...made }).catch(() => {}); }
}

/* ===== الملفات ===== */
const fsCall = (method, options) => window.Capacitor.nativePromise("Filesystem", method, options);
async function savedData(item) {
  if (!native) return memoryFiles.get(item.id) || null;
  try { return (await fsCall("readFile", { path: `files/${item.id}.pdf`, directory: "DATA" })).data; } catch { return null; }
}
async function loadFile(path, item, progress) {
  const local = await savedData(item);
  if (local) return local;
  const parts = new Array(item.chunks);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < item.chunks) {
      const i = next++;
      const chunk = await db.get(`${path}/chunks/${i}`);
      if (!chunk) throw new Error("ملف ناقص");
      parts[i] = chunk.data;
      progress(Math.round((++done / item.chunks) * 100));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  const data = parts.join("");
  if (native) await fsCall("writeFile", { path: `files/${item.id}.pdf`, data, directory: "DATA", recursive: true });
  else memoryFiles.set(item.id, data);
  store.set("saved:" + item.id, true);
  return data;
}
// نسخة ثانية في «المستندات/قانوني»؛ حذفها من الهاتف لا يمس نسخة التطبيق
async function exportToPhone(item, data) {
  if (!native) return true;
  const name = item.title.replace(/[\\/:*?"<>|\x00-\x1f]/g, " ").trim().slice(0, 60) || "ملف";
  try {
    await fsCall("writeFile", { path: `قانوني/${name} - ${item.id.slice(-4)}.pdf`, data, directory: "DOCUMENTS", recursive: true });
    return true;
  } catch { return false; }
}
const toBytes = (data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
async function deleteSaved(item) {
  memoryFiles.delete(item.id);
  store.set("saved:" + item.id, false);
  if (native) await fsCall("deleteFile", { path: `files/${item.id}.pdf`, directory: "DATA" }).catch(() => {});
}
async function removeItem(path, item) {
  for (let i = 0; i < (item.chunks || 0); i++) await db.del(`${path}/chunks/${i}`);
  await db.del(path);
  await deleteSaved(item);
  if (path.includes("/books/")) await dropBookText(path.split("/books/")[0], item.id).catch(() => {});
}

function manageQuiz(section, level, item) {
  const path = `${levelPath(section, level)}/${item.id}`;
  const { id, ...data } = item;
  const live = item.published !== false;
  const act = (run) => async () => { try { await run(); } catch { toast("تعذر تنفيذ العملية"); } };
  const done = (text) => { closeSheet(); toast(text); renderSection(section, true); };
  const target = el("select", "input");
  target.append(new Option("📑 نسخ إلى فرقة أخرى...", ""), ...LEVELS.map((l, i) => new Option(levelName(l), i)));
  target.onchange = act(async () => {
    await db.set(`${levelPath(section, LEVELS[target.value])}/e${Date.now()}`, { ...data, group: "", created: Date.now(), published: false });
    done("تم النسخ كمسودة");
  });
  openSheet(el("h2", "", item.title), el("p", "mute", `${item.questions.length} سؤال · ${live ? "منشور" : "مسودة"}`),
    button("solid wide", "▶ حل / تجربة", () => takeExam(item, null, true)),
    button("wide ghost", "✎ تعديل", () => openEditor(section, item)),
    button("wide ghost", live ? "إخفاء عن الطلاب" : "نشر للطلاب", act(async () => { await db.set(path, { ...data, published: !live, ...(live ? {} : { publishedAt: Date.now() }) }); done(live ? "أُخفي" : "نُشر"); })),
    groupSelect(section, level, item),
    target,
    button("wide ghost", "🗑 حذف", act(async () => {
      if (!(await askConfirm(`حذف "${item.title}" نهائياً؟`, { ok: "حذف" }))) return;
      await db.del(path);
      done("تم الحذف");
    })));
}

function openItem(section, level, item) {
  track(`فتح "${item.title}"`);
  const path = `${levelPath(section, level)}/${item.id}`;
  const nodes = [el("h2", "", item.title)];
  if (item.answer) nodes.push(el("p", "answer", item.answer));
  else {
    const status = el("p", "mute"), bar = el("div", "progress"), fill = el("i");
    bar.append(fill);
    bar.hidden = true;
    const info = () => (status.textContent = `PDF · ${(item.size / 1048576).toFixed(1)} ميجا${store.get("saved:" + item.id) ? " · ✓ محفوظ داخل التطبيق" : ""}`);
    info();
    let busy = false;
    const run = (then, always) => async () => {
      if (busy) return;
      busy = true;
      bar.hidden = false;
      const first = !store.get("saved:" + item.id);
      try {
        const data = await loadFile(path, item, (p) => { fill.style.width = p + "%"; status.textContent = `جارٍ التنزيل ${p}%`; });
        info();
        await fillCover(path, item, data);
        // تُحفظ نسخة الهاتف عند أول تحميل، أو عند الضغط على «تنزيل»
        if (native && (first || always)) toast((await exportToPhone(item, data)) ? "حُفظ في التطبيق وفي المستندات/قانوني" : "حُفظ في التطبيق، وتعذر حفظ نسخة في الهاتف");
        await then(data);
      } catch (e) {
        status.textContent = "تعذر التنزيل: " + (e.message || "تأكد من الإنترنت");
      }
      bar.hidden = true;
      busy = false;
    };
    const refresh = () => renderSection(section, true);
    nodes.push(status, bar,
      button("solid wide", "📖 قراءة", run((data) => { refresh(); return readPdf(item, data); })),
      button("wide ghost", "⬇ تنزيل في التطبيق والهاتف", run(refresh, true)));
  }
  if (isAdmin && item.chunks && section === "books") nodes.push(button("wide ghost", "🤖 إعادة قراءة الكتاب للمساعد", () => { if (!native) return toast("يعمل داخل التطبيق المثبت"); closeSheet(); redoBook(level, item); }));
  if (isAdmin && groupKind(section)) nodes.push(groupSelect(section, level, item));
  if (isAdmin) nodes.push(button("wide ghost", "🗑 حذف للجميع (مشرف)", async () => {
    if (!(await askConfirm(`حذف "${item.title}" لجميع الطلاب؟`, { ok: "حذف" }))) return;
    try { await removeItem(path, item); closeSheet(); toast("تم الحذف"); renderSection(section); } catch { toast("تعذر الحذف"); }
  }));
  openSheet(...nodes);
}

/* ===== قارئ PDF ===== */
let viewerCleanup = null, viewerTicket = 0;
function closeViewer() {
  viewerTicket++;
  viewerCleanup?.();
  viewerCleanup = null;
  $("#viewer").hidden = true;
  $("#viewer").replaceChildren();
}

async function readPdf(item, data) {
  const lib = window.pdfjsLib;
  if (!lib) return toast("القارئ يعمل داخل التطبيق المثبت");
  const ticket = ++viewerTicket;
  lib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
  const task = lib.getDocument({ data: toBytes(data), cMapUrl: "vendor/cmaps/", cMapPacked: true, standardFontDataUrl: "vendor/standard_fonts/" });
  const pdf = await task.promise;
  const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
  if (ticket !== viewerTicket) return task.destroy();

  const view = $("#viewer"), stage = el("div", "stage"), count = el("span", "count");
  // اتجاه الرسم يجب أن يكون من اليسار: وراثة RTL من الصفحة تُداخل الحروف
  stage.dir = "ltr";
  const pages = [], running = new Map();
  let zoom = 1, current = 1;

  const release = (box) => {
    running.get(box)?.cancel();
    running.delete(box);
    const canvas = box.firstChild;
    if (canvas) { canvas.width = canvas.height = 0; canvas.remove(); }
    box.dataset.done = "";
  };
  const paint = async (box) => {
    if (box.dataset.done) return;
    box.dataset.done = "1";
    try {
      const p = await pdf.getPage(+box.dataset.n);
      if (!box.dataset.done) return;
      const base = p.getViewport({ scale: 1 });
      const ratio = Math.min(window.devicePixelRatio || 1, 3);
      const width = Math.min(box.clientWidth * ratio, 2400);
      const viewport = p.getViewport({ scale: width / base.width });
      const canvas = el("canvas");
      canvas.dir = "ltr";
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      box.style.aspectRatio = `${base.width} / ${base.height}`;
      box.replaceChildren(canvas);
      const context = canvas.getContext("2d", { alpha: false });
      context.direction = "ltr";
      const job = p.render({ canvasContext: context, viewport });
      running.set(box, job);
      await job.promise;
      running.delete(box);
    } catch (e) {
      if (e?.name !== "RenderingCancelledException") box.dataset.done = "";
    }
  };
  for (let n = 1; n <= pdf.numPages; n++) {
    const box = el("div", "sheetpage");
    box.dataset.n = n;
    box.style.aspectRatio = `${first.width} / ${first.height}`;
    pages.push(box);
  }
  stage.append(...pages);
  // تُرسم الصفحات القريبة فقط وتُفرَّغ البعيدة لتوفير الذاكرة
  const near = new IntersectionObserver((entries) => entries.forEach((e) => (e.isIntersecting ? paint(e.target) : release(e.target))), { root: stage, rootMargin: "120% 0px" });

  const slider = el("input");
  Object.assign(slider, { type: "range", min: 1, max: pdf.numPages, value: 1 });
  slider.setAttribute("aria-label", "رقم الصفحة");
  const mark = () => {
    const middle = stage.scrollTop + stage.clientHeight / 3;
    let n = 1;
    for (const box of pages) { if (box.offsetTop <= middle) n = +box.dataset.n; else break; }
    current = n;
    slider.value = n;
    count.textContent = `${n} / ${pdf.numPages}`;
    store.set("page:" + item.id, n);
  };
  const jump = (n) => { stage.scrollTop = pages[n - 1].offsetTop - 8; mark(); };
  let frame = 0;
  stage.onscroll = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; mark(); }); };
  slider.oninput = () => jump(+slider.value);
  const setZoom = (value) => {
    const keep = current;
    zoom = Math.min(3, Math.max(1, value));
    pages.forEach((box) => { release(box); box.style.width = zoom * 100 + "%"; near.unobserve(box); });
    jump(keep);
    pages.forEach((box) => near.observe(box));
  };
  const top = el("div", "vbar"), bottom = el("div", "vbar");
  const tools = el("div", "vtools");
  tools.append(button("chip", "🌙", () => stage.classList.toggle("night")), button("chip", "−", () => setZoom(zoom - 0.5)),
    button("chip", "＋", () => setZoom(zoom + 0.5)), button("chip", "✕", closeSheet));
  top.append(el("strong", "", item.title), tools);
  bottom.append(slider, count);
  view.replaceChildren(top, stage, bottom);
  view.hidden = false;
  hideSheet();
  pushLayer();
  viewerCleanup = () => { near.disconnect(); running.forEach((j) => j.cancel()); task.destroy(); };
  pages.forEach((box) => near.observe(box));
  jump(Math.min(store.get("page:" + item.id) || 1, pdf.numPages));
}

/* ===== إضافة المحتوى (مشرف) ===== */
const readBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(",")[1]);
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

function addForm(section) {
  const level = { year: profile.year, term: profile.term };
  const form = el("form");
  const title = el("input", "input"), file = el("input", "input"), kind = kindPicker(), examYear = el("input", "input");
  Object.assign(title, { placeholder: "العنوان", maxLength: 150 });
  Object.assign(file, { type: "file", accept: "application/pdf" });
  Object.assign(examYear, { placeholder: "سنة الامتحان (اختياري)", maxLength: 20 });
  file.onchange = () => { if (!title.value && file.files[0]) title.value = file.files[0].name.replace(/\.pdf$/i, ""); };
  const target = targetPicker(section, level, opened[section] || "");
  const save = el("button", "solid wide", "رفع ونشر");
  form.append(target.node, file, title, ...(section === "exams" ? [el("p", "mute", "نوع الامتحان"), kind, examYear] : []), save);
  form.onsubmit = async (event) => {
    event.preventDefault();
    const picked = file.files[0], name = title.value.trim();
    if (!picked) return toast("اختر ملف PDF");
    if (!name) return toast("اكتب العنوان");
    if (picked.size > MAX_MB * 1048576) return toast(`الحد الأقصى ${MAX_MB} ميجا للملف`);
    save.disabled = true;
    const path = `${levelPath(section, level)}/f${Date.now()}`;
    let uploaded = 0;
    try {
      const data = await readBase64(picked);
      const item = { ...(await pdfCover(data)), title: name, created: Date.now(), publishedAt: Date.now(), group: target.group(), size: picked.size, chunks: Math.ceil(data.length / CHUNK),
        ...(section === "exams" ? { kind: kind.dataset.value, examYear: examYear.value.trim() } : {}) };
      for (let i = 0; i < item.chunks; i++) {
        save.textContent = `جارٍ الرفع ${Math.round((i / item.chunks) * 100)}%`;
        await db.set(`${path}/chunks/${i}`, { data: data.slice(i * CHUNK, (i + 1) * CHUNK) });
        uploaded++;
      }
      await db.set(path, item);
      closeSheet();
      toast("تم النشر");
      renderSection(section);
      // كتب الكلية تُجهَّز للمساعد الذكي تلقائياً في الخلفية
      if (section === "books") autoPrepare();
    } catch (e) {
      for (let i = 0; i < uploaded; i++) db.del(`${path}/chunks/${i}`).catch(() => {});
      save.disabled = false;
      save.textContent = "رفع ونشر";
      toast("تعذر الرفع: " + (e.message || ""));
    }
  };
  openSheet(el("h2", "", "إضافة إلى " + SECTIONS[section][0]), form);
}

$("#fab").onclick = () => {
  const section = SECTION_OF[tab];
  if (section === "notes") return openSheet(el("h2", "", "ماذا تضيف؟"), button("solid wide", "✎ مذكرة مكتوبة", () => noteEditor()), button("wide ghost", "📄 من ملف HTML", () => importPage()));
  if (!isQuiz(section)) return addForm(section);
  const quiz = () => openEditor(section);
  openSheet(el("h2", "", "ماذا تضيف؟"), button("solid wide", "✎ اختبار تفاعلي", quiz), button("wide ghost", "📄 ملف PDF", () => addForm(section)));
};
