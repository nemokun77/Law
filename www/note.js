/* ===== المذكرات المكتوبة ===== */
const SCALES = '<svg viewBox="0 0 200 170" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M100 18v132M62 154h76M34 40h132M34 40 10 96h48zM166 40l-24 56h48zM10 96c4 24 44 24 48 0M142 96c4 24 44 24 48 0"/><circle cx="100" cy="14" r="8"/></svg>';

// نوع كل سطر من بدايته
function noteBlocks(body) {
  return body.split("\n").map((raw) => {
    const line = raw.trim();
    const plain = line.replace(/[\u064B-\u0652]/g, "");
    if (!line || line === "---") return { type: "gap", text: "" };
    if (line.startsWith("?? ")) return { type: "q", text: line.slice(3) };
    if (line.startsWith("### ")) return { type: "s", text: line.slice(4) };
    if (line.startsWith("## ")) return { type: "h", text: line.slice(3) };
    if (line.startsWith("# ")) return { type: "t", text: line.slice(2) };
    if (/^(س|سؤال[^:]{0,30}|مهم[^:]{0,12}):/.test(plain)) return { type: "q", text: line };
    if (/^(أولا|ثانيا|ثالثا|رابعا|خامسا|سادسا):/.test(plain) && line.length < 90) return { type: "h", text: line };
    return { type: "p", text: line };
  });
}

// النسخ المحفوظة داخل التطبيق، تُقرأ بدون إنترنت
const savedNotes = (path) => store.get("notes:" + path) || [];
function saveNote(path, note) {
  store.set("notes:" + path, [note, ...savedNotes(path).filter((n) => n.id !== note.id)]);
  return savedNotes(path).some((n) => n.id === note.id);
}
// يحدّث المحفوظ بأحدث تعديل ويحذف ما أخفاه المشرف
function syncNotes(path, items) {
  if (!savedNotes(path).length) return;
  store.set("notes:" + path, savedNotes(path).map((n) => items.find((i) => i.id === n.id) || n).filter((n) => n.published !== false));
}

// إصلاح شائع لنص منسوخ من PDF (تركيبات لا تأتي في العربية أصلاً)
const fixCopied = (text) => text.replace(/األ/g, "الأ").replace(/اإل/g, "الإ").replace(/اآل/g, "الآ").replace(/اال/g, "الا");

/* ===== تنقية المحتوى: يُسمح بالتنسيق فقط ===== */
const KEEP = new Set("P H1 H2 H3 H4 BLOCKQUOTE UL OL LI B STRONG I EM U S SPAN BR HR TABLE TBODY THEAD TR TD TH IMG".split(" "));
const DROP = new Set("SCRIPT STYLE META LINK TITLE IFRAME OBJECT SVG NOSCRIPT TEMPLATE".split(" "));
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d.,\s]+\)|[a-z]+)$/i;
function cleanNode(node, fix) {
  if (node.nodeType === 3) return [document.createTextNode(fix ? fixCopied(node.textContent) : node.textContent)];
  if (node.nodeType !== 1 || DROP.has(node.tagName.toUpperCase())) return [];
  const children = [...node.childNodes].flatMap((c) => cleanNode(c, fix));
  let tag = node.tagName;
  if (tag === "DIV") tag = children.some((c) => /^(P|DIV|H[1-4]|UL|OL|TABLE|BLOCKQUOTE)$/.test(c.tagName)) ? "" : "P";
  if (tag === "FONT") tag = "SPAN";
  if (!KEEP.has(tag)) return children;
  if (tag === "IMG" && !/^data:image\/(jpeg|png|webp|gif);base64,/.test(node.getAttribute("src") || "")) return [];
  const out = document.createElement(tag);
  if (tag === "IMG") out.src = node.getAttribute("src");
  const color = node.style.color || node.getAttribute("color") || "";
  if (COLOR.test(color)) out.style.color = color;
  if (COLOR.test(node.style.backgroundColor)) out.style.backgroundColor = node.style.backgroundColor;
  if (["center", "left", "right", "justify"].includes(node.style.textAlign)) out.style.textAlign = node.style.textAlign;
  if (tag === "SPAN" && /^(bold|[6-9]00)$/.test(node.style.fontWeight)) out.style.fontWeight = "800";
  if (tag === "BLOCKQUOTE" && ["def", "law", "exam", "frame", "double", "note", "sum"].includes(node.className)) out.className = node.className;
  if (tag === "HR" && ["break", "star"].includes(node.className)) out.className = node.className;
  if (tag === "OL" && /^\d{1,3}$/.test(node.getAttribute("start"))) out.setAttribute("start", node.getAttribute("start"));
  if (tag === "TD" || tag === "TH") ["colspan", "rowspan"].forEach((a) => /^\d{1,2}$/.test(node.getAttribute(a)) && out.setAttribute(a, node.getAttribute(a)));
  out.append(...children);
  return [out];
}
function cleanHtml(html, fix) {
  const box = document.createElement("div");
  box.append(...[...new DOMParser().parseFromString(html, "text/html").body.childNodes].flatMap((c) => cleanNode(c, fix)));
  return box.innerHTML;
}
// النص العادي (والمذكرات القديمة) يتحول إلى تنسيق
function textToHtml(text) {
  const box = document.createElement("div");
  const tags = { q: "h4", t: "h1", h: "h2", s: "h3", p: "p" };
  noteBlocks(text).forEach((b) => b.type !== "gap" && box.append(el(tags[b.type], "", b.text)));
  return box.innerHTML;
}
const noteHtml = (note) => (note.format === "html" ? cleanHtml(note.body || "") : textToHtml(note.body || ""));

