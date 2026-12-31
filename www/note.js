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
  if (tag === "BLOCKQUOTE" && ["def", "law", "exam"].includes(node.className)) out.className = node.className;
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

/* ===== القارئ ===== */
const THEMES = [["", "☀️"], ["sepia", "📜"], ["night", "🌙"]];
function openNote(note) {
  viewerTicket++;
  viewerCleanup?.();
  const view = $("#viewer"), stage = el("div", "stage notestage"), paper = el("div", "paper"), content = el("div", "doc");
  const mark = el("div", "mark"), bar = el("div", "vbar"), progress = el("div", "readbar"), fill = el("i"), toc = el("div", "toc");
  let size = store.get("noteSize") || 17, theme = store.get("noteTheme") || 0;
  const apply = () => {
    paper.style.fontSize = size + "px";
    view.classList.remove("sepia", "night");
    if (THEMES[theme][0]) view.classList.add(THEMES[theme][0]);
    themeButton.textContent = THEMES[theme][1];
  };
  const resize = (step) => () => { size = Math.min(28, Math.max(13, size + step)); store.set("noteSize", size); apply(); };
  const themeButton = button("chip", "", () => { theme = (theme + 1) % THEMES.length; store.set("noteTheme", theme); apply(); });
  content.innerHTML = noteHtml(note);
  const headings = [...content.querySelectorAll("h1,h2,h4")];
  toc.hidden = true;
  toc.append(el("b", "", "فهرس المذكرة"), ...headings.map((h) => button(h.tagName.toLowerCase(), h.textContent, () => {
    toc.hidden = true;
    h.scrollIntoView({ behavior: "smooth", block: "start" });
  })));
  const list = button("chip", "☰", () => (toc.hidden = !toc.hidden));
  list.hidden = headings.length < 2;
  bar.append(button("chip", "✕", closeSheet), el("strong", "", note.title || "معاينة"), list, button("chip", "أ−", resize(-2)), button("chip", "أ+", resize(2)), themeButton);
  progress.append(fill);
  mark.innerHTML = SCALES;
  mark.append(el("b", "", "قانوني"));
  const words = content.textContent.trim().split(/\s+/).length;
  const head = el("div", "dochead");
  head.append(el("h1", "", note.title || "معاينة"), el("p", "", `⏱ ${Math.max(1, Math.round(words / 180))} دقيقة قراءة`));
  paper.append(head, content, el("div", "docend", "⚖ قانوني"));
  // منع النسخ والتحديد
  ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach((type) => stage.addEventListener(type, (e) => e.preventDefault()));
  stage.append(paper);
  apply();
  view.replaceChildren(bar, progress, toc, stage, mark);
  view.hidden = false;
  const key = "notepos:" + note.id;
  stage.scrollTop = (note.id && store.get(key)) || 0;
  stage.onscroll = () => {
    fill.style.width = (stage.scrollTop / Math.max(1, stage.scrollHeight - stage.clientHeight)) * 100 + "%";
    if (note.id) store.set(key, stage.scrollTop);
  };
  viewerCleanup = () => view.classList.remove("sepia", "night");
  pushLayer();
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

function noteEditor(note) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const draft = note ? null : store.get("noteDraft");
  const source = note || draft || {};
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

  const ribbon = el("div", "ribbon");
  const line = (...tools) => { const row = el("div", "tools"); row.append(...tools); return row; };
  ribbon.append(
    line(tool("↶", "تراجع", () => run("undo")), tool("↷", "إعادة", () => run("redo")),
      tool("B", "عريض", () => run("bold"), "bold"), tool("U", "تسطير", () => run("underline"), "under"), tool("I", "مائل", () => run("italic"), "ital"),
      ...["#d0121b", "#1f55a5", "#1e8a4c", "#000000"].map((c) => { const b = tool("A", "لون الخط", () => run("foreColor", c), "swatch"); b.style.color = c; return b; }),
      tool("🖍", "تظليل", () => run("hiliteColor", "#fff27a")), tool("⌫", "مسح التنسيق", () => { run("removeFormat"); run("formatBlock", "p"); })),
    line(tool("نص", "نص عادي", block("p")), tool("❓ سؤال", "مربع سؤال", block("h4"), "red"), tool("عنوان رئيسي", "", block("h1"), "navy"),
      tool("عنوان", "", block("h2"), "blue"), tool("عنوان فرعي", "", block("h3"), "green"),
      tool("📘 تعريف", "", block("blockquote", "def")), tool("⚖ مادة قانونية", "", block("blockquote", "law")), tool("⭐ مهم للامتحان", "", block("blockquote", "exam"))),
    line(tool("• نقاط", "", () => run("insertUnorderedList")), tool("١. ترقيم", "", () => run("insertOrderedList")),
      tool("⇥ يمين", "", () => run("justifyRight")), tool("↔ توسيط", "", () => run("justifyCenter")),
      tool("▦ جدول", "", table), tool("＋ صف", "", addRow), tool("＋ عمود", "", addColumn),
      tool("🖼 صورة", "", () => { remember(); picker.click(); }), tool("― فاصل", "", () => run("insertHorizontalRule"))));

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
  const top = el("div", "docbar");
  top.append(button("", "✕", () => leaveEditor() && closeEditor()), title, button("", "👁", () => openNote(read())), button("publish", "نشر", save(true)));
  const sheet = el("div", "docsheet");
  sheet.append(doc);
  const footer = el("div", "docfoot");
  footer.append(status, button("", "حفظ كمسودة", save(false)));
  const header = el("div", "dochandle");
  header.append(top, ribbon);
  $("#editorBody").replaceChildren(header, sheet, footer, picker);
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
