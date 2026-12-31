/* ===== المذكرات المكتوبة ===== */
const SCALES = '<svg viewBox="0 0 200 170" fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><path d="M100 18v132M62 154h76M34 40h132M34 40 10 96h48zM166 40l-24 56h48zM10 96c4 24 44 24 48 0M142 96c4 24 44 24 48 0"/><circle cx="100" cy="14" r="8"/></svg>';
const NOTE_TYPES = { q: ["?? ", "سؤال"], t: ["# ", "عنوان رئيسي"], h: ["## ", "عنوان"], s: ["### ", "عنوان فرعي"], p: ["", "نص"] };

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

async function openNote(note) {
  const ticket = ++viewerTicket;
  viewerCleanup?.();
  viewerCleanup = null;
  const view = $("#viewer"), stage = el("div", "stage notestage"), paper = el("div", "paper"), mark = el("div", "mark"), bar = el("div", "vbar");
  let size = store.get("noteSize") || 17;
  const resize = (step) => () => {
    size = Math.min(28, Math.max(13, size + step));
    paper.style.fontSize = size + "px";
    store.set("noteSize", size);
  };
  bar.append(button("chip", "✕", closeSheet), el("strong", "", note.title || "معاينة"), button("chip", "أ−", resize(-2)), button("chip", "أ+", resize(2)),
    button("chip", "🌙", () => view.classList.toggle("night")));
  mark.innerHTML = SCALES;
  mark.append(el("b", "", "قانوني"));
  paper.style.fontSize = size + "px";
  paper.append(...noteBlocks(note.body || "").map((b) => el("div", "n-" + b.type, b.text)));
  // منع النسخ والتحديد
  ["copy", "cut", "contextmenu", "selectstart", "dragstart"].forEach((type) => stage.addEventListener(type, (e) => e.preventDefault()));
  stage.append(paper);
  view.classList.remove("night");
  view.replaceChildren(bar, stage, mark);
  view.hidden = false;
  pushLayer();
  if (ticket !== viewerTicket) return;
}

/* ===== محرر المشرف ===== */
// إصلاح شائع لنص منسوخ من PDF (تركيبات لا تأتي في العربية أصلاً)
const fixCopied = (text) => text.replace(/األ/g, "الأ").replace(/اإل/g, "الإ").replace(/اآل/g, "الآ").replace(/اال/g, "الا");

function toCards(body) {
  const cards = [];
  noteBlocks(body).forEach((b) => {
    if (b.type === "gap") return cards.push(null);
    const last = cards[cards.length - 1];
    if (b.type === "p" && last?.type === "p") last.text += "\n" + b.text;
    else cards.push({ type: b.type, text: b.text });
  });
  return cards.filter(Boolean);
}
const toBody = (cards) => cards.filter((c) => c.text.trim())
  .map((c) => (c.type === "p" ? c.text.trim() : NOTE_TYPES[c.type][0] + c.text.trim().replace(/\s*\n\s*/g, " "))).join("\n\n");

function noteEditor(note) {
  devSection = "notes";
  devLevel = { year: profile.year, term: profile.term };
  closeSheet();
  show("editor");
  const draft = note ? null : store.get("noteDraft");
  const source = note || draft || {};
  const cards = toCards(source.body || "");
  if (!cards.length) cards.push({ type: "q", text: "" }, { type: "p", text: "" });
  const title = el("input", "input"), list = el("div", "notecards");
  Object.assign(title, { placeholder: "اسم المذكرة", value: source.title || "", maxLength: 120 });
  const read = () => ({ title: title.value.trim(), body: toBody(cards) });
  const changed = () => { dirty = true; if (!note) store.set("noteDraft", read()); };
  title.oninput = changed;
  const grow = (area) => { area.style.height = "auto"; area.style.height = area.scrollHeight + 4 + "px"; };

  const draw = (focus) => {
    list.replaceChildren(...cards.map((card, i) => {
      const box = el("div", "ncard " + card.type), top = el("div", "ntop"), area = el("textarea");
      const move = (step) => () => {
        const to = i + step;
        if (to < 0 || to >= cards.length) return;
        [cards[i], cards[to]] = [cards[to], cards[i]];
        changed(); draw();
      };
      top.append(el("b", "", NOTE_TYPES[card.type][1]), button("", "↑", move(-1)), button("", "↓", move(1)), button("", "✕", () => {
        if (card.text.trim() && !confirm("حذف هذا الجزء؟")) return;
        cards.splice(i, 1);
        changed(); draw();
      }));
      Object.assign(area, { value: card.text, rows: card.type === "p" ? 3 : 1, placeholder: card.type === "q" ? "س: اكتب السؤال..." : "اكتب هنا..." });
      area.oninput = () => { card.text = area.value; grow(area); changed(); };
      box.append(top, area);
      return box;
    }));
    list.querySelectorAll("textarea").forEach(grow);
    if (focus !== undefined) list.querySelectorAll("textarea")[focus]?.focus();
  };

  const add = el("div", "noteadd");
  add.append(...["q", "h", "s", "p"].map((type) => button(type, "＋ " + NOTE_TYPES[type][1], () => {
    cards.push({ type, text: "" });
    changed(); draw(cards.length - 1);
  })));
  const paste = button("wide ghost", "📋 لصق مذكرة كاملة", () => {
    const area = el("textarea", "input");
    Object.assign(area, { rows: 8, placeholder: "الصق النص هنا، وسيتم تقسيمه تلقائياً..." });
    openSheet(el("h2", "", "لصق نص كامل"), area, button("solid wide", "تقسيم وإضافة", () => {
      const added = toCards(fixCopied(area.value));
      if (!added.length) return toast("الصق النص أولاً");
      for (let i = cards.length - 1; i >= 0; i--) if (!cards[i].text.trim()) cards.splice(i, 1);
      cards.push(...added);
      closeSheet(); changed(); draw();
      toast("تمت الإضافة · راجع النص");
    }));
  });

  const save = (published) => async () => {
    const data = read();
    if (!data.title || !data.body) return toast("اكتب اسم المذكرة ونصها");
    try {
      await db.set(`${levelPath("notes", devLevel)}/${note?.id || "t" + Date.now()}`, { ...data, created: note?.created || Date.now(), published });
    } catch { return toast("تعذر الحفظ، تأكد من الإنترنت"); }
    if (!note) store.set("noteDraft", null);
    toast(`${published ? "نُشرت" : "حُفظت كمسودة"} · ${levelName(devLevel)}`);
    closeEditor();
  };
  const form = el("div", "panel");
  form.append(el("h3", "", note ? "تعديل مذكرة" : "مذكرة جديدة"), title, paste);
  const actions = el("div", "noteactions");
  actions.append(button("wide ghost", "👁 معاينة", () => openNote(read())), button("solid wide", "نشر", save(true)),
    button("wide ghost", "حفظ كمسودة", save(false)), button("wide ghost", "إلغاء", () => leaveEditor() && closeEditor()));
  $("#editorBody").replaceChildren(form, list, add, actions);
  draw();
  dirty = false;
  $("#editor").scrollTop = 0;
}

function showNote(section, level, note) {
  const path = `${levelPath(section, level)}/${note.id}`;
  const read = () => {
    track(`فتح "${note.title}"`);
    const fresh = !savedNotes(levelPath(section, level)).some((n) => n.id === note.id);
    if (saveNote(levelPath(section, level), note) && fresh) { toast("تم تنزيل المذكرة داخل التطبيق"); renderSection(section, true); }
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