/* ===== القارئ: صفحات كالمذكرة المطبوعة ===== */
const THEMES = [["", "☀️"], ["sepia", "📜"], ["night", "🌙"]];

// يقسم عنصراً طويلاً عند حدود الكلمات ويحافظ على تنسيقه
function splitNode(node, fits) {
  const points = [], walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) for (const m of walker.currentNode.textContent.matchAll(/\s+/g)) points.push([walker.currentNode, m.index]);
  const part = (from, to) => {
    const range = document.createRange(), copy = node.cloneNode(false);
    range.selectNodeContents(node);
    if (from) range.setStart(...from);
    if (to) range.setEnd(...to);
    copy.append(range.cloneContents());
    return copy;
  };
  let low = 0, high = points.length - 1, best = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (fits(part(null, points[mid]))) { best = mid; low = mid + 1; } else high = mid - 1;
  }
  return best < 0 ? null : [part(null, points[best]), part(points[best], null), best + 1];
}

// الجدول يُقسم بين الصفوف مع تكرار صف العناوين
function splitTable(table, fits) {
  const rows = [...table.rows], header = rows[0]?.cells[0]?.tagName === "TH" ? rows[0] : null;
  const make = (list) => {
    const copy = el("table"), body = el("tbody");
    body.append(...list.map((r) => r.cloneNode(true)));
    copy.append(body);
    return copy;
  };
  let take = rows.length - 1;
  while (take > (header ? 1 : 0) && !fits(make(rows.slice(0, take)))) take--;
  if (take <= (header ? 1 : 0)) return null;
  return [make(rows.slice(0, take)), make([...(header ? [header] : []), ...rows.slice(take)])];
}

function paginate(blocks, newPage) {
  let body = newPage();
  const over = () => body.scrollHeight > body.clientHeight + 1;
  const fits = (node) => { body.append(node); const ok = !over(); node.remove(); return ok; };
  const turn = () => {
    // العنوان لا يبقى وحيداً في آخر الصفحة
    const carry = [];
    while (body.children.length > 1 && body.lastElementChild.matches("h1,h2,h3,h4")) {
      carry.unshift(body.lastElementChild);
      body.lastElementChild.remove();
    }
    body = newPage();
    body.append(...carry);
  };
  const queue = [...blocks];
  while (queue.length) {
    const node = queue.shift();
    if (node.matches("hr.break")) { if (body.children.length) body = newPage(); continue; }
    body.append(node);
    if (!over()) continue;
    node.remove();
    let parts = null;
    if (node.tagName === "TABLE") parts = splitTable(node, fits);
    else if (node.textContent.trim() && !node.querySelector("img,table")) {
      parts = splitNode(node, fits);
      // لا تقسم لأجل كلمات قليلة
      if (parts && parts[2] < 6 && body.children.length) parts = null;
    }
    if (parts) {
      parts[0].classList.add("cont");
      body.append(parts[0]);
      queue.unshift(parts[1]);
      body = newPage();
    } else if (body.children.length) {
      turn();
      queue.unshift(node);
    } else {
      // عنصر أطول من الصفحة ولا يمكن تقسيمه: يُصغَّر ليبقى داخل الحدود
      body.append(node);
      node.style.zoom = Math.max(0.3, (body.clientHeight / body.scrollHeight) * 0.96);
      if (queue.length) body = newPage();
    }
  }
}

