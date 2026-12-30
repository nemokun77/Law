"""يقرأ الملفات من www/content ويكتب فهرسها في www/content.js"""
import json, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / "www"
items = []
for f in sorted(root.glob("content/y[1-3]-t[12]/*/*.[pP][dD][fF]")):
    term_dir, section = f.parts[-3], f.parts[-2]
    items.append({"year": int(term_dir[1]) - 1, "term": int(term_dir[4]) - 1,
                  "section": section, "title": f.stem,
                  "file": f.relative_to(root).as_posix()})
(root / "content.js").write_text(
    "window.CONTENT = " + json.dumps(items, ensure_ascii=False) + ";\n", encoding="utf-8")
print(len(items), "file(s)")
