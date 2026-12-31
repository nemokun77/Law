/* ===== المذكرات المكتوبة: صفحات بتنسيق المذكرة المطبوعة ===== */
const NOTE_WIDTH = 794;
const SCALES = '<svg viewBox="0 0 200 170" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M100 18v132M62 154h76M34 40h132M34 40 10 96h48zM166 40l-24 56h48zM10 96c4 24 44 24 48 0M142 96c4 24 44 24 48 0"/><circle cx="100" cy="14" r="8"/></svg>';

// نوع كل سطر من بدايته
function noteBlocks(body) {
  return body.split("\n").map((raw) => {
    const line = raw.trim();
    const plain = line.replace(/[\u064B-\u0652]/g, "");
    if (!line) return { type: "gap", text: "" };
    if (line === "---") return { type: "break", text: "" };
    if (line.startsWith("### ")) return { type: "s", text: line.slice(4) };
    if (line.startsWith("## ")) return { type: "h", text: line.slice(3) };
    if (line.startsWith("# ")) return { type: "t", text: line.slice(2) };
    if (/^(س|سؤال[^:]{0,30}|مهم[^:]{0,12}):/.test(plain)) return { type: "q", text: line };
    if (/^(أولا|ثانيا|ثالثا|رابعا|خامسا|سادسا):/.test(plain) && line.length < 90) return { type: "h", text: line };
    return { type: "p", text: line };
  });
}

function notePage(note, number) {
  const sheet = el("div", "paper"), frame = el("div", "frame"), head = el("div", "phead"), mark = el("div", "mark"), body = el("div", "pbody");
  const phone = el("span", "phone", note.phone || "");
  phone.dir = "ltr";
  head.append(el("span", "owner", note.owner || ""), phone);
  mark.innerHTML = SCALES;
  mark.append(el("b", "", note.mark || ""));
  frame.append(head, mark, body, el("div", "pnum", String(number)));
  sheet.append(frame);
  return { sheet, body };
}

// يوزع الأسطر على صفحات A4 ويقسم الفقرة الطويلة بين صفحتين
function paginate(note, host) {
  const pages = [];
  const newPage = () => { const p = notePage(note, pages.length + 1); pages.push(p); host.append(p.sheet); return p; };
  let page = newPage();
  const over = () => page.body.scrollHeight > page.body.clientHeight + 1;
  const turn = () => {
    // العنوان لا يبقى وحيداً في آخر الصفحة
    const carry = [];
    while (page.body.children.length > 1 && page.body.lastChild.matches(".n-t,.n-h,.n-s,.n-q")) {
      carry.unshift(page.body.lastChild);
      page.body.lastChild.remove();
    }
    page = newPage();
    page.body.append(...carry);
  };
  for (const block of noteBlocks(note.body || "")) {
    if (block.type === "break") { if (page.body.children.length) page = newPage(); continue; }
    if (block.type === "gap") { if (page.body.children.length) { const g = el("div", "n-gap"); page.body.append(g); if (over()) g.remove(); } continue; }
    let words = block.text.split(/\s+/);
    while (words.length) {
      const node = el("div", "n-" + block.type);
      node.append(el("span", "", words.join(" ")));
      page.body.append(node);
      if (!over()) break;
      const text = node.firstChild;
      if (block.type === "p") {
        let low = 0, high = words.length - 1;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          text.textContent = words.slice(0, mid).join(" ");
          if (over()) high = mid - 1; else low = mid;
        }
        if (low >= 6 || (low > 0 && page.body.children.length === 1)) {
          text.textContent = words.slice(0, low).join(" ");
          node.classList.add("cont");
          words = words.slice(low);
          page = newPage();
          continue;
        }
      }
      if (page.body.children.length === 1) break;
      node.remove();
      turn();
    }
  }
  return pages;
}

