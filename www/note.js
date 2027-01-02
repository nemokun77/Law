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
  if (note.format === "page") return openPage(note);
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

/* ===== مذكرة من ملف HTML: تُعرض بتصميمها كما هو ===== */
const PAGE_LIMIT = 900000;
async function decodeText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1256").decode(bytes); }
}
// يبقى التصميم كاملاً، وتُزال السكربتات والروابط فقط
function cleanPage(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,iframe,object,embed,base,meta[http-equiv],meta[charset]").forEach((n) => n.remove());
  doc.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => (/^on/i.test(a.name) || a.name === "href" && n.tagName !== "LINK") && n.removeAttribute(a.name)));
  return "<!doctype html>" + doc.documentElement.outerHTML;
}
// إطار معزول: لا يعمل داخله أي سكربت
function pageFrame(html, editable) {
  const frame = el("iframe", "pageframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  const guard = editable ? "<style data-app>img{max-width:100%}body{outline:0}</style>"
    : "<style data-app>*{-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important}img{max-width:100%}</style>";
  frame.srcdoc = html.replace(/<\/head>/i, () => guard + "</head>");
  return frame;
}
// يزيل الهوامش حول الصفحات لتملأ الشاشة مثل PDF
// إطار حول كل صفحة ورقمها في منتصف الأسفل
function frameSheet(sheet) {
  const view = sheet.ownerDocument.defaultView, now = view.getComputedStyle(sheet);
  const set = (key, value) => sheet.style.setProperty(key, value, "important");
  set("box-sizing", "border-box");
  set("position", "relative");
  if (parseFloat(now.borderTopWidth) < 1 || parseFloat(now.borderBottomWidth) < 1 || parseFloat(now.borderLeftWidth) < 1) set("border", "6px double #1f55a5");
  ["top", "left", "right"].forEach((side) => set("padding-" + side, Math.max(16, parseFloat(now.getPropertyValue("padding-" + side))) + "px"));
  set("padding-bottom", Math.max(16, parseFloat(now.paddingBottom)) + 30 + "px");
}
function numberSheets(doc) {
  doc.querySelectorAll("[data-sheet]").forEach((sheet, i) => {
    const number = doc.createElement("div");
    number.setAttribute("data-num", "");
    number.textContent = i + 1;
    number.style.cssText = "all:initial;position:absolute;left:0;right:0;bottom:8px;text-align:center;font:800 14px sans-serif;color:#000;direction:ltr";
    sheet.append(number);
  });
}
function fillSheets(doc) {
  const set = (node, values) => Object.entries(values).forEach(([key, value]) => node.style.setProperty(key, value, "important"));
  const sheets = [...doc.querySelectorAll("[data-sheet]")];
  if (!sheets.length) return;
  const width = Math.max(...sheets.map((sheet) => sheet.offsetWidth));
  sheets.forEach((sheet) => {
    set(sheet, { "box-sizing": "border-box", width: width + "px", "max-width": "none", "margin-left": "0", "margin-right": "0", "border-radius": "0" });
    for (let node = sheet.parentElement; node; node = node.parentElement) set(node, { margin: "0", padding: "0", border: "0", width: width + "px", "min-width": "0", "max-width": "none" });
  });
}

// يقسم تصميم HTML الطويل إلى صفحات A4 بنفس تنسيق صندوقه، ويعيد عدد الصفحات
const A4 = 297 / 210, PAGE_WIDTH = 794;
// أرقام الصفحات المكتوبة داخل الملف تُزال لأن التطبيق يرقّم بنفسه
const PAGE_NO = /^\s*(?:صفحة|صـ?|page|p\.?)?\s*[-–—([|]*\s*[\d٠-٩]{1,3}(?:\s*(?:\/|من|of)\s*[\d٠-٩]{1,3})?\s*[-–—)\]|]*\s*$/i;
function dropPageNumbers(root) {
  root.querySelectorAll("div,p,span,header,footer,small,b,strong").forEach((n) => {
    if (n.closest("table,li,ol,ul") || n.querySelector("img,table") || !PAGE_NO.test(n.textContent)) return;
    const named = /num|page|pg|folio|foot|head/i.test(`${n.tagName} ${n.className} ${n.id}`);
    const wrapper = n.parentElement, edge = /page|sheet|صفحة/i.test(wrapper.className) && (wrapper.firstElementChild === n || wrapper.lastElementChild === n);
    if (named || edge) n.remove();
  });
}
function paginateFrame(frame) {
  const doc = frame.contentDocument;
  if (!doc?.body || !frame.clientWidth) return 0;
  if (doc.body.dataset.pages) return +doc.body.dataset.pages;
  const style = (node) => frame.contentWindow.getComputedStyle(node);
  const elements = (node) => [...node.children].filter((c) => !/^(STYLE|LINK|TEMPLATE)$/.test(c.tagName));
  // التصميمات ذات الأعمدة تبقى كما هي حتى لا تتشوه
  const columns = (node) => /grid/.test(style(node).display) || (/flex/.test(style(node).display) && !style(node).flexDirection.startsWith("column"));
  const split = (box) => {
    if (columns(box)) return 0;
    const isBody = box === doc.body;
    const blocks = [...box.childNodes].flatMap((n) => {
      if (n.nodeType === 1) return /^(STYLE|LINK|TEMPLATE|BR)$/.test(n.tagName) ? [] : [n];
      if (n.nodeType !== 3 || !n.textContent.trim()) return [];
      const p = doc.createElement("p");
      p.textContent = n.textContent;
      return [p];
    });
    // صندوق كبير فيه جدول أو صورة يُفك إلى عناصره
    for (let i = 0; i < blocks.length; i++) {
      const b = blocks[i];
      if (b.tagName !== "TABLE" && b.offsetHeight > box.offsetWidth * A4 * 0.9 && b.querySelector("img,table") && !columns(b)) blocks.splice(i--, 1, ...elements(b));
    }
    const width = PAGE_WIDTH, sheets = [];
    blocks.forEach((b) => b.remove());
    const marker = doc.createComment("");
    if (isBody) box.append(marker); else box.before(marker);
    paginate(blocks, () => {
      const sheet = isBody ? doc.createElement("div") : box.cloneNode(false);
      if (sheets.length) sheet.removeAttribute("id");
      const set = (key, value) => sheet.style.setProperty(key, value, "important");
      set("box-sizing", "border-box");
      set("width", width + "px");
      set("height", Math.round(width * A4) + "px");
      set("min-height", "0");
      set("max-height", "none");
      set("max-width", "none");
      set("overflow", "hidden");
      set("margin-top", "0");
      set("margin-bottom", "14px");
      set("box-shadow", "0 0 0 1px #c9c9d1");
      if (isBody) set("padding", "16px");
      if (style(sheet).display === "inline") set("display", "flow-root");
      sheet.setAttribute("data-sheet", "");
      marker.before(sheet);
      frameSheet(sheet);
      // هامش أمان: تكبير الشاشة يغيّر التفاف السطور قليلاً
      sheet.dataset.pad = sheet.style.paddingBottom;
      set("padding-bottom", parseFloat(style(sheet).paddingBottom) + 32 + "px");
      sheets.push(sheet);
      return sheet;
    });
    marker.remove();
    sheets.forEach((sheet) => { sheet.style.paddingBottom = sheet.dataset.pad; delete sheet.dataset.pad; });
    if (!isBody) box.remove();
    return sheets.length;
  };
  let root = doc.body;
  while (elements(root).length === 1 && elements(elements(root)[0]).length) root = elements(root)[0];
  dropPageNumbers(doc.body);
  // صفحات التصميم الأصلية تُدمج ثم تُقسم من جديد حتى لا تبقى فراغات
  const kids = elements(root);
  const isPage = (k) => elements(k).length && (/page|sheet|a4|صفحة/i.test(`${k.className} ${k.id}`) ||
    /page|always/.test(style(k).breakAfter + style(k).breakBefore) || k.offsetHeight > k.offsetWidth * 1.1);
  if (kids.length > 1 && kids.every(isPage)) {
    kids.slice(1).forEach((k) => { kids[0].append(...k.childNodes); k.remove(); });
    root = kids[0];
  }
  let total = split(root);
  if (!total) {
    // تصميم الأعمدة: كل قسم صفحة كما هو
    const sheets = elements(root).length ? elements(root) : [root];
    sheets.forEach((k) => { k.setAttribute("data-sheet", ""); frameSheet(k); });
    total = sheets.length;
  }
  fillSheets(doc);
  numberSheets(doc);
  doc.body.dataset.pages = total;
  return total;
}
async function preparePage(frame) {
  await frame.contentDocument?.fonts?.ready;
  return paginateFrame(frame);
}

// يصغّر التصميم العريض ليناسب الشاشة
function fitFrame(frame, zoom = 1) {
  const doc = frame.contentDocument, root = doc?.documentElement;
  if (!root || !frame.clientWidth) return;
  root.style.zoom = 1;
  const sheet = doc.querySelector("[data-sheet]");
  const width = sheet ? sheet.offsetWidth : Math.max(root.scrollWidth, doc.body.scrollWidth);
  // الصفحة الأضيق من الشاشة تُكبَّر، والأعرض تُصغَّر
  root.style.zoom = (sheet ? frame.clientWidth / width : Math.min(1, frame.clientWidth / width)) * zoom;
}

function openPage(note) {
  viewerTicket++;
  viewerCleanup?.();
  const view = $("#viewer"), stage = el("div", "stage pagestage"), frame = pageFrame(note.body), mark = el("div", "mark"), pill = el("div", "readpill");
  let zoom = 1;
  const resize = (by) => () => { zoom = Math.min(3, Math.max(0.5, zoom + by)); fitFrame(frame, zoom); };
  const fit = () => fitFrame(frame, zoom);
  frame.onload = () => preparePage(frame).then(fit);
  mark.innerHTML = SCALES;
  mark.append(el("b", "", "قانوني"));
  pill.append(button("", "✕", closeSheet), button("", "－", resize(-0.25)), button("", "＋", resize(0.25)));
  stage.append(frame);
  view.classList.add("reading");
  view.replaceChildren(stage, mark, pill);
  view.hidden = false;
  addEventListener("resize", fit);
  viewerCleanup = () => { removeEventListener("resize", fit); view.classList.remove("reading"); };
  pushLayer();
}

// تنسيق الملحقات المضافة من المحرر، ويُحفظ داخل الملف
const EXTRA_CSS = [
  ".qn-q{color:#d0121b;text-align:center;background:#dcdcdc;border:1.5px solid #333;padding:.25em .5em;text-decoration:underline}",
  ".qn-h1{color:#1f55a5;text-decoration:underline}.qn-h2{color:#2b78c5;text-decoration:underline}.qn-h3{color:#1e8a4c;text-decoration:underline}",
  "blockquote[class^=qn-]{margin:.6em 0;padding:.45em .7em;border:1.5px solid #1f55a5}",
  "blockquote[class^=qn-]::before{display:block;font-size:.75em;font-weight:800}",
  "blockquote.qn-double{border:5px double #1f55a5}",
  "blockquote.qn-def{border:2px solid #2b78c5;background:#eef5fd}blockquote.qn-def::before{content:'📘 تعريف';color:#1f55a5}",
  "blockquote.qn-law{border:4px double #7a5b16;background:#fbf5e6}blockquote.qn-law::before{content:'⚖ مادة قانونية';color:#7a5b16}",
  "blockquote.qn-exam{border:2px solid #d0121b;background:#fdeeee}blockquote.qn-exam::before{content:'⭐ مهم للامتحان';color:#d0121b}",
  "blockquote.qn-note{border:2px dashed #6b6b76;background:#f6f6f8}blockquote.qn-note::before{content:'✎ ملاحظة';color:#555}",
  "blockquote.qn-sum{border:2px solid #1e8a4c;background:#edf8f1}blockquote.qn-sum::before{content:'✔ الخلاصة';color:#1e8a4c}",
  "hr.star{border:0;text-align:center}hr.star::after{content:'❖ ❖ ❖';color:#1f55a5}",
  "table.qn-table{width:100%;border-collapse:collapse;margin:.6em 0}.qn-table td,.qn-table th{border:1px solid #9a9aa6;padding:.35em .5em}.qn-table th{background:#e8eef8}",
  "hr.break{border:0;margin:0}",
].join("");

// اختيار ملف HTML ثم فتحه في المحرر قبل النشر
function importPage(note) {
  const input = el("input", "input"), problem = el("p", "answer");
  Object.assign(input, { type: "file" });
  problem.hidden = true;
  const fail = (message) => { problem.hidden = false; problem.textContent = "⚠️ " + message; };
  input.onchange = async () => {
    problem.hidden = true;
    const file = input.files[0];
    if (!file) return;
    try {
      const raw = await decodeText(file);
      if (!/<[a-z!]/i.test(raw)) return fail("هذا ليس ملف HTML");
      const body = cleanPage(raw);
      if (new Blob([body]).size > PAGE_LIMIT) return fail("الملف أكبر من 900 كيلوبايت، صغّر الصور أو قسّمه");
      pageEditor(note, { title: note?.title || file.name.replace(/\.html?$/i, ""), body });
    } catch { fail("تعذر قراءة الملف"); }
    input.value = "";
  };
  openSheet(el("h2", "", note ? "استبدال ملف المذكرة" : "مذكرة من ملف HTML"), el("p", "mute", "يفتح الملف في المحرر لتعدّله قبل النشر."), input, problem);
}

// تعديل نص الملف فوق تصميمه مباشرة
function pageEditor(note, source = note) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const title = el("input", "doctitle"), frame = pageFrame(source.body, true);
  const target = targetPicker("notes", devLevel, note?.group || "", { fixed: !!note });
  Object.assign(title, { placeholder: "اسم المذكرة", value: source.title || "", maxLength: 120 });
  let originalStyle = null;
  const doc = () => frame.contentDocument;
  frame.onload = () => {
    // بعض العارضات لا تسمح بالوصول إلى محتوى الإطار
    if (!doc()) return toast("تعديل ملف HTML لا يعمل في هذا العارض، يمكنك نشره كما هو");
    originalStyle = doc().documentElement.getAttribute("style");
    if (!doc().querySelector("style[data-qn]")) {
      const extra = doc().createElement("style");
      extra.setAttribute("data-qn", "");
      extra.textContent = EXTRA_CSS;
      doc().head.append(extra);
    }
    const marks = doc().createElement("style");
    marks.setAttribute("data-app", "");
    marks.textContent = "hr.break{border-top:2px dashed #999!important;height:0;margin:1em 0!important}hr.break::after{content:'صفحة جديدة';display:block;text-align:center;font:12px sans-serif;color:#888}";
    doc().head.append(marks);
    doc().body.contentEditable = "true";
    fitFrame(frame);
  };
  const run = (command, value = null) => {
    doc().execCommand("styleWithCSS", false, true);
    doc().execCommand("defaultParagraphSeparator", false, "p");
    doc().execCommand(command, false, value);
    dirty = true;
  };
  const at = (selector) => {
    const node = doc().getSelection()?.anchorNode;
    return (node?.nodeType === 3 ? node.parentElement : node)?.closest(selector);
  };
  const block = (tag, kind) => () => {
    if (!doc().getSelection()?.rangeCount) return toast("المس مكاناً في الملف أولاً");
    run("formatBlock", tag);
    const made = at(tag);
    if (!made) return;
    made.className = kind;
    // سطر بعد الإطار للخروج منه
    if (tag === "blockquote" && !made.nextElementSibling) made.insertAdjacentHTML("afterend", "<p><br></p>");
  };
  const insert = (html) => () => run("insertHTML", html);
  const remove = async () => {
    const found = at("p,h1,h2,h3,h4,h5,h6,li,tr,table,blockquote,div,img");
    if (!found || found === doc().body) return toast("المس الجزء المراد حذفه أولاً");
    if (!(await askConfirm(`حذف هذا الجزء؟ «${found.textContent.trim().slice(0, 80)}»`, { ok: "حذف" }))) return;
    found.remove();
    dirty = true;
  };
  const table = insert(`<table class="qn-table"><tbody><tr><th><br></th><th><br></th></tr>${"<tr><td><br></td><td><br></td></tr>".repeat(2)}</tbody></table><p><br></p>`);
  const addRow = () => {
    const row = at("tr");
    if (!row) return toast("ضع المؤشر داخل الجدول أولاً");
    const next = row.cloneNode(true);
    [...next.cells].forEach((cell) => (cell.innerHTML = "<br>"));
    row.after(next);
    dirty = true;
  };
  const addColumn = () => {
    const grid = at("table");
    if (!grid) return toast("ضع المؤشر داخل الجدول أولاً");
    [...grid.rows].forEach((row) => { const cell = doc().createElement(row.cells[0]?.tagName || "td"); cell.innerHTML = "<br>"; row.append(cell); });
    dirty = true;
  };
  const picture = el("input");
  Object.assign(picture, { type: "file", accept: "image/*", hidden: true });
  picture.onchange = async () => {
    if (!picture.files[0]) return;
    try { run("insertHTML", `<p><img src="${await shrinkPicture(picture.files[0])}"></p><p><br></p>`); }
    catch { toast("تعذر إدراج الصورة"); }
    picture.value = "";
  };
  const item = (icon, label, action, cls = "") => {
    const b = button(cls, "", action);
    b.append(el("i", "", icon), el("span", "", label));
    b.onmousedown = (e) => e.preventDefault();
    return b;
  };
  const color = (hex, name) => { const b = item("A", name, () => run("foreColor", hex)); b.style.color = hex; return b; };
  const box = (icon, label, kind) => item(icon, label, block("blockquote", "qn-" + kind));
  const sets = [
    ["✍️ النص", [item("❓", "سؤال", block("h4", "qn-q"), "red"), item("📝", "سؤال امتحان", insert('<h4 class="qn-q">سؤال في الامتحان: </h4><p><br></p>'), "red"),
      item("H1", "عنوان رئيسي", block("h1", "qn-h1"), "navy"), item("H2", "عنوان", block("h2", "qn-h2"), "blue"), item("H3", "عنوان فرعي", block("h3", "qn-h3"), "green"), item("¶", "نص عادي", block("p", ""))]],
    ["🎨 التنسيق", [item("↶", "تراجع", () => run("undo")), item("↷", "إعادة", () => run("redo")), item("B", "عريض", () => run("bold")), item("I", "مائل", () => run("italic")),
      item("U̲", "تسطير", () => run("underline")), item("🖍", "تظليل", () => run("hiliteColor", "#fff27a")), item("A+", "تكبير", () => run("fontSize", "5")), item("A-", "تصغير", () => run("fontSize", "2")),
      item("⌫", "مسح التنسيق", () => run("removeFormat")), color("#d0121b", "أحمر"), color("#1f55a5", "أزرق"), color("#1e8a4c", "أخضر"), color("#000000", "أسود"),
      item("•", "نقاط", () => run("insertUnorderedList")), item("١.", "ترقيم", () => run("insertOrderedList")), item("⇥", "يمين", () => run("justifyRight")), item("↔", "توسيط", () => run("justifyCenter")), item("⇤", "يسار", () => run("justifyLeft"))]],
    ["🖼 الإطارات", [box("▭", "إطار", "frame"), box("▣", "إطار مزدوج", "double"), box("📘", "تعريف", "def"), box("⚖", "مادة قانونية", "law"),
      box("⭐", "مهم للامتحان", "exam"), box("✎", "ملاحظة", "note"), box("✔", "الخلاصة", "sum")]],
    ["➕ إدراج", [item("▦", "جدول", table), item("↧", "صف جديد", addRow), item("↤", "عمود جديد", addColumn), item("🖼", "صورة", () => picture.click()),
      item("↵", "سطر جديد", () => run("insertParagraph")), item("―", "خط فاصل", insert("<hr><p><br></p>")), item("❖", "زخرفة", insert('<hr class="star"><p><br></p>')),
      item("⤓", "صفحة جديدة", insert('<hr class="break"><p><br></p>')), item("🗑", "حذف جزء", remove)]],
  ];
  const panel = el("div", "wpanel"), tabs = el("div", "wtabs");
  const openSet = (index) => {
    panel.replaceChildren(...sets[index][1]);
    [...tabs.children].forEach((t, i) => t.classList.toggle("on", i === index));
  };
  tabs.append(...sets.map(([name], i) => { const b = button("", name, () => openSet(i)); b.onmousedown = (e) => e.preventDefault(); return b; }));
  openSet(0);

  // يحفظ التصميم كما هو دون إضافات المحرر
  const read = () => {
    if (!doc()) return { title: title.value.trim(), body: source.body, format: "page" };
    const root = doc().documentElement.cloneNode(true);
    root.querySelectorAll("style[data-app]").forEach((n) => n.remove());
    root.querySelector("body").removeAttribute("contenteditable");
    root.querySelectorAll("[data-sheet],[data-num]").forEach((n) => (n.hasAttribute("data-num") ? n.remove() : n.removeAttribute("data-sheet")));
    if (originalStyle === null) root.removeAttribute("style"); else root.setAttribute("style", originalStyle);
    return { title: title.value.trim(), body: cleanPage(root.outerHTML), format: "page" };
  };
  const save = (published) => async () => {
    const data = read();
    if (!data.title) return toast("اكتب اسم المذكرة");
    if (new Blob([data.body]).size > PAGE_LIMIT) return toast("المذكرة كبيرة جداً، صغّر الصور");
    try {
      await db.set(`${levelPath("notes", devLevel)}/${note?.id || "h" + Date.now()}`, { ...data, ...noteMeta(note, target, published) });
    } catch { return toast("تعذر الحفظ، تأكد من الإنترنت"); }
    toast(`${published ? "نُشرت" : "حُفظت كمسودة"} · ${levelName(devLevel)}`);
    closeEditor();
  };
  const top = el("div", "wbar"), bar = el("div", "wtitle"), actions = el("div", "wactions"), writer = el("div", "writer htmlwriter"), dock = el("div", "wdock");
  bar.append(button("", "✕", async () => (await leaveEditor()) && closeEditor()), title, button("publish", "نشر", save(true)));
  actions.append(el("p", "docstatus", "المس أي نص لتعديله"), button("", "👁 معاينة", () => openPage(read())), button("", "💾 مسودة", save(false)));
  dock.append(tabs, panel);
  top.append(bar, actions, dock);
  writer.append(top, targetBox(target), frame, picture);
  $("#editorBody").replaceChildren(writer);
  dirty = true;
  $("#editor").scrollTop = 0;
}