// يوزّع المذكرة على صفحات داخل stage، ويعيد الصفحات
function layoutPages(note, stage, size) {
  const source = el("div", "doc");
  source.innerHTML = noteHtml(note);
  const blocks = [...source.childNodes].map((n) => {
    if (n.nodeType === 1 && !n.matches("b,strong,i,em,u,s,span,br,img")) return n;
    const p = el("p");
    p.append(n);
    return p;
  }).filter((n) => n.textContent.trim() || n.matches("hr,table") || n.querySelector("img"));
  if (note.title && blocks[0]?.textContent.trim() !== note.title) blocks.unshift(el("h1", "", note.title));
  const slots = [];
  stage.replaceChildren();
  stage.style.fontSize = size + "px";
  paginate(blocks, () => {
    const slot = el("div", "slot"), sheet = el("div", "paper"), mark = el("div", "mark"), body = el("div", "doc pbody");
    mark.innerHTML = SCALES;
    mark.append(el("b", "", "قانوني"));
    sheet.append(mark, body, el("div", "pnum", String(slots.length + 1)));
    slot.append(sheet);
    stage.append(slot);
    slots.push(slot);
    return body;
  });
  return slots;
}

// الخطوط والصور يجب أن تكتمل قبل القياس
function noteReady(note) {
  const probe = el("div");
  probe.innerHTML = noteHtml(note);
  return Promise.all([document.fonts.load("700 16px NoteBody", "مذكرة"), document.fonts.load("800 16px NoteBody", "مذكرة"),
    ...[...probe.querySelectorAll("img")].map((i) => i.decode())]).catch(() => {}).then(() => document.fonts.ready);
}

// عدد صفحات المذكرة على هذا الجهاز (يُعرض على الغلاف)
async function countPages(note) {
  const size = store.get("noteSize") || 16, view = getComputedStyle($("#viewer"));
  const width = innerWidth, height = innerHeight - parseFloat(view.paddingTop) - parseFloat(view.paddingBottom);
  const key = `pages:${note.id}:${size}:${width}x${Math.round(height)}:${(note.body || "").length}:${note.title}`;
  if (store.get(key)) return store.get(key);
  await noteReady(note);
  const host = el("div", "book-pages measure");
  Object.assign(host.style, { width: width + "px", height: height + "px" });
  document.body.append(host);
  const total = layoutPages(note, host, size).length;
  host.remove();
  store.set(key, total);
  return total;
}

async function noteThumb(note) {
  await noteReady(note);
  const host = el("div", "book-pages measure");
  Object.assign(host.style, { width: "360px", height: "480px" });
  document.body.append(host);
  const paper = layoutPages(note, host, 14)[0].firstChild;
  const mini = el("div", "book-pages mini");
  mini.style.fontSize = "14px";
  mini.append(paper);
  host.remove();
  return mini;
}

