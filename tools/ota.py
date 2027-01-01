"""ينشر تحديثاً يصل للتطبيق دون APK:  python3 tools/ota.py 14 "وصف التحديث" """
import json, pathlib, re, sys

root = pathlib.Path(__file__).resolve().parent.parent
read = lambda name: (root / "www" / name).read_text(encoding="utf-8")
version, notes = int(sys.argv[1]), sys.argv[2]
body = read("index.html").split("<body>")[1].split("</body>")[0]
body = re.sub(r"<script.*?</script>", "", body, flags=re.S)
files = ["app.js", "admin.js", "content-admin.js", "note.js", "library.js", "ai.js"]
pack = {"version": version, "body": body, "css": read("style.css"), "js": [read(f) for f in files]}
(root / "ota" / "pack.json").write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
(root / "ota" / "version.json").write_text(json.dumps({"version": version, "notes": notes}, ensure_ascii=False), encoding="utf-8")
