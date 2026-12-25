# Entity: CodeGraph
# Relationship: Derives saved-file membership, import/export and test-method effects from actual source for CodeForest's live Python rail.
"""CodeForest live graph rail.

The rail is a deterministic worker, not a graph writer. The Node service sends
saved repository-relative paths and the current inventory; this script reads
those files, computes facts from their current bytes, and prints one JSON
result. CodeForest validates and persists the result in its existing
graph.sqlite.
"""
import ast
import hashlib
import json
import posixpath
import re
import sys
from pathlib import Path


def header_pairs(text, file):
    pairs, issues = [], []
    pending, block, docstring = "", False, ""
    for index, raw in enumerate(text.lstrip("\ufeff").splitlines()):
        line_no = index + 1
        trimmed = raw.strip()
        if not index and trimmed.startswith("#!"):
            continue
        if docstring:
            if docstring in trimmed:
                docstring = ""
            continue
        if file.lower().endswith((".py", ".pyi")):
            if re.match(r"^from __future__ import [\w, ]+$", trimmed):
                continue
            start = re.match(r"^[rub]*(\"\"\"|''')", trimmed, re.I)
            if start:
                quote = start.group(1)
                if quote not in trimmed[len(start.group(0)):]:
                    docstring = quote
                continue
        if re.match(r"^['\"]use (strict|client|server)['\"];?$", trimmed):
            continue
        if not block and trimmed and not re.match(r"^(?://|#|/\*)", trimmed):
            break
        if trimmed.startswith("/*"):
            block = True
        line = re.sub(r"^(?:/\*\*?|\*|//|#)\s?", "", trimmed)
        line = re.sub(r"\s*\*/$", "", line).strip()
        entity = re.match(r"^Entity:\s*(.*)$", line)
        relationship = re.match(r"^Relationship:\s*(.*)$", line)
        if pending:
            if relationship and relationship.group(1):
                if any(item["entity"] == pending for item in pairs):
                    issues.append("Repeated Entity at line " + str(line_no))
                pairs.append({
                    "entity": pending,
                    "relationship": relationship.group(1),
                    "line": line_no,
                })
            else:
                issues.append("Missing adjacent Relationship after line " + str(line_no))
        elif relationship:
            issues.append("Relationship without Entity at line " + str(line_no))
        pending = entity.group(1) if entity else ""
        if entity and not pending:
            issues.append("Empty Entity at line " + str(line_no))
        if "*/" in trimmed:
            block = False
    if pending:
        issues.append("Missing Relationship for " + pending)
    return pairs, issues


def web_specifiers(text):
    found = []
    patterns = [
        re.compile(r"^\s*(?:import|export)\b[^\n]*?\bfrom\s*['\"]([^'\"]+)['\"]", re.M),
        re.compile(r"^\s*import\s*['\"]([^'\"]+)['\"]", re.M),
        re.compile(r"(?:require|import)\s*\(\s*['\"]([^'\"]+)['\"]\s*\)"),
    ]
    for pattern in patterns:
        for match in pattern.finditer(text):
            found.append((text.count("\n", 0, match.start()) + 1, match.group(1), match.group(0).strip()))
    unique = {}
    for line, spec, evidence in found:
        unique[(line, spec)] = {"line": line, "specifier": spec, "evidence": evidence}
    return sorted(unique.values(), key=lambda row: (row["line"], row["specifier"]))