function openNote(note) {
  const ticket = ++viewerTicket;
  viewerCleanup?.();
  const view = $("#viewer"), stage = el("div", "stage book-pages"), pill = el("div", "readpill"), toc = el("div", "toc");
  let size = store.get("noteSize") || 16, theme = store.get("noteTheme") || 0, current = note.id ? store.get("notepage:" + note.id) || 0 : 0;
  let slots = [], hideTimer = 0, sizeKey = "", built = false;
  const counter = el("span", "count");
  const show_ = (visible) => {
    clearTimeout(hideTimer);
    pill.classList.toggle("off", !visible);
    if (!visible) toc.hidden = true;
  };
  const go = (index, smooth) => {
    current = Math.max(0, Math.min(slots.length - 1, index));
    stage.scrollTo({ top: slots[current]?.offsetTop || 0, behavior: smooth ? "smooth" : "auto" });
    counter.textContent = `${current + 1} / ${slots.length}`;
  };
  const build = (keep) => {
    slots = layoutPages(note, stage, size);
    const titles = [];
    slots.forEach((slot, i) => slot.querySelectorAll("h1,h2,h4").forEach((h) => titles.push([h, i])));
    toc.replaceChildren(el("b", "", "فهرس المذكرة"), ...titles.map(([h, i]) => button(h.tagName.toLowerCase(), `${h.textContent} · ${i + 1}`, () => { toc.hidden = true; go(i); })));
    sizeKey = `${stage.clientWidth}x${stage.clientHeight}`;
    built = true;
    go(keep);
  };
  const apply = () => {
    view.classList.remove("sepia", "night");
    if (THEMES[theme][0]) view.classList.add(THEMES[theme][0]);
    themeButton.textContent = THEMES[theme][1];
  };
  // يحافظ على نفس الموضع تقريباً عند تغيير الحجم
  const rebuild = () => { const at = slots.length ? current / slots.length : 0; build(0); go(Math.round(at * slots.length)); };
  const resize = (by) => () => { size = Math.min(24, Math.max(13, size + by)); store.set("noteSize", size); rebuild(); };
  const themeButton = button("", "", () => { theme = (theme + 1) % THEMES.length; store.set("noteTheme", theme); apply(); });
  pill.append(button("", "✕", closeSheet), button("", "☰", () => (toc.hidden = !toc.hidden)), counter,
    button("", "أ−", resize(-1)), button("", "أ+", resize(1)), themeButton);
  toc.hidden = true;

  // لمسة على الصفحة تُظهر الأدوات أو تخفيها
  stage.onclick = () => show_(pill.classList.contains("off"));
  stage.onscroll = () => {
    if (!slots.length) return;
    const line = stage.scrollTop + stage.clientHeight / 2;
    current = Math.max(0, slots.findLastIndex((slot) => slot.offsetTop <= line));
    counter.textContent = `${current + 1} / ${slots.length}`;
    if (note.id) store.set("notepage:" + note.id, current);
  };
  // منع النسخ والتحديد
  ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach((type) => stage.addEventListener(type, (e) => e.preventDefault()));
  view.classList.add("reading");
  view.replaceChildren(stage, toc, pill);
  view.hidden = false;
  apply();
  pushLayer();
  const onResize = () => { if (`${stage.clientWidth}x${stage.clientHeight}` !== sizeKey) rebuild(); };
  viewerCleanup = () => {
    clearTimeout(hideTimer);
    removeEventListener("resize", onResize);
    document.fonts.removeEventListener("loadingdone", rebuild);
    view.classList.remove("reading", "sepia", "night");
  };
  noteReady(note).then(() => {
    if (ticket !== viewerTicket) return;
    build(current);
    addEventListener("resize", onResize);
    document.fonts.addEventListener("loadingdone", rebuild);
    hideTimer = setTimeout(() => show_(false), 3000);
  });
}

/* ===== محرر المشرف (مثل Word) ===== */
function shrinkPicture(file) {
  return new Promise((done, fail) => {
    const image = new Image(), url = URL.createObjectURL(file);
    image.onload = () => {
      const scale = Math.min(1, 900 / Math.max(image.width, image.height)), canvas = el("canvas");
      canvas.width = image.width * scale;
      canvas.height = image.height * scale;
      const paint = canvas.getContext("2d");
      paint.fillStyle = "#fff";
      paint.fillRect(0, 0, canvas.width, canvas.height);
      paint.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      done(canvas.toDataURL("image/jpeg", 0.7));
    };
    image.onerror = fail;
    image.src = url;
  });
}