async function openNote(note) {
  const ticket = ++viewerTicket;
  viewerCleanup?.();
  const view = $("#viewer"), stage = el("div", "stage notestage"), paper = el("div", "notebook"), bar = el("div", "vbar");
  let zoom = 1;
  const fit = () => (paper.style.zoom = ((stage.clientWidth - 12) / NOTE_WIDTH) * zoom);
  const resize = (step) => () => { zoom = Math.min(3, Math.max(1, zoom + step)); fit(); };
  bar.append(button("chip", "✕", closeSheet), el("strong", "", note.title || "معاينة"), button("chip", "－", resize(-0.25)), button("chip", "＋", resize(0.25)),
    button("chip", "🌙", () => stage.classList.toggle("night")));
  stage.append(paper);
  view.replaceChildren(bar, stage);
  view.hidden = false;
  pushLayer();
  try { await Promise.all([document.fonts.load("700 16px NoteBody", "مذكرة"), document.fonts.load("800 30px NoteHead", "مذكرة")]); } catch {}
  if (ticket !== viewerTicket) return;
  paginate(note, paper);
  fit();
  addEventListener("resize", fit);
  viewerCleanup = () => removeEventListener("resize", fit);
}

function noteEditor(note) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const draft = note ? null : store.get("noteDraft");
  const source = note || draft || {};
  const last = store.get("noteHead") || {};
  const field = (placeholder, value, max) => {
    const input = el("input", "input");
    Object.assign(input, { placeholder, value: value || "", maxLength: max });
    return input;
  };
  const title = field("عنوان المذكرة (يظهر في القائمة)", source.title, 120);
  const owner = field("اسم صاحب المذكرة (أعلى اليمين)", source.owner ?? last.owner, 40);
  const phone = field("رقم الهاتف (أعلى اليسار، اختياري)", source.phone ?? last.phone, 30);
  const mark = field("نص العلامة المائية (اختياري)", source.mark ?? last.mark, 30);
  const text = el("textarea", "input notetext");
  Object.assign(text, { placeholder: "اكتب أو الصق المذكرة هنا...\n\nس: اكتب في ...؟\nأولاً: ...\n### ١- عنوان فرعي", value: source.body || "", maxLength: 200000 });
  const read = () => ({ title: title.value.trim(), owner: owner.value.trim(), phone: phone.value.trim(), mark: mark.value.trim(), body: text.value });
  const changed = () => { dirty = true; if (!note) store.set("noteDraft", read()); };
  [title, owner, phone, mark, text].forEach((x) => (x.oninput = changed));
  const prefix = (mark) => () => {
    const at = text.selectionStart, start = text.value.lastIndexOf("\n", at - 1) + 1;
    const rest = text.value.slice(start).replace(/^(#{1,3} |س: )/, "");
    text.value = text.value.slice(0, start) + mark + rest;
    text.focus();
    text.selectionStart = text.selectionEnd = start + mark.length;
    changed();
  };
  const tools = el("div", "chips notetools");
  tools.append(button("", "❓ سؤال", prefix("س: ")), button("", "العنوان", prefix("# ")), button("", "🔵 عنوان", prefix("## ")),
    button("", "🟢 فرعي", prefix("### ")), button("", "عادي", prefix("")), button("", "⤓ صفحة جديدة", () => { text.setRangeText("\n---\n", text.selectionStart, text.selectionEnd, "end"); changed(); }));
  const save = (published) => async () => {
    const data = read();
    if (!data.title || !data.body.trim()) return toast("اكتب العنوان ونص المذكرة");
    try {
      await db.set(`${levelPath("notes", devLevel)}/${note?.id || "t" + Date.now()}`, { ...data, created: note?.created || Date.now(), published });
    } catch { return toast("تعذر الحفظ، تأكد من الإنترنت"); }
    store.set("noteHead", { owner: data.owner, phone: data.phone, mark: data.mark });
    if (!note) store.set("noteDraft", null);
    toast(`${published ? "نُشرت" : "حُفظت كمسودة"} · ${levelName(devLevel)}`);
    closeEditor();
  };
  const form = el("div", "panel");
  form.append(el("h3", "", note ? "تعديل مذكرة" : "مذكرة مكتوبة جديدة"), title, owner, phone, mark);
  const actions = el("div", "noteactions");
  actions.append(button("wide ghost", "👁 معاينة", () => openNote(read())), button("solid wide", "نشر", save(true)),
    button("wide ghost", "حفظ كمسودة", save(false)), button("wide ghost", "إلغاء", () => leaveEditor() && closeEditor()));
  $("#editorBody").replaceChildren(form, tools, text, actions);
  dirty = false;
  $("#editor").scrollTop = 0;
}

function showNote(section, level, note) {
  const read = () => { track(`فتح "${note.title}"`); openNote(note); };
  if (!isAdmin) return read();
  const path = `${levelPath(section, level)}/${note.id}`;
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