function noteEditor(note, seed) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const draft = note || seed ? null : store.get("noteDraft");
  const source = note || seed || draft || {};
  const title = el("input", "doctitle"), doc = el("div", "doc"), status = el("p", "docstatus");
  const target = targetPicker("notes", devLevel, note?.group || "", { fixed: !!note });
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
      await db.set(`${levelPath("notes", devLevel)}/${note?.id || "t" + Date.now()}`, { ...data, ...noteMeta(note, target, published) });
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
  bar.append(button("", "✕", async () => (await leaveEditor()) && closeEditor()), title, button("publish", "نشر", save(true)));
  top.append(bar, actions, dock);
  const sheet = el("div", "wsheet");
  sheet.append(targetBox(target), doc);
  const writer = el("div", "writer");
  writer.append(top, sheet, picker);
  $("#editorBody").replaceChildren(writer);
  count();
  dirty = false;
  $("#editor").scrollTop = 0;
}

const noteMeta = (note, target, published) => ({ created: note?.created || Date.now(), published, group: target.group(),
  publishedAt: note && note.published !== false ? note.publishedAt || note.created : Date.now() });
function targetBox(target) {
  const box = el("details", "targetbox");
  box.append(el("summary", "", "📍 الفرقة والترم والقسم"), target.node);
  return box;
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
    button("wide ghost", "✎ تعديل", () => (note.format === "page" ? pageEditor(note) : noteEditor(note))),
    ...(note.format === "page" ? [button("wide ghost", "⟳ استبدال الملف", () => importPage(note))] : []),
    button("wide ghost", live ? "إخفاء عن الطلاب" : "نشر للطلاب", act(async () => { await db.set(path, { ...data, published: !live, ...(live ? {} : { publishedAt: Date.now() }) }); done(live ? "أُخفيت" : "نُشرت"); })),
    groupSelect(section, level, note),
    button("wide ghost", "🗑 حذف", act(async () => {
      if (!(await askConfirm(`حذف "${note.title}" نهائياً؟`, { ok: "حذف" }))) return;
      await db.del(path);
      done("تم الحذف");
    })));
}
