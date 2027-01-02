// أقسام المذكرات ومواد الامتحانات، علامة «جديد»، التحديث الفوري، وتحديث التطبيق

/* ===== الأقسام والمواد ===== */
const groupCache = new Map(), opened = {};
const groupKind = (section) => (section === "notes" ? "notes" : isQuiz(section) ? "subjects" : null);
const groupWord = (kind) => (kind === "notes" ? "قسم" : "مادة");
const groupsPath = (l) => levelPath("groups", l);
async function loadGroups(level) {
  const list = await db.list(groupsPath(level));
  groupCache.set(groupsPath(level), list);
  return list;
}
const groupsOf = (level, kind) => (groupCache.get(groupsPath(level)) || []).filter((g) => g.kind === kind).sort((a, b) => a.order - b.order);

// نافذة كتابة خاصة بالتطبيق بدلاً من نافذة الجهاز
let closeDialog = null;
function askText(title, value = "", { placeholder = "", ok = "حفظ", optional = false } = {}) {
  closeDialog?.();
  return new Promise((resolve) => {
    const shade = el("div", "dialog"), form = el("form"), input = el("input", "input");
    Object.assign(input, { value, placeholder, maxLength: 80, autocomplete: "off" });
    const finish = (result) => { closeDialog = null; shade.remove(); resolve(result); };
    closeDialog = () => finish(null);
    const submit = () => {
      const text = input.value.trim();
      if (!text && !optional) return input.focus();
      finish(text);
    };
    const actions = el("div", "dialog-actions");
    actions.append(button("wide ghost", "إلغاء", () => finish(null)), button("solid wide", ok, submit));
    form.append(el("h3", "", title), input, actions);
    form.onsubmit = (e) => e.preventDefault();
    input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } };
    shade.onclick = (e) => e.target === shade && finish(null);
    shade.append(form);
    document.body.append(shade);
    setTimeout(() => input.focus(), 60);
  });
}

// تأكيد بنافذة التطبيق بدل نافذة الهاتف
function askConfirm(message, { ok = "تأكيد", no = "إلغاء" } = {}) {
  closeDialog?.();
  return new Promise((resolve) => {
    const shade = el("div", "dialog"), box = el("div", "box"), actions = el("div", "dialog-actions");
    const finish = (result) => { closeDialog = null; shade.remove(); resolve(result); };
    closeDialog = () => finish(false);
    actions.append(button("wide ghost", no, () => finish(false)), button("solid wide", ok, () => finish(true)));
    box.append(el("h3", "", message), actions);
    shade.onclick = (e) => e.target === shade && finish(false);
    shade.append(box);
    document.body.append(shade);
  });
}
// القوائم المنسدلة تُعرض داخل التطبيق بدل قائمة الهاتف
function skinSelect(select) {
  select.dataset.skinned = "1";
  const proxy = button("input picker", "", () => {
    closeDialog?.();
    const shade = el("div", "dialog"), box = el("div", "box"), list = el("div", "options");
    const close = () => { closeDialog = null; shade.remove(); };
    closeDialog = close;
    list.append(...[...select.options].map((option, i) => button(i === select.selectedIndex ? "on" : "", option.textContent, () => {
      close();
      if (i === select.selectedIndex) return;
      select.selectedIndex = i;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    })));
    box.append(el("h3", "", "اختر"), list);
    shade.onclick = (e) => e.target === shade && close();
    shade.append(box);
    document.body.append(shade);
  });
  const paint = () => (proxy.textContent = (select.options[select.selectedIndex]?.textContent || "اختر") + "  ▾");
  select.after(proxy);
  paint();
  select.addEventListener("change", paint);
  new MutationObserver(paint).observe(select, { childList: true, subtree: true });
}
new MutationObserver(() => document.querySelectorAll("select:not([data-skinned])").forEach(skinSelect)).observe(document.body, { childList: true, subtree: true });