// ملف JSON يتحول إلى مذكرة جاهزة للمراجعة في المحرر
const JSON_TYPES = {
  question: "h4", "سؤال": "h4", title: "h1", "عنوان رئيسي": "h1", heading: "h2", "عنوان": "h2", subheading: "h3", "عنوان فرعي": "h3",
  text: "p", "نص": "p", list: "ul", "نقاط": "ul", numbered: "ol", "ترقيم": "ol", table: "table", "جدول": "table",
  definition: "def", "تعريف": "def", law: "law", "مادة": "law", exam: "exam", "مهم": "exam", note: "note", "ملاحظة": "note",
  summary: "sum", "خلاصة": "sum", frame: "frame", "إطار": "frame", double: "double", "إطار مزدوج": "double",
  separator: "star", "زخرفة": "star", pagebreak: "break", "صفحة جديدة": "break",
};
function jsonToHtml(blocks) {
  const box = document.createElement("div");
  const list = (value) => (Array.isArray(value) ? value : []);
  const add = (kind, item, text) => {
    let node;
    if (kind === "star" || kind === "break") node = el("hr", kind);
    else if (kind === "ul" || kind === "ol") {
      node = el(kind);
      node.append(...list(item.items).map((x) => el("li", "", String(x?.text ?? x))));
    } else if (kind === "table") {
      node = el("table");
      const body = el("tbody");
      list(item.rows).forEach((cells, r) => {
        const row = el("tr");
        row.append(...list(cells).map((x) => el(r ? "td" : "th", "", String(x))));
        body.append(row);
      });
      node.append(body);
    } else {
      node = ["h1", "h2", "h3", "h4", "p"].includes(kind) ? el(kind) : el("blockquote", kind);
      text.split("\n").forEach((line, n) => node.append(...(n ? [el("br"), line] : [line])));
    }
    if (node.tagName === "HR" || node.textContent.trim()) box.append(node);
  };
  // يقبل أي شكل: كل نص داخل الملف يظهر في المذكرة
  const META = new Set("type id style color align level page pages pageNumber page_number number order index format lang language version created date".split(" "));
  const HEADS = ["heading", "title", "subtitle", "header", "name", "chapter", "section"];
  const BODY = ["text", "content", "body", "value", "paragraph", "description", "answer"];
  // أسماء عربية ومختصرة للمفاتيح المعروفة
  const ALIAS = { "عنوان": "title", "العنوان": "title", "السؤال": "question", "سؤال": "question", q: "question",
    "الإجابة": "answer", "الاجابة": "answer", "إجابة": "answer", a: "answer", "المحتوى": "content", "النص": "text", "نص": "text", "الشرح": "content" };
  const walk = (block, top) => {
    if (typeof block === "string" || typeof block === "number") return add("p", {}, String(block));
    if (Array.isArray(block)) return block.forEach((x) => walk(x));
    if (!block || typeof block !== "object") return;
    block = Object.fromEntries(Object.entries(block).map(([key, value]) => [ALIAS[key.trim()] || key, value]));
    const name = String(block.type || "").trim().toLowerCase();
    const kind = JSON_TYPES[name] || (block.rows ? "table" : block.items ? "ul" : "p");
    // بيانات وصفية تُتجاهل فقط إن كانت قيمة مفردة، لا قائمة نصوص
    const used = new Set([...META].filter((key) => typeof block[key] !== "object"));
    if (kind === "star" || kind === "break") add(kind, block, "");
    if (top) used.add("title");
    if (block.question != null && typeof block.question !== "object") { add("h4", block, String(block.question)); used.add("question"); }
    HEADS.forEach((key) => {
      if (used.has(key) || typeof block[key] !== "string") return;
      add(kind !== "p" && !["ul", "ol", "table"].includes(kind) && BODY.every((b) => block[b] == null) ? kind : "h2", block, block[key]);
      used.add(key);
    });
    if (kind === "table") { add(kind, { rows: [...(block.headers ? [block.headers] : []), ...list(block.rows)] }, ""); used.add("rows").add("headers"); }
    if ((kind === "ul" || kind === "ol") && block.items) { add(kind, block, ""); used.add("items"); }
    Object.entries(block).forEach(([key, value]) => {
      if (used.has(key) || value == null || typeof value === "boolean") return;
      if (BODY.includes(key) && typeof value !== "object") return add(key === "answer" ? "p" : kind, block, String(value));
      // المفتاح العربي يعتبر عنواناً لما تحته
      if (/[\u0600-\u06FF]/.test(key)) add("h2", block, key);
      walk(value);
    });
  };
  walk(blocks, true);
  return box.innerHTML;
}