def web_target(file, spec, known):
    if not spec.startswith("."):
        return None
    base = posixpath.normpath(posixpath.join(posixpath.dirname(file), spec))
    ext = posixpath.splitext(base)[1].lower()
    emitted = {".js": [".ts", ".tsx"], ".jsx": [".tsx"], ".mjs": [".mts"], ".cjs": [".cts"]}
    candidates = [base]
    if ext in emitted:
        candidates += [base[: -len(ext)] + replacement for replacement in emitted[ext]]
    candidates += [base + extension for extension in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")]
    candidates += [base + "/index" + extension for extension in (".ts", ".tsx", ".js", ".jsx")]
    for candidate in candidates:
        if candidate in known:
            return candidate
    return None


def web_exports(text):
    names = {}
    declaration = re.compile(
        r"^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)",
        re.M,
    )
    for match in declaration.finditer(text):
        names[match.group(1)] = text.count("\n", 0, match.start()) + 1
    for match in re.finditer(r"\bexport\s*\{([^}]+)\}", text):
        line = text.count("\n", 0, match.start()) + 1
        for part in match.group(1).split(","):
            name = part.strip().split(" as ")[-1].strip()
            if name:
                names[name] = line
    default = re.search(r"\bexport\s+default\b", text)
    if default:
        names["default"] = text.count("\n", 0, default.start()) + 1
    return [{"name": name, "line": line} for name, line in sorted(names.items(), key=lambda item: item[1])]


def web_test_methods(text):
    methods = {}
    pattern = re.compile(r"\b(?:it|test)(?:\.(?:only|skip|todo))?\s*\(\s*(['\"`])([^'\"`]+)\1")
    for match in pattern.finditer(text):
        methods[match.group(2)] = {
            "name": match.group(2),
            "line": text.count("\n", 0, match.start()) + 1,
            "kind": "test",
        }
    return sorted(methods.values(), key=lambda item: item["line"])


def python_facts(file, text, known):
    imports, exports, tests = [], [], []
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return imports, exports, tests, [{"message": "Python syntax error; imports and tests not derived", "line": None}]
    directory = posixpath.dirname(file)
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            base = directory
            for _ in range(max(0, node.level - 1)):
                base = posixpath.dirname(base)
            parts = module.split(".") if module else []
            candidate = posixpath.normpath(posixpath.join(base, *parts)) if parts else base
            possible = [candidate + ".py", candidate + "/__init__.py"]
            if module and node.level == 0:
                possible += [path + "/__init__.py" for path in known
                             if path == candidate + ".py" or path.endswith("/" + candidate + ".py")]
            target = next((path for path in possible if path in known), None)
            names = [alias.name for alias in node.names if alias.name != "*"]
            imports.append({
                "line": getattr(node, "lineno", 1),
                "specifier": ("." * node.level) + (node.module or ""),
                "names": names,
                "target": target,
                "verified": bool(target),
                "evidence": "Python AST import statement",
            })
        elif isinstance(node, ast.Import):
            for alias in node.names:
                candidate = alias.name.replace(".", "/")
                matches = [path for path in known if path == candidate + ".py" or path.endswith("/" + candidate + ".py")]
                target = matches[0] if len(matches) == 1 else None
                imports.append({
                    "line": getattr(node, "lineno", 1),
                    "specifier": alias.name,
                    "names": [alias.name.rsplit(".", 1)[-1]],
                    "target": target,
                    "verified": bool(target),
                    "evidence": "Python AST import statement",
                })
    for node in getattr(tree, "body", []):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if not node.name.startswith("_"):
                exports.append({"name": node.name, "line": getattr(node, "lineno", 1)})
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name.startswith("test_"):
                description = (ast.get_docstring(node) or "").strip().splitlines()
                tests.append({
                    "name": node.name,
                    "line": getattr(node, "lineno", 1),
                    "kind": "test",
                    "description": description[0] if description else "",
                })
    return imports, exports, tests, []


def inspect_file(root, file, kind, known):
    target = root / file
    try:
        data = target.read_bytes()
        text = data.decode("utf-8", errors="replace")
    except OSError:
        return None
    pairs, issues = header_pairs(text, file)
    result = {
        "file": file,
        "kind": kind or "file",
        "hash": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "lines": text.count("\n") + 1,
        "memberships": [
            {"entity": pair["entity"], "relationship": pair["relationship"], "line": pair["line"]}
            for pair in pairs
        ],
        "imports": [],
        "exports": [],
        "tests": [],
        "issues": issues,
    }
    if file.lower().endswith((".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")):
        for hit in web_specifiers(text):
            target_file = web_target(file, hit["specifier"], known)
            result["imports"].append({
                **hit,
                "target": target_file,
                "verified": bool(target_file),
                "names": [],
            })
        result["exports"] = web_exports(text)
        if kind == "test":
            result["tests"] = web_test_methods(text)
    elif file.lower().endswith((".py", ".pyi")):
        imports, exports, tests, issues = python_facts(file, text, known)
        result["imports"] = imports
        result["exports"] = exports
        if kind == "test":
            result["tests"] = tests
        result["issues"].extend(issue["message"] for issue in issues)
    elif file.startswith("docs/entities/") and file.lower().endswith(".md"):
        title = re.search(r"^#\s+(.+?)\s*$", text, re.M)
        result["doc"] = {
            "title": title.group(1).strip() if title else "",
            "links": re.findall(r"\[[^\]]+\]\(([^)#]+)", text),
        }
    return result


def main():
    payload = json.load(sys.stdin)
    root = Path(payload["root"]).resolve()
    known = set(payload.get("known") or [])
    kinds = payload.get("kinds") or {}
    files = []
    for raw in payload.get("paths") or []:
        file = str(raw).replace("\\", "/").lstrip("./")
        if not file or ".." in file.split("/") or file.startswith("/"):
            continue
        item = inspect_file(root, file, kinds.get(file), known)
        if item:
            files.append(item)
    output = {
        "tool": "codeforest-graph-rail",
        "version": 1,
        "root": str(root),
        "files": files,
        "counts": {
            "files": len(files),
            "memberships": sum(len(item["memberships"]) for item in files),
            "imports": sum(len(item["imports"]) for item in files),
            "exports": sum(len(item["exports"]) for item in files),
            "tests": sum(len(item["tests"]) for item in files),
        },
    }
    print(json.dumps(output, ensure_ascii=False))


if __name__ == "__main__":
    main()