async function createGroup(level, kind) {
  const name = await askText(`${kind === "notes" ? "قسم جديد" : "مادة جديدة"}`, "", { placeholder: kind === "notes" ? "مثل: لوتوبيا" : "مثل: المرافعات", ok: "إضافة" });
  if (!name) return null;
  const id = "g" + Date.now();
  try {
    await db.set(`${groupsPath(level)}/${id}`, { name: name.slice(0, 80), kind, order: Date.now() });
    await loadGroups(level);
    return id;
  } catch { toast("تعذر الإضافة، تأكد من الإنترنت"); return null; }
}
const refreshSections = () => Object.keys(SECTIONS).forEach((s) => renderSection(s, true));
function manageGroup(level, group) {
  const list = groupsOf(level, group.kind), at = list.findIndex((g) => g.id === group.id);
  const { id, ...data } = group, path = groupsPath(level), word = groupWord(group.kind);
  const act = (run, text) => async () => {
    try { await run(); await loadGroups(level); closeSheet(); toast(text); refreshSections(); }
    catch { toast("تعذر تنفيذ العملية"); }
  };
  const move = (step) => act(async () => {
    const other = list[at + step];
    if (!other) return;
    const { id: otherId, ...otherData } = other;
    await db.set(`${path}/${id}`, { ...data, order: other.order });
    await db.set(`${path}/${otherId}`, { ...otherData, order: group.order });
  }, "تم الترتيب");
  const rename = button("solid wide", "✎ تغيير الاسم", async () => {
    const name = await askText("تغيير الاسم", group.name);
    if (name) act(() => db.set(`${path}/${id}`, { ...data, name: name.slice(0, 80) }), "تم التعديل")();
  });
  openSheet(el("h2", "", group.name), el("p", "mute", `${word} · ${levelName(level)}`), rename,
    ...(at > 0 ? [button("wide ghost", "↑ تحريك لأعلى", move(-1))] : []),
    ...(at < list.length - 1 ? [button("wide ghost", "↓ تحريك لأسفل", move(1))] : []),
    button("wide ghost", `🗑 حذف ال${word}`, async () => {
      if (await askConfirm(`حذف "${group.name}"؟ المحتوى يبقى وينتقل إلى «أخرى»`, { ok: "حذف" })) act(() => db.del(`${path}/${id}`), "تم الحذف")();
    }));
}

// اختيار الفرقة والترم والقسم أو المادة عند الإضافة
function targetPicker(section, level, current = "", { fixed = false, onchange } = {}) {
  const node = el("div", "target"), kind = groupKind(section);
  let group = current;
  const draw = () => {
    const rows = fixed ? [] : [["year", YEARS, "الفرقة"], ["term", TERMS, "الترم"]].map(([key, names, label]) => {
      const seg = el("div", "switch");
      names.forEach((name, i) => seg.append(button(level[key] === i ? "on" : "", `${label} ${name}`, () => {
        if (level[key] === i) return;
        level[key] = i;
        group = "";
        draw();
        onchange?.();
        if (kind) loadGroups(level).then(draw, () => {});
      })));
      return seg;
    });
    node.replaceChildren(...(fixed ? [] : [el("p", "mute", "سيظهر لطلاب:")]), ...rows);
    if (!kind) return;
    const select = el("select", "input");
    select.append(new Option(`بدون ${groupWord(kind)}`, ""), ...groupsOf(level, kind).map((g) => new Option(g.name, g.id)),
      new Option(`＋ ${groupWord(kind)} جديد${kind === "notes" ? "" : "ة"}...`, "+"));
    select.value = group;
    if (select.selectedIndex < 0) select.value = "";
    select.onchange = async () => {
      if (select.value === "+") group = (await createGroup(level, kind)) || "";
      else group = select.value;
      draw();
      onchange?.();
    };
    node.append(el("p", "mute", kind === "notes" ? "القسم" : "المادة"), select);
  };
  draw();
  if (kind) loadGroups(level).then(draw, () => {});
  return { node, level, group: () => group };
}
// نقل عنصر إلى قسم أو مادة من نافذة إدارته
function groupSelect(section, level, item) {
  const kind = groupKind(section), select = el("select", "input");
  const { id, ...data } = item;
  select.append(new Option(`📂 نقل إلى ${groupWord(kind)}...`, "-"), new Option(`بدون ${groupWord(kind)}`, ""), ...groupsOf(level, kind).map((g) => new Option(g.name, g.id)));
  select.onchange = async () => {
    try {
      await db.set(`${levelPath(section, level)}/${id}`, { ...data, group: select.value });
      closeSheet(); toast("تم النقل"); renderSection(section, true);
    } catch { toast("تعذر النقل"); }
  };
  return select;
}