// يصلح الأخطاء الشائعة: نص حول الملف، فواصل زائدة، أسطر داخل النص، علامات تنصيص مائلة
function parseJson(raw) {
  const start = raw.search(/[[{]/), end = Math.max(raw.lastIndexOf("}"), raw.lastIndexOf("]"));
  if (start < 0 || end < start) throw new Error("لم أجد JSON داخل الملف");
  const text = raw.slice(start, end + 1);
  const repair = (value) => value
    .replace(/"(?:[^"\\]|\\.)*"/g, (part) => part.replace(/\r?\n/g, "\\n").replace(/\t/g, " "))
    .replace(/,(\s*[}\]])/g, "$1");
  for (const attempt of [text, repair(text), repair(text.replace(/[“”„]/g, '"'))]) {
    try { return JSON.parse(attempt); } catch {}
  }
  throw new Error("الملف ليس JSON صحيحاً، تأكد من الأقواس وعلامات التنصيص");
}
function noteFromJson(raw, name) {
  if (!raw.trim()) throw new Error("الملف أو خانة اللصق فارغة");
  // نص عادي بدون أقواس JSON يتحول إلى مذكرة مباشرة
  if (!/^\s*(```(json)?\s*)?[[{]/.test(raw) && !/[{[]\s*["“{]/.test(raw)) {
    return { title: name || "مذكرة جديدة", body: textToHtml(fixCopied(raw)), format: "html" };
  }
  const data = parseJson(raw);
  const body = jsonToHtml(data);
  if (!body) throw new Error("الملف لا يحتوي على أي نص، تأكد أنك اخترت ملف المذكرة");
  return { title: String(data.title || data["عنوان"] || data["العنوان"] || name || "مذكرة جديدة").slice(0, 120), body, format: "html" };
}
async function readJson(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  return noteFromJson(new TextDecoder(encoding).decode(bytes), file.name.replace(/\.(json|txt)$/i, ""));
}
const JSON_SAMPLE = {
  title: "الجنسية",
  blocks: [
    { type: "question", text: "س: أشرح في مبدأ حرية الدولة في تنظيم جنسيتها؟" },
    { type: "text", text: "الجنسية هي أداة تحديد عنصر الشعب في الدولة." },
    { type: "heading", text: "النتائج المترتبة على المبدأ:" },
    { type: "numbered", items: ["احترام تشريعات الدول الأخرى.", "لا يتصور تنازع القوانين في الجنسية."] },
    { type: "definition", text: "الجنسية: رابطة قانونية وسياسية بين الفرد والدولة." },
    { type: "table", rows: [["الحالة", "المدة"], ["الغش", "عشر سنوات"]] },
    { type: "pagebreak" },
    { type: "summary", text: "حرية الدولة ليست مطلقة." },
  ],
};
function importJson() {
  const input = el("input", "input"), area = el("textarea", "input"), problem = el("p", "answer");
  // بدون accept: بعض هواتف أندرويد تمنع اختيار ملفات json
  input.type = "file";
  Object.assign(area, { rows: 5, placeholder: "أو الصق محتوى الملف هنا", dir: "auto" });
  problem.hidden = true;
  const open = async (make) => {
    try {
      const note = await make();
      if (new Blob([note.body]).size > 900000) throw new Error("المذكرة كبيرة جداً، قسّمها");
      noteEditor(null, note);
      dirty = true;
      toast("راجع المذكرة ثم اضغط نشر");
    } catch (e) {
      // الخطأ يبقى ظاهراً داخل النافذة
      problem.hidden = false;
      problem.textContent = "⚠️ " + (e.message || "تعذر قراءة الملف");
    }
  };
  input.onchange = () => {
    const file = input.files[0];
    if (file) open(() => readJson(file)).finally(() => (input.value = ""));
  };
  const copy = button("wide ghost", "📋 نسخ مثال لشكل الملف", async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(JSON_SAMPLE, null, 2)); toast("تم النسخ"); } catch { toast("تعذر النسخ"); }
  });
  openSheet(el("h2", "", "مذكرة من ملف JSON"), input, area,
    button("solid wide", "تحويل النص الملصوق", () => open(() => noteFromJson(area.value, ""))), problem, copy);
}

function noteEditor(note, seed) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const draft = note || seed ? null : store.get("noteDraft");
  const source = note || seed || draft || {};
  const title = el("input", "doctitle"), doc = el("div", "doc"), status = el("p", "docstatus");
  Object.assign(title, { placeholder: "مذكرة بدون عنوان", value: source.title || "", maxLength: 120 });
  doc.contentEditable = "true";
  doc.dir = "rtl";
  doc.dataset.hint = "ابدأ الكتابة هنا، أو الصق من Word ومستندات جوجل...";
  doc.innerHTML = source.body ? noteHtml(source) : "<p><br></p>";
  const read = () => ({ title: title.value.trim(), body: cleanHtml(doc.innerHTML), format: "html" });
  const count = () => (status.textContent = `${doc.textContent.trim().split(/\s+/).filter(Boolean).length} كلمة`);
  let timer = 0;
  const changed = () => {
    dirty = true;
    count();
    clearTimeout(timer);
    if (!note) timer = setTimeout(() => { store.set("noteDraft", read()); status.textContent += " · حُفظت المسودة"; }, 800);
  };
  title.oninput = doc.oninput = changed;

  // آخر موضع للمؤشر داخل الورقة
  let range = null;
  const remember = () => {
    const now = getSelection();
    if (now.rangeCount && doc.contains(now.anchorNode)) range = now.getRangeAt(0).cloneRange();
  };
  doc.onkeyup = doc.onmouseup = doc.ontouchend = doc.onblur = remember;
  const restore = () => {
    doc.focus();
    if (!range || !doc.contains(range.startContainer)) return;
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  };
  const run = (command, value = null) => {
    restore();
    document.execCommand("styleWithCSS", false, true);
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand(command, false, value);
    remember();
    changed();
  };
  const at = (selector) => {
    const node = range?.startContainer;
    const found = (node?.nodeType === 3 ? node.parentElement : node)?.closest(selector);
    return found && doc.contains(found) ? found : null;
  };
  const block = (tag, kind) => () => {
    run("formatBlock", tag);
    const quote = at("blockquote");
    if (tag === "blockquote" && quote) quote.className = kind;
    changed();
  };
  const tool = (label, hint, action, cls = "") => {
    const b = button(cls, label, action);
    b.title = hint;
    b.onmousedown = (e) => e.preventDefault();
    return b;
  };
  const table = () => {
    const row = (cell) => `<tr>${`<${cell}><br></${cell}>`.repeat(2)}</tr>`;
    run("insertHTML", `<table><tbody>${row("th")}${row("td")}${row("td")}</tbody></table><p><br></p>`);
  };
  const addRow = () => {
    const row = at("tr");
    if (!row) return toast("ضع المؤشر داخل الجدول أولاً");
    const next = el("tr");
    [...row.cells].forEach(() => { const cell = el("td"); cell.append(el("br")); next.append(cell); });
    row.after(next);
    changed();
  };
  const addColumn = () => {
    const grid = at("table");
    if (!grid) return toast("ضع المؤشر داخل الجدول أولاً");
    [...grid.rows].forEach((row) => { const cell = el(row.cells[0]?.tagName || "td"); cell.append(el("br")); row.append(cell); });
    changed();
  };
  const picker = el("input");
  Object.assign(picker, { type: "file", accept: "image/*", hidden: true });
  picker.onchange = async () => {
    if (!picker.files[0]) return;
    try {
      const data = await shrinkPicture(picker.files[0]);
      run("insertHTML", `<p><img src="${data}"></p><p><br></p>`);
    } catch { toast("تعذر إدراج الصورة"); }
    picker.value = "";
  };

  // لوحة الأدوات أسفل الشاشة: أربعة أقسام بأزرار كبيرة
  const item = (icon, label, action, cls = "") => {
    const b = tool("", label, action, cls);
    b.append(el("i", "", icon), el("span", "", label));
    return b;
  };
  const color = (hex, name) => { const b = item("A", name, () => run("foreColor", hex)); b.style.color = hex; return b; };
  const box = (icon, label, kind) => item(icon, label, block("blockquote", kind), "box-" + kind);
  const sets = [
    ["✍️ النص", [item("❓", "سؤال", block("h4"), "red"), item("📝", "سؤال امتحان", () => run("insertHTML", "<h4>سؤال في الامتحان: </h4>"), "red"),
      item("H1", "عنوان رئيسي", block("h1"), "navy"), item("H2", "عنوان", block("h2"), "blue"), item("H3", "عنوان فرعي", block("h3"), "green"), item("¶", "نص عادي", block("p"))]],
    ["🎨 التنسيق", [item("B", "عريض", () => run("bold")), item("U̲", "تسطير", () => run("underline")), item("🖍", "تظليل", () => run("hiliteColor", "#fff27a")),
      item("⌫", "مسح التنسيق", () => { run("removeFormat"); run("formatBlock", "p"); }), color("#d0121b", "أحمر"), color("#1f55a5", "أزرق"), color("#1e8a4c", "أخضر"), color("#000000", "أسود"),
      item("•", "نقاط", () => run("insertUnorderedList")), item("١.", "ترقيم", () => run("insertOrderedList")), item("⇥", "يمين", () => run("justifyRight")), item("↔", "توسيط", () => run("justifyCenter"))]],
    ["🖼 الإطارات", [box("▭", "إطار", "frame"), box("▣", "إطار مزدوج", "double"), box("📘", "تعريف", "def"), box("⚖", "مادة قانونية", "law"),
      box("⭐", "مهم للامتحان", "exam"), box("✎", "ملاحظة", "note"), box("✔", "الخلاصة", "sum")]],
    ["➕ إدراج", [item("▦", "جدول", table), item("↧", "صف جديد", addRow), item("↤", "عمود جديد", addColumn), item("🖼", "صورة", () => { remember(); picker.click(); }),
      item("―", "خط فاصل", () => run("insertHorizontalRule")), item("❖", "زخرفة", () => run("insertHTML", '<hr class="star"><p><br></p>')),
      item("⤓", "صفحة جديدة", () => run("insertHTML", '<hr class="break"><p><br></p>'))]],
  ];
  const dock = el("div", "wdock"), panel = el("div", "wpanel"), tabs = el("div", "wtabs");
  const openSet = (index) => {
    panel.replaceChildren(...sets[index][1]);
    [...tabs.children].forEach((t, i) => t.classList.toggle("on", i === index));
  };
  tabs.append(...sets.map(([name], i) => tool(name, name, () => openSet(i))));
  dock.append(tabs, panel);
  openSet(0);

  doc.onpaste = (e) => {
    e.preventDefault();
    const rich = e.clipboardData.getData("text/html"), plain = e.clipboardData.getData("text/plain");
    const html = rich ? cleanHtml(rich, true) : plain.includes("\n") ? textToHtml(fixCopied(plain)) : null;
    if (html === null) document.execCommand("insertText", false, fixCopied(plain));
    else document.execCommand("insertHTML", false, html);
    changed();
  };

  const save = (published) => async () => {
    const data = read();
    if (!data.title || !(doc.textContent.trim() || doc.querySelector("img"))) return toast("اكتب اسم المذكرة ونصها");
    if (new Blob([data.body]).size > 900000) return toast("المذكرة كبيرة جداً، قلل الصور أو قسمها");
    try {
      await db.set(`${levelPath("notes", devLevel)}/${note?.id || "t" + Date.now()}`, { ...data, created: note?.created || Date.now(), published });
    } catch { return toast("تعذر الحفظ، تأكد من الإنترنت"); }
    clearTimeout(timer);
    if (!note) store.set("noteDraft", null);
    toast(`${published ? "نُشرت" : "حُفظت كمسودة"} · ${levelName(devLevel)}`);
    closeEditor();
  };
  const top = el("div", "wbar");
  const actions = el("div", "wactions");
  actions.append(tool("↶", "تراجع", () => run("undo")), tool("↷", "إعادة", () => run("redo")), status,
    button("", "👁 معاينة", () => openNote(read())), button("", "💾 مسودة", save(false)));
  const bar = el("div", "wtitle");
  bar.append(button("", "✕", () => leaveEditor() && closeEditor()), title, button("publish", "نشر", save(true)));
  top.append(bar, actions, dock);
  const sheet = el("div", "wsheet");
  sheet.append(doc);
  const writer = el("div", "writer");
  writer.append(top, sheet, picker);
  $("#editorBody").replaceChildren(writer);
  count();
  dirty = false;
  $("#editor").scrollTop = 0;
}

function showNote(section, level, note) {
  const path = `${levelPath(section, level)}/${note.id}`;
  const read = () => {
    track(`فتح "${note.title}"`);
    const fresh = !savedNotes(levelPath(section, level)).some((n) => n.id === note.id);
    if (!saveNote(levelPath(section, level), note)) toast("تعذر الحفظ: مساحة التطبيق ممتلئة");
    else if (fresh) { toast("تم تنزيل المذكرة داخل التطبيق"); renderSection(section, true); }
    openNote(note);
  };
  if (!isAdmin) return read();
  const { id, ...data } = note;
  const live = note.published !== false;
  const act = (run) => async () => { try { await run(); } catch { toast("تعذر تنفيذ العملية"); } };
  const done = (message) => { closeSheet(); toast(message); renderSection(section, true); };
  openSheet(el("h2", "", note.title), el("p", "mute", live ? "مذكرة منشورة" : "مسودة"),
    button("solid wide", "📖 قراءة", () => { $("#sheet").classList.remove("open"); $("#shade").hidden = true; read(); }),
    button("wide ghost", "✎ تعديل", () => noteEditor(note)),
    button("wide ghost", live ? "إخفاء عن الطلاب" : "نشر للطلاب", act(async () => { await db.set(path, { ...data, published: !live }); done(live ? "أُخفيت" : "نُشرت"); })),
    button("wide ghost", "🗑 حذف", act(async () => {
      if (!confirm(`حذف "${note.title}" نهائياً؟`)) return;
      await db.del(path);
      done("تم الحذف");
    })));
}
