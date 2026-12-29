import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { firebaseConfig } from "./firebase-config.js";

const auth = getAuth(initializeApp(firebaseConfig));
const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};

$("google").onclick = async () => {
  $("error").textContent = "";
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
  } catch (e) {
    $("error").textContent = "تعذر تسجيل الدخول: " + e.code;
  }
};
$("logout").onclick = () => signOut(auth);

onAuthStateChanged(auth, (user) => {
  $("login").hidden = !!user;
  $("app").hidden = !user;
  $("user").textContent = user ? "أهلاً، " + (user.displayName || "") : "";
});

document.querySelectorAll("nav button").forEach((button) => {
  button.onclick = () => {
    document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b === button));
    document.querySelectorAll(".tab").forEach((t) => (t.hidden = t.id !== button.dataset.tab));
  };
});

// ردود تجريبية إلى أن يُربط التطبيق بنموذج ذكاء اصطناعي
function reply(text) {
  if (text.includes("امتحان")) return "افتح خانة الامتحانات من الشريط السفلي وجرّب الاختبار.";
  if (text.includes("كتاب") || text.includes("كتب")) return "ستجد الكتب المتاحة في خانة الكتب.";
  return "هذه نسخة تجريبية، ولا أستطيع الإجابة عن الأسئلة القانونية بعد.";
}
document.querySelectorAll(".chips button").forEach((chip) => {
  chip.onclick = () => {
    $("question").value = chip.textContent;
    $("ask").requestSubmit();
  };
});
function addMessage(text, who) {
  $("welcome").hidden = true;
  const message = el("div", text, "msg " + who);
  $("messages").append(message);
  message.scrollIntoView({ block: "center" });
}
$("ask").onsubmit = (event) => {
  event.preventDefault();
  const text = $("question").value.trim();
  if (!text) return;
  addMessage(text, "me");
  $("question").value = "";
  setTimeout(() => addMessage(reply(text), "bot"), 400);
};

async function load(file) {
  const response = await fetch(file);
  if (!response.ok) throw new Error(file);
  return response.json();
}

load("books.json").then((books) => {
  if (!books.length) return $("books").append(el("p", "لا توجد كتب بعد.", "card"));
  for (const book of books) {
    const card = el("div", "", "card");
    const read = el("a", "قراءة", "btn");
    read.href = book.file;
    read.target = "_blank";
    const download = el("a", "تنزيل", "btn");
    download.href = book.file;
    download.download = "";
    card.append(el("h3", book.title), read, " ", download);
    $("books").append(card);
  }
}).catch(() => $("books").append(el("p", "تعذر تحميل الكتب.", "card")));

load("exams.json").then((questions) => {
  const form = el("form");
  questions.forEach((q, i) => {
    const card = el("div", "", "card");
    card.append(el("h3", q.question));
    q.options.forEach((option, j) => {
      const label = el("label");
      const input = el("input");
      input.type = "radio";
      input.name = "q" + i;
      input.value = j;
      label.append(input, " " + option);
      card.append(label);
    });
    form.append(card);
  });
  const result = el("p");
  form.append(el("button", "تصحيح"), result);
  form.onsubmit = (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const score = questions.filter((q, i) => data.get("q" + i) === String(q.answer)).length;
    result.textContent = `نتيجتك: ${score} من ${questions.length}`;
  };
  $("exams").append(form);
}).catch(() => $("exams").append(el("p", "تعذر تحميل الامتحان.", "card")));

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