/* ===== علامة «جديد» ===== */
const seenKey = () => "seen:" + user.uid;
function sinceTime() {
  let since = store.get("since:" + user.uid);
  if (!since) store.set("since:" + user.uid, (since = Date.now()));
  return since;
}
const isNew = (item) => item.published !== false && (item.publishedAt || item.created) > sinceTime() && !(store.get(seenKey()) || {})[item.id];
function markSeen(section, item) {
  if (!isNew(item)) return;
  store.set(seenKey(), { ...(store.get(seenKey()) || {}), [item.id]: 1 });
  renderSection(section, true);
}
const freshTag = () => el("span", "fresh", "جديد");
function navDot(section, items) {
  $(`nav button[data-tab="${SECTION_OF.indexOf(section)}"]`)?.classList.toggle("news-dot", items.some((i) => i.published !== false && isNew(i)));
}

/* ===== التحديث الفوري ===== */
let watching = "", watchIds = [];
function watch(path, done) {
  if (!native || !window.Capacitor.nativeCallback) return;
  try {
    watchIds.push(window.Capacitor.nativeCallback("FirebaseFirestore", "addCollectionSnapshotListener", { reference: path }, (event) => {
      if (event?.snapshots) done(event.snapshots.map((s) => ({ id: s.id, ...s.data })));
    }));
  } catch {}
}
function stopWatching() {
  watchIds.forEach((callbackId) => fs("removeSnapshotListener", { callbackId }).catch(() => {}));
  watchIds = [];
  watching = "";
}
function watchLevel() {
  if (!profile || !user) return;
  sinceTime();
  const level = { year: profile.year, term: profile.term }, key = groupsPath(level);
  if (watching === key) return;
  stopWatching();
  watching = key;
  watch(key, (list) => {
    groupCache.set(key, list);
    ["notes", "exams", "questions"].forEach((s) => listCache.has(levelPath(s, level)) && drawSection(page(s === "questions" ? "qa" : s), s, level, listCache.get(levelPath(s, level))));
  });
  Object.keys(SECTIONS).forEach((section) => {
    const path = levelPath(section, level);
    watch(path, (items) => {
      if (!items.length && !navigator.onLine) return;
      items.sort((a, b) => b.created - a.created);
      if (section === "notes") syncNotes(path, items);
      listCache.set(path, items);
      if (profile && levelPath(section, profile) === path) drawSection(page(section === "questions" ? "qa" : section), section, level, items);
    });
  });
  watch(newsPath(level), () => loadNews());
}

async function refreshAll(quiet) {
  if (!profile || !user) return;
  $("#refresh").classList.add("spin");
  aiBooks.clear();
  await Promise.all([...Object.keys(SECTIONS).map((s) => renderSection(s, true)), loadNews(), checkUpdate()]);
  $("#refresh").classList.remove("spin");
  if (!quiet) toast(navigator.onLine ? "تم التحديث" : "لا يوجد إنترنت");
}
$("#refresh").onclick = () => { buzz(); refreshAll(); };
// العودة إلى التطبيق تجلب الجديد
addEventListener("visibilitychange", () => { if (!document.hidden && profile && user) { renderSection(SECTION_OF[tab]); loadNews(); } });

/* ===== تحديث التطبيق دون APK ===== */
const UPDATE_URL = "https://raw.githubusercontent.com/nemokun77/Law/main/ota/";
let pendingUpdate = null;
const runningVersion = () => window.APP_VERSION || 0;
async function checkUpdate() {
  if (!native) return null;
  try {
    const info = await (await fetch(UPDATE_URL + "version.json?t=" + Date.now(), { cache: "no-store" })).json();
    if (info.version <= runningVersion() || info.version === store.get("ota-bad")) return (pendingUpdate = null);
    if (store.get("ota")?.version !== info.version) {
      // يُنزَّل في الخلفية ويُطبَّق عند الفتح القادم
      const pack = await (await fetch(UPDATE_URL + "pack.json?v=" + info.version, { cache: "no-store" })).json();
      if (pack.version !== info.version || !pack.js?.length) return null;
      localStorage.setItem("ota", JSON.stringify(pack));
    }
    pendingUpdate = info;
    $("#settings").classList.add("news-dot");
    return info;
  } catch { return null; }
}
async function openUpdate() {
  const status = el("p", "mute", "جارٍ البحث عن تحديث...");
  openSheet(el("h2", "", "تحديث التطبيق"), el("p", "mute", "الإصدار الحالي: " + runningVersion()), status);
  if (!native) return (status.textContent = "التحديث يعمل داخل التطبيق المثبت");
  const info = await checkUpdate();
  if (!info) return (status.textContent = navigator.onLine ? "أنت على أحدث إصدار ✓" : "لا يوجد إنترنت");
  status.textContent = `تحديث جديد ${info.version}: ${info.notes || ""}`;
  status.after(button("solid wide", "⬇ تثبيت الآن", () => location.reload()));
}
