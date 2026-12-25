# Entity: Source Editing
# Relationship: Uses isolated Jedi analysis and Python syntax diagnostics without importing or executing the user's source.
import ast
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "node_modules" / ".codeforest-python"))
data = json.load(sys.stdin)
root, text = Path(data["root"]).resolve(), data["text"]
result = {"available": False, "items": []}
try:
    ast.parse(text)
except SyntaxError as error:
    result["error"] = {"message": error.msg, "line": error.lineno or 1, "column": error.offset or 1}
try:
    import jedi
    project = jedi.Project(str(root), sys_path=[str(root)], smart_sys_path=False, load_unsafe_extensions=False)
    script = jedi.Script(text, path=str(root / data["file"]), project=project)
    pos = (data["line"], data["column"] - 1)
    action = data["action"]
    result["available"] = True
    if action == "complete":
        result["items"] = [{"name": n.name,"type": n.type} for n in script.complete(*pos)[:120]]
    elif action in ("hover", "definition", "references"):
        matches = script.get_references(*pos, scope="file") if action=="references" else script.goto(*pos, follow_imports=True)
        for item in matches[:60]:
            if not item.module_path or not item.line:
                continue
            try:
                file = item.module_path.resolve().relative_to(root).as_posix()
            except ValueError:
                continue
            result["items"].append({"name":item.name,"file":file,"line":item.line,"column":item.column+1,
                                    "doc":item.docstring()[:1200] if action=="hover" else ""})
    elif action == "signature":
        result["items"] = [{"name":n.to_string(),"index":n.index or 0,"parameters":[p.name for p in n.params]}
                           for n in script.get_signatures(*pos)[:4]]
except (ImportError, ValueError, RuntimeError, OSError):
    pass
print(json.dumps(result))
