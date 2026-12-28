var __create = Object.create;
var __getProtoOf = Object.getPrototypeOf;
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
function __accessProp(key) {
  return this[key];
}
var __toESMCache_node;
var __toESMCache_esm;
var __toESM = (mod, isNodeMode, target) => {
  var canCache = mod != null && typeof mod === "object";
  if (canCache) {
    var cache = isNodeMode ? __toESMCache_node ??= new WeakMap : __toESMCache_esm ??= new WeakMap;
    var cached = cache.get(mod);
    if (cached)
      return cached;
  }
  target = mod != null ? __create(__getProtoOf(mod)) : {};
  const to = isNodeMode || !mod || !mod.__esModule || !__hasOwnProp.call(mod, "default") ? __defProp(target, "default", { value: mod, enumerable: true }) : target;
  if (mod && typeof mod === "object" || typeof mod === "function") {
    for (let key of __getOwnPropNames(mod))
      if (!__hasOwnProp.call(to, key))
        __defProp(to, key, {
          get: __accessProp.bind(mod, key),
          enumerable: true
        });
  }
  if (canCache)
    cache.set(mod, to);
  return to;
};
var __commonJS = (cb, mod) => () => (mod || cb((mod = { exports: {} }).exports, mod), mod.exports);

// node_modules/ignore/index.js
var require_ignore = __commonJS(function(exports, module) {
  function makeArray(subject) {
    return Array.isArray(subject) ? subject : [subject];
  }
  var UNDEFINED = undefined;
  var EMPTY = "";
  var SPACE = " ";
  var ESCAPE = "\\";
  var REGEX_LITERAL_SPECIAL = /[.*+?()[\]{}^$|\\/]/;
  var BOM = "\uFEFF";
  var REGEX_ANCHORED_GLOBSTAR = /^\/\*{2,}$/;
  var REGEX_REPLACE_LEADING_EXCAPED_EXCLAMATION = /^\\!/;
  var REGEX_REPLACE_LEADING_EXCAPED_HASH = /^\\#/;
  var REGEX_SPLITALL_CRLF = /\r?\n/g;
  var DOUBLE_SLASH = "//";
  var SLASH_CODE = 47;
  var DOT_CODE = 46;
  var SLASH = "/";
  var TMP_KEY_IGNORE = "node-ignore";
  if (typeof Symbol !== "undefined") {
    TMP_KEY_IGNORE = Symbol.for("node-ignore");
  }
  var KEY_IGNORE = TMP_KEY_IGNORE;
  var define = (object, key, value) => {
    Object.defineProperty(object, key, { value });
    return value;
  };
  var RETURN_FALSE = () => false;
  var POSIX_CLASSES = {
    alnum: "0-9A-Za-z",
    alpha: "A-Za-z",
    blank: " \\t",
    cntrl: "\\x00-\\x1f\\x7f",
    digit: "0-9",
    graph: "!-.0-~",
    lower: "a-z",
    print: " -.0-~",
    punct: "!-.:-@\\[-`{-~",
    space: " \\t\\n\\r",
    upper: "A-Z",
    xdigit: "0-9A-Fa-f"
  };
  var CLASS_MEMBERS_TO_ESCAPE = "\\]^-[";
  var escapeMember = (char) => CLASS_MEMBERS_TO_ESCAPE.indexOf(char) < 0 ? char : ESCAPE + char;
  var NON_SLASH = "(?!\\/)";
  var classSource = (negated, body) => {
    if (negated) {
      return `[^\\/${body}]`;
    }
    const source = `[${body}]`;
    return new RegExp(source).test("/") ? NON_SLASH + source : source;
  };
  var scanBracket = (pattern, start) => {
    const { length } = pattern;
    let index = start + 1;
    let negated = EMPTY;
    const lead = pattern[index];
    if (lead === "!" || lead === "^") {
      negated = "^";
      index++;
    }
    let body = EMPTY;
    let prev = EMPTY;
    for (;; ) {
      const char = pattern[index];
      if (char === UNDEFINED) {
        return null;
      }
      if (char === ESCAPE) {
        const escaped = pattern[++index];
        body += escapeMember(escaped);
        prev = escaped;
      } else if (char === "-" && prev && index + 1 < length && pattern[index + 1] !== "]") {
        index++;
        let to = pattern[index];
        if (to === ESCAPE) {
          to = pattern[index += 1];
        }
        if (prev <= to) {
          body += `-${escapeMember(to)}`;
        }
        prev = EMPTY;
      } else if (char === "[" && pattern[index + 1] === ":") {
        const nameStart = index + 2;
        let end = nameStart;
        while (end < length && pattern[end] !== "]") {
          end++;
        }
        if (end === length) {
          return null;
        }
        if (end > nameStart && pattern[end - 1] === ":") {
          const name = pattern.slice(nameStart, end - 1);
          if (!Object.prototype.hasOwnProperty.call(POSIX_CLASSES, name)) {
            return null;
          }
          body += POSIX_CLASSES[name];
          prev = EMPTY;
          index = end;
        } else {
          body += escapeMember("[");
          prev = "[";
          index = nameStart - 2;
        }
      } else {
        body += escapeMember(char);
        prev = char;
      }
      index++;
      if (pattern[index] === "]") {
        return {
          end: index,
          source: classSource(negated, body)
        };
      }
    }
  };
  var NEVER_MATCH = "[]";
  var PLACEHOLDER = "\x00";
  var REGEX_RESTORE_PLACEHOLDER = new RegExp(`${PLACEHOLDER}(\\d+)${PLACEHOLDER}`, "g");
  var TRAILING_WILDCARD = "";
  var TRAILING_DOUBLESTAR = "";
  var isReserved = (char) => char === PLACEHOLDER || char === TRAILING_WILDCARD || char === TRAILING_DOUBLESTAR;
  var extractBrackets = (pattern) => {
    const sources = [];
    const hold = (source) => `${PLACEHOLDER}${sources.push(source) - 1}${PLACEHOLDER}`;
    const { length } = pattern;
    let out = EMPTY;
    let index = 0;
    while (index < length) {
      const char = pattern[index];
      if (char === ESCAPE) {
        const escaped = pattern[index + 1];
        if (escaped === SLASH && index + 2 === length) {
          out += hold(NEVER_MATCH);
        } else if (escaped === "*" || escaped === "[" || escaped === SPACE) {
          out += pattern.slice(index, index + 2);
        } else {
          out += hold(REGEX_LITERAL_SPECIAL.test(escaped) ? ESCAPE + escaped : isReserved(escaped) ? `[${escaped}]` : escaped);
        }
        index += 2;
      } else if (isReserved(char)) {
        out += hold(`[${char}]`);
        index++;
      } else if (char === "[") {
        const scanned = scanBracket(pattern, index);
        if (scanned === null) {
          out += hold(NEVER_MATCH);
          index = length;
        } else {
          out += hold(scanned.source);
          index = scanned.end + 1;
        }
      } else {
        out += char;
        index++;
      }
    }
    return {
      source: out,
      sources
    };
  };
  var DIRECT = null;
  var REGEX_INNER_SLASH = /\/(?!$)/;
  var WILDCARD = "[^\\/]*";
  var REPLACERS = [
    [
      /(\\+)( ?)/g,
      (_, run, space) => space ? run.slice(0, run.length - run.length % 2) + SPACE : run,
      ESCAPE + SPACE
    ],
    [
      /(^|\/)\*{3,}(?=\/|$)/g,
      (_, start) => `${start}**`,
      "*"
    ],
    [
      /[\\$.|*+(){^]/g,
      (match) => `\\${match}`
    ],
    [
      /(?!\\)\?/g,
      () => "[^/]",
      "?"
    ],
    [
      /^\//,
      () => "^",
      SLASH
    ],
    [
      /\//g,
      () => "\\/",
      SLASH
    ],
    [
      /^\^*(?:\\\*\\\*\\\/)+/,
      () => "(?:^|\\/)",
      "*"
    ],
    [
      DIRECT,
      (source, pattern) => {
        if (!source || source[0] === "^" || source[0] === "(") {
          return source;
        }
        const anchor = !REGEX_INNER_SLASH.test(pattern) ? "(?:^|\\/)" : "^";
        return anchor + source;
      }
    ],
    [
      /\\\/\\\*\\\*(?=\\\/|$)/g,
      (_, index, str) => index + 6 < str.length ? str.slice(index + 6) === "\\/" ? "(?:\\/[^\\/]+)+" : "(?:\\/[^\\/]+)*" : `\\/${TRAILING_DOUBLESTAR}`,
      "*"
    ],
    [
      /(^|[^\\])(?:\\\*)+(?!$)/g,
      (_, p1) => p1 + WILDCARD,
      "*"
    ],
    [
      /(^|[^\\])((?:\\\\)*)\\\*$/,
      (match, p1, p2) => p2 === EMPTY ? p1 + TRAILING_WILDCARD : match,
      "*"
    ],
    [
      /\\\\\\(?=[$.|*+(){^])/g,
      () => ESCAPE,
      ESCAPE + ESCAPE
    ],
    [
      /\\\\/g,
      () => ESCAPE,
      ESCAPE + ESCAPE
    ],
    [
      /\\\[([^\]/]*?)($|\])/g,
      (match, range, close) => `\\[${range}${close}`,
      "["
    ],
    [
      DIRECT,
      (source) => {
        const last = source[source.length - 1];
        if (!last || last === TRAILING_WILDCARD || last === TRAILING_DOUBLESTAR) {
          return source;
        }
        return last === SLASH ? `${source}$` : `${source}(?=$|\\/$)`;
      }
    ]
  ];
  var REGEX_REPLACE_TRAILING_WILDCARD = /(^|\\\/)?\uE000$/;
  var MODE_IGNORE = "regex";
  var MODE_CHECK_IGNORE = "checkRegex";
  var UNDERSCORE = "_";
  var replaceTrailingWildcard = (_, p1) => {
    const prefix = p1 ? `${p1}[^/]+` : "[^/]*";
    return `${prefix}(?=$|\\/$)`;
  };
  var REGEX_REPLACE_TRAILING_DOUBLESTAR = /\uE001$/;
  var replaceTrailingDoublestar = () => "[\\s\\S]";
  var separatorAfter = (run, at) => {
    let separator = EMPTY;
    for (let index = at + 1;index < run.length && !run[index].wildcard; index++) {
      separator += run[index].single;
    }
    return separator;
  };
  var pinWildcards = (source) => {
    if (source.indexOf(WILDCARD) < 0) {
      return source;
    }
    const tokens = [];
    const { length } = source;
    let index = 0;
    while (index < length) {
      const char = source[index];
      if (source.startsWith(WILDCARD, index)) {
        tokens.push({ wildcard: true });
        index += WILDCARD.length;
      } else if (char === "[") {
        let end = index + 1;
        if (source[end] === "^") {
          end++;
        }
        if (source[end] === "]") {
          end++;
        }
        while (end < length && source[end] !== "]") {
          end += source[end] === ESCAPE ? 2 : 1;
        }
        end++;
        tokens.push({ single: source.slice(index, end) });
        index = end;
      } else if (char === ESCAPE) {
        tokens.push({ single: source.slice(index, index + 2) });
        index += 2;
      } else if (char === "(") {
        let depth = 0;
        let end = index;
        do {
          if (source[end] === ESCAPE) {
            end++;
          } else if (source[end] === "(") {
            depth++;
          } else if (source[end] === ")") {
            depth--;
          }
          end++;
        } while (end < length && depth > 0);
        if ("*+?".indexOf(source[end]) >= 0) {
          end++;
        }
        tokens.push({ boundary: source.slice(index, end) });
        index = end;
      } else if (char === "^" || char === "$") {
        tokens.push({ boundary: char });
        index++;
      } else {
        tokens.push({ single: char });
        index++;
      }
    }
    let out = EMPTY;
    let run = [];
    const flush = () => {
      let lastWildcard;
      run.forEach((token, at) => {
        if (token.wildcard) {
          lastWildcard = at;
        }
      });
      run.forEach((token, at) => {
        if (!token.wildcard) {
          out += token.single;
          return;
        }
        out += at === lastWildcard ? WILDCARD : `(?:(?!${separatorAfter(run, at)})[^\\/])*`;
      });
      run = [];
    };
    tokens.forEach((token) => {
      if (token.boundary === undefined) {
        run.push(token);
        return;
      }
      flush();
      out += token.boundary;
    });
    flush();
    return out;
  };
  var makeRegexPrefix = (pattern) => {
    if (REGEX_ANCHORED_GLOBSTAR.test(pattern)) {
      pattern = "**";
    }
    const { source, sources } = extractBrackets(pattern);
    const replaced = REPLACERS.reduce((prev, [matcher, replacer, required]) => {
      if (matcher === DIRECT) {
        return replacer(prev, pattern);
      }
      if (required !== UNDEFINED && prev.indexOf(required) < 0) {
        return prev;
      }
      return matcher.test(prev) ? prev.replace(matcher, replacer.bind(pattern)) : prev;
    }, source);
    return sources.length ? replaced.replace(REGEX_RESTORE_PLACEHOLDER, (match, index) => sources[index]) : replaced;
  };
  var checkSourceOf = (body, prefix) => {
    if (body[body.length - 1] === SLASH) {
      prefix = makeRegexPrefix(body.slice(0, -1));
    }
    const head = prefix.slice(0, -1);
    const last = prefix[prefix.length - 1];
    return last === TRAILING_WILDCARD ? `${head}$` : last === TRAILING_DOUBLESTAR ? head : NEVER_MATCH;
  };
  var matchesBasename = (body) => {
    const index = body.indexOf(SLASH);
    return index < 0 || index === body.length - 1;
  };
  var basenameOf = (path) => {
    const end = path.length - 1;
    const index = path.lastIndexOf(SLASH, path[end] === SLASH ? end - 1 : end);
    return index < 0 ? path : path.slice(index + 1);
  };
  var parentOf = (path) => {
    if (path.charCodeAt(0) === SLASH_CODE || path.indexOf(DOUBLE_SLASH) >= 0) {
      const slices = path.split(SLASH).filter(Boolean);
      slices.pop();
      return slices.length ? slices.join(SLASH) + SLASH : EMPTY;
    }
    const end = path.length - 1;
    const cut = path.lastIndexOf(SLASH, path.charCodeAt(end) === SLASH_CODE ? end - 1 : end);
    return cut < 0 ? EMPTY : path.slice(0, cut + 1);
  };
  var isString = (subject) => typeof subject === "string";
  var checkPattern = (pattern) => pattern && isString(pattern);
  var splitPattern = (pattern) => (pattern[pattern.length - 1] === "\r" ? pattern.slice(0, -1) : pattern).split(REGEX_SPLITALL_CRLF).filter(Boolean);

  class IgnoreRule {
    constructor(pattern, mark, body, ignoreCase, negative, prefix) {
      this.pattern = pattern;
      this.mark = mark;
      this.negative = negative;
      define(this, "body", body);
      define(this, "ignoreCase", ignoreCase);
      define(this, "regexPrefix", prefix);
    }
    get _basenameOnly() {
      return define(this, "_basenameOnly", matchesBasename(this.body));
    }
    get regex() {
      const key = UNDERSCORE + MODE_IGNORE;
      if (this[key]) {
        return this[key];
      }
      return this._make(MODE_IGNORE, key);
    }
    get checkRegex() {
      const key = UNDERSCORE + MODE_CHECK_IGNORE;
      if (this[key]) {
        return this[key];
      }
      return this._make(MODE_CHECK_IGNORE, key);
    }
    _make(mode, key) {
      const str = pinWildcards(mode === MODE_IGNORE ? this.regexPrefix.replace(REGEX_REPLACE_TRAILING_WILDCARD, replaceTrailingWildcard).replace(REGEX_REPLACE_TRAILING_DOUBLESTAR, replaceTrailingDoublestar) : checkSourceOf(this.body, this.regexPrefix));
      const regex = this.ignoreCase ? new RegExp(str, "i") : new RegExp(str);
      return define(this, key, regex);
    }
  }
  var hasTrailingBackslash = (str) => {
    let count = 0;
    while (str[str.length - count - 1] === ESCAPE) {
      count++;
    }
    return count % 2 === 1;
  };
  var trimEnd = (body, stripLineEnd) => {
    let lineEnd = body.length;
    let end;
    for (;; ) {
      if (stripLineEnd && body[lineEnd - 1] === "\r") {
        lineEnd--;
      }
      end = lineEnd;
      while (body[end - 1] === SPACE) {
        end--;
      }
      if (!stripLineEnd || body[end - 1] !== `
`) {
        break;
      }
      lineEnd = end - 1;
    }
    if (end === lineEnd) {
      return body.slice(0, lineEnd);
    }
    let backslashes = 0;
    while (body[end - backslashes - 1] === ESCAPE) {
      backslashes++;
    }
    return backslashes % 2 ? body.slice(0, end - 1) + SPACE : body.slice(0, end);
  };
  var createRule = (pattern, mark, ignoreCase, stripLineEnd, stripBOM) => {
    let body = stripBOM && pattern[0] === BOM ? pattern.slice(1) : pattern;
    if (body[0] === "#") {
      return;
    }
    let negative = false;
    if (body[0] === "!") {
      negative = true;
      body = body.slice(1);
    }
    const last = body[body.length - 1];
    if (last === SPACE || stripLineEnd && (last === "\r" || last === `
`)) {
      body = trimEnd(body, stripLineEnd);
    }
    if (!body || hasTrailingBackslash(body)) {
      return;
    }
    body = body.replace(REGEX_REPLACE_LEADING_EXCAPED_EXCLAMATION, "!").replace(REGEX_REPLACE_LEADING_EXCAPED_HASH, "#");
    const regexPrefix = makeRegexPrefix(body);
    return new IgnoreRule(pattern, mark, body, ignoreCase, negative, regexPrefix);
  };

  class RuleManager {
    constructor(ignoreCase) {
      this._ignoreCase = ignoreCase;
      this._rules = [];
      this._basenameCount = 0;
    }
    _add(pattern, index) {
      if (pattern && pattern[KEY_IGNORE]) {
        this._rules = this._rules.concat(pattern._rules._rules);
        this._basenameCount += pattern._rules._basenameCount;
        this._added = true;
        return;
      }
      const isStr = isString(pattern);
      const raw = isStr ? pattern : pattern.pattern;
      const rule = checkPattern(raw) && createRule(raw, isStr ? UNDEFINED : pattern.mark, this._ignoreCase, !this._split, this._stripBOM && !index);
      if (rule) {
        this._added = true;
        this._rules.push(rule);
        if (matchesBasename(rule.body)) {
          this._basenameCount++;
        }
      }
    }
    add(pattern) {
      this._added = false;
      this._split = isString(pattern);
      this._stripBOM = !this._split || pattern[0] === BOM;
      makeArray(this._split ? splitPattern(pattern) : pattern).forEach(this._add, this);
      if (this._added) {
        this._literalRules = UNDEFINED;
      }
      return this._added;
    }
    testLiteral(path) {
      const rules = this._literalRules || (this._literalRules = this._rules.filter(({ body }) => body[body.length - (body[body.length - 1] === SLASH ? 2 : 1)] === "*"));
      let ignored = false;
      let unignored = false;
      let matchedRule;
      for (let index = rules.length - 1;index >= 0; index--) {
        const rule = rules[index];
        if (rule.checkRegex.test(path)) {
          ignored = !rule.negative;
          unignored = rule.negative;
          matchedRule = rule.negative ? UNDEFINED : rule;
          break;
        }
      }
      const ret = {
        ignored,
        unignored
      };
      if (matchedRule) {
        ret.rule = matchedRule;
      }
      return ret;
    }
    test(path, mode) {
      const rules = this._rules;
      const { length } = rules;
      const shortcut = this._basenameCount * 2 >= length;
      const basename = shortcut ? basenameOf(path) : path;
      for (let index = length - 1;index >= 0; index--) {
        const rule = rules[index];
        if (rule[mode].test(shortcut && rule._basenameOnly ? basename : path)) {
          const { negative } = rule;
          const ret = {
            ignored: !negative,
            unignored: negative
          };
          if (!negative) {
            ret.rule = rule;
          }
          return ret;
        }
      }
      return {
        ignored: false,
        unignored: false
      };
    }
  }
  var throwError = (message, Ctor) => {
    throw new Ctor(message);
  };
  var checkPath = (path, originalPath, doThrow) => {
    if (!isString(path)) {
      return doThrow(`path must be a string, but got \`${originalPath}\``, TypeError);
    }
    if (!path) {
      return doThrow(`path must not be empty`, TypeError);
    }
    if (checkPath.isNotRelative(path)) {
      const r = "`path.relative()`d";
      return doThrow(`path should be a ${r} string, but got "${originalPath}"`, RangeError);
    }
    return true;
  };
  var isNotRelative = (path) => {
    const first = path.charCodeAt(0);
    if (first === SLASH_CODE) {
      return true;
    }
    if (first !== DOT_CODE) {
      return false;
    }
    if (path.length === 1) {
      return true;
    }
    const second = path.charCodeAt(1);
    if (second === SLASH_CODE) {
      return true;
    }
    if (second !== DOT_CODE) {
      return false;
    }
    return path.length === 2 || path.charCodeAt(2) === SLASH_CODE;
  };
  checkPath.isNotRelative = isNotRelative;
  checkPath.convert = (p) => p;
  var convertPath = (target) => isString(target) && checkPath.convert(target);

  class Ignore {
    constructor({
      ignorecase = true,
      ignoreCase = ignorecase,
      allowRelativePaths = false
    } = {}) {
      define(this, KEY_IGNORE, true);
      this._rules = new RuleManager(ignoreCase);
      this._strictPathCheck = !allowRelativePaths;
      this._initCache();
    }
    _initCache() {
      this._ignoreCache = Object.create(null);
      this._testCache = Object.create(null);
    }
    add(pattern) {
      if (this._rules.add(pattern)) {
        this._initCache();
      }
      return this;
    }
    addPattern(pattern) {
      return this.add(pattern);
    }
    _test(originalPath, cache, path) {
      checkPath(path, originalPath, this._strictPathCheck ? throwError : RETURN_FALSE);
      return path ? this._t(path, cache) : {
        ignored: false,
        unignored: false
      };
    }
    checkIgnore(target) {
      const path = convertPath(target);
      if (!path || path.charCodeAt(path.length - 1) !== SLASH_CODE) {
        return this._test(target, this._testCache, path);
      }
      const dir = this._t(path, this._testCache);
      if (dir.ignored) {
        return dir;
      }
      const literal = this._rules.testLiteral(path);
      return literal.ignored || literal.unignored ? literal : dir;
    }
    _t(path, cache) {
      const cached = cache[path];
      if (cached) {
        return cached;
      }
      const parentPath = parentOf(path);
      const parent = parentPath ? this._t(parentPath, cache) : UNDEFINED;
      return cache[path] = parent && parent.ignored ? parent : this._rules.test(path, MODE_IGNORE);
    }
    ignores(path) {
      return this._test(path, this._ignoreCache, convertPath(path)).ignored;
    }
    createFilter() {
      return (path) => !this.ignores(path);
    }
    filter(paths) {
      return makeArray(paths).filter(this.createFilter());
    }
    test(path) {
      return this._test(path, this._testCache, convertPath(path));
    }
  }
  var factory = (options) => new Ignore(options);
  var isPathValid = (path) => checkPath(convertPath(path), path, RETURN_FALSE);
  var setupWindows = () => {
    const makePosix = (str) => /^\\\\\?\\/.test(str) || /["<>|\u0000-\u001F]+/u.test(str) ? str : str.replace(/\\/g, "/");
    checkPath.convert = makePosix;
    const REGEX_TEST_WINDOWS_PATH_ABSOLUTE = /^[a-z]:\//i;
    checkPath.isNotRelative = (path) => REGEX_TEST_WINDOWS_PATH_ABSOLUTE.test(path) || isNotRelative(path);
  };
  if (typeof process !== "undefined" && process.platform === "win32") {
    setupWindows();
  }
  module.exports = factory;
  factory.default = factory;
  module.exports.isPathValid = isPathValid;
  define(module.exports, Symbol.for("setupWindows"), setupWindows);
});

// integrations/dsh/src/index.ts
import { spawn } from "node:child_process";
import path8 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// integrations/dsh/src/selection-context.ts
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
var DEFAULT_BASE = "http://127.0.0.1:5288";
function text(content) {
  return Array.isArray(content) ? content.filter((part) => part?.type === "text").map((part) => String(part.text || "")).join(`
`) : "";
}
function gitRoot(cwd) {
  if (typeof cwd !== "string" || !cwd)
    return "";
  let cursor = path.resolve(cwd);
  for (let depth = 0;depth < 40; depth++) {
    try {
      if (fs.statSync(path.join(cursor, ".git")))
        return cursor.replaceAll("\\", "/");
    } catch {}
    const parent = path.dirname(cursor);
    if (parent === cursor)
      break;
    cursor = parent;
  }
  return "";
}
function list(label, values, limit = 40) {
  if (!values?.length)
    return "";
  const shown = values.slice(0, limit);
  return `${label}: ${shown.join(", ")}${values.length > limit ? ` (+${values.length - limit} more)` : ""}`;
}
function selectionState(view) {
  return JSON.stringify({
    view: view.view,
    target: view.selectionTarget || null,
    activeFile: view.activeFile || null,
    files: view.files || [],
    tests: view.tests || [],
    entities: view.entities || [],
    plan: view.plan ? { files: view.plan.files || [], tests: view.plan.tests || [], entities: view.plan.entities || [] } : null
  });
}
function describe(view) {
  const target = view.selectionTarget;
  const lines = ["CodeForest graph context from the human. This is proposed focus and context, not approval to edit or permission to expand scope."];
  lines.push(`View: ${view.view}`);
  if (target?.kind === "relationship") {
    lines.push(`Selected relationship: ${target.source || target.id} → ${target.label || target.predicate || "related to"} → ${target.target || ""}`.trim());
  } else if (target) {
    lines.push(`Selected ${target.kind}: ${target.name || target.id}${target.file ? ` (${target.file})` : ""}`);
    if (target.entities?.length)
      lines.push(list("Entities", target.entities));
  } else {
    lines.push("No specific graph node is selected.");
  }
  if (view.activeFile)
    lines.push(`Active file: ${view.activeFile}`);
  for (const [label, values] of [
    ["Checked files", view.files],
    ["Checked tests", view.tests],
    ["Selected Entities", view.entities],
    ["Proposed files", view.plan?.files],
    ["Proposed tests", view.plan?.tests],
    ["Proposed Entities", view.plan?.entities]
  ]) {
    const value = list(label, values);
    if (value)
      lines.push(value);
  }
  lines.push("Use the CodeForest MCP tools get_selection, read_source, get_entity or get_file_context for the current object and its relationships. A selection or checkbox does not authorize writes.");
  return lines.join(`
`);
}
function installSelectionContext(ctx) {
  const workingDirectory = ctx.workingDirectory;
  if (!workingDirectory || typeof ctx.on !== "function")
    return;
  const base = (process.env.CODEFOREST_WORKSPACE_URL || DEFAULT_BASE).replace(/\/$/, "");
  const delivered = new WeakMap;
  async function readSelection(root, signal) {
    const timeout = AbortSignal.timeout(2500);
    const response = await fetch(base + "/api/codeforest/mcp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_selection", arguments: { repo: root } } }),
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout
    });
    if (!response.ok)
      return [];
    const payload = await response.json();
    if (payload.result?.isError)
      return [];
    const value = JSON.parse(payload.result?.content?.[0]?.text || '{"views":[]}');
    return Array.isArray(value.views) ? value.views : [];
  }
  ctx.on("agent/pre-step", async (payload, next) => {
    const decision = await next();
    if (decision?.kind !== "enter" || !payload?.agent)
      return decision;
    const agent = payload.agent;
    if (agent.session?.header?.origin === "subagent")
      return decision;
    const human = (payload.messages || []).some((message) => message?.role === "user" && message.source?.kind === "user" && text(message.content).trim());
    if (!human)
      return decision;
    const root = gitRoot(workingDirectory.get(agent.session) || agent.session?.header?.cwd);
    if (!root)
      return decision;
    try {
      const views = await readSelection(root, payload.signal);
      const usable = views.filter((view) => view.selectionTarget || view.activeFile || view.files?.length || view.tests?.length || view.entities?.length || view.plan?.files?.length || view.plan?.tests?.length || view.plan?.entities?.length);
      if (!usable.length)
        return decision;
      const state = usable.map(selectionState).join("|");
      if (delivered.get(agent) === state)
        return decision;
      delivered.set(agent, state);
      const context = usable.map(describe).join(`

`);
      return { ...decision, messages: [...decision.messages, {
        id: randomUUID(),
        role: "user",
        source: { kind: "codeforest-selection" },
        content: [{ type: "text", text: context }]
      }] };
    } catch (error) {
      console.error("CodeForest selection context", error instanceof Error ? error.message : error);
      return decision;
    }
  });
}

// integrations/dsh/src/dsh-bridge.ts
import http from "node:http";
import fs7 from "node:fs";
import os3 from "node:os";
import path7 from "node:path";
import { randomBytes } from "node:crypto";

// integrations/dsh/src/goal-review.ts
import fs6 from "node:fs";
import os2 from "node:os";
import path6 from "node:path";

// server/goal-review.mjs
import { execFileSync as execFileSync2 } from "node:child_process";

// server/review-handoffs.mjs
import fs4 from "node:fs";
import path4 from "node:path";
import { randomUUID as randomUUID2 } from "node:crypto";

// server/coding.mjs
import fs3 from "node:fs";
import path3 from "node:path";

// server/git-tools.mjs
import { execFileSync, execFile as execFile2 } from "node:child_process";

// server/active-repo.mjs
import fs2 from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
import path2 from "node:path";
function isDirectory(value) {
  try {
    return fs2.statSync(value).isDirectory();
  } catch {
    return false;
  }
}
function candidate(value) {
  if (!value || !isDirectory(value))
    return null;
  try {
    return fs2.realpathSync.native(path2.resolve(value));
  } catch {
    return null;
  }
}
function exampleRoot() {
  const base = process.env.LOCALAPPDATA || path2.join(os.homedir(), ".local", "share");
  const installed = process.env.CODEFOREST_EXAMPLE || path2.join(base, "CodeForest", "example");
  const fallback = fileURLToPath(new URL("../../", import.meta.url));
  return (candidate(installed) || candidate(fallback) || "").replaceAll("\\", "/");
}
function activeRepository() {
  const root = exampleRoot();
  return { root, name: path2.basename(root), source: "example" };
}

// server/knowledge.mjs
var import_ignore = __toESM(require_ignore(), 1);

// server/codegraph-session.mjs
import { execFile } from "node:child_process";
import { promisify } from "node:util";
var execute = promisify(execFile);
var projects = new Map;
var pending = new Map;

// server/knowledge.mjs
var DEFAULT_REPO = activeRepository().root;
var IGNORED = new Set([".git", ".codeforest", ".codebase-memory", "HermesLatest", "EngraphisLatest", "GraphitiLatest", ".hh", "vendored", "recovered", ".cache", "tmp", "fixtures", "node_modules", ".venv", "venv", "dist", "build", "outputs", "recovery", "coverage", ".next", "db", "data", ".codex", "vendor"]);
var SOURCE_EXT = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".py", ".pyi", ".rs", ".php", ".java", ".kt", ".swift", ".go", ".cpp", ".c", ".cs", ".hpp", ".h", ".rb", ".html", ".css", ".scss", ".vue", ".svelte", ".sql", ".sh", ".ps1", ".dart", ".lua", ".ex", ".zig", ".r", ".scala", ".pl", ".clj"]);
var CONFIG_EXT = new Set([".json", ".jsonc", ".json5", ".toml", ".yaml", ".yml", ".xml", ".ini", ".conf", ".properties", ".cfg", ".lock"]);
var DOCUMENT_EXT = new Set([".md", ".mdx", ".markdown", ".rst", ".txt", ".adoc", ".wiki"]);
var cache = new Map;
var listing = new Map;

// server/git-tools.mjs
var MAX_BUFFER = 32 * 1024 * 1024;
var exclusions = new Map;
function runGit(root, args, { timeout = 15000, allowFailure = false, input } = {}) {
  try {
    return execFileSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout,
      maxBuffer: MAX_BUFFER,
      windowsHide: true,
      stdio: input === undefined ? ["ignore", "pipe", "pipe"] : ["pipe", "pipe", "pipe"],
      ...input === undefined ? {} : { input }
    }).replace(/\r\n/g, `
`);
  } catch (error) {
    if (allowFailure)
      return String(error?.stdout || "");
    const detail = String(error?.stderr || error?.message || error).trim().split(`
`)[0];
    throw new Error(`git ${args[0] || ""} failed: ${detail}`);
  }
}
var polling = new Map;

// server/coding.mjs
var canonical = (p) => fs3.realpathSync.native(path3.resolve(p));
var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function stateRoot(root, repositoryId) {
  if (!uuid.test(repositoryId))
    throw Error("invalid_repository");
  const git = gitDirectory(root);
  const dir = path3.join(git, "codeforest", repositoryId);
  fs3.mkdirSync(dir, { recursive: true, mode: 448 });
  if (canonical(dir) !== dir)
    throw Error("invalid_binding");
  return dir;
}
function gitDirectory(root) {
  const candidate = path3.join(root, ".git");
  const info = fs3.lstatSync(candidate);
  if (info.isDirectory())
    return canonical(candidate);
  if (!info.isFile())
    throw Error("invalid_git_directory");
  return canonical(runGit(root, ["rev-parse", "--absolute-git-dir"]).trim());
}

// server/review-handoffs.mjs
var uuid2 = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
var maxFindingText = 20000;
function normalizeFindings(findings) {
  if (!Array.isArray(findings) || !findings.length)
    throw Error("findings_required");
  if (findings.length > 100)
    throw Error("too_many_findings");
  return findings.map((finding) => {
    if (!finding || typeof finding !== "object" || Array.isArray(finding))
      throw Error("invalid_finding");
    if (typeof finding.title !== "string" || !finding.title.trim())
      throw Error("finding_title_required");
    let copy;
    try {
      copy = JSON.parse(JSON.stringify(finding));
    } catch {
      throw Error("invalid_finding");
    }
    for (const [key, value] of Object.entries(copy)) {
      if (typeof value === "string" && value.length > maxFindingText)
        throw Error("finding_too_large");
      if (key === "title")
        copy[key] = value.trim();
    }
    if (JSON.stringify(copy).length > 32000)
      throw Error("finding_too_large");
    return copy;
  });
}

class ReviewHandoffs {
  constructor(root, repositoryId) {
    this.directory = path4.join(stateRoot(root, repositoryId), "reviews");
  }
  ensure() {
    fs4.mkdirSync(this.directory, { recursive: true, mode: 448 });
    const info = fs4.lstatSync(this.directory);
    if (!info.isDirectory() || info.isSymbolicLink() || fs4.realpathSync.native(this.directory) !== this.directory)
      throw Error("invalid_review_store");
    return this.directory;
  }
  file(id) {
    if (!uuid2.test(String(id)))
      throw Error("invalid_review");
    return path4.join(this.directory, id + ".json");
  }
  findingsFile(id) {
    if (!uuid2.test(String(id)))
      throw Error("invalid_review");
    return path4.join(this.directory, id + ".findings.json");
  }
  get(id) {
    const file = this.file(id);
    try {
      const info = fs4.lstatSync(file);
      if (!info.isFile() || info.nlink !== 1 || fs4.realpathSync.native(file) !== file)
        throw Error("invalid_review");
      const value = JSON.parse(fs4.readFileSync(file, "utf8"));
      if (value?.version !== 1 || value.id !== id || !value.repositoryId || value.coderId !== "deepseek")
        throw Error("invalid_review");
      return value;
    } catch (error) {
      if (error?.code === "ENOENT")
        return null;
      throw error;
    }
  }
  create(handoff) {
    const file = this.file(handoff?.id);
    const existing = this.get(handoff.id) || (handoff.goal?.phase === "complete" ? this.findCompletedGoal(handoff.goal.id, handoff.goal.revision) : null);
    if (existing)
      return existing;
    this.ensure();
    const draft = file + "." + randomUUID2();
    fs4.writeFileSync(draft, JSON.stringify(handoff), { mode: 384, flag: "wx" });
    try {
      fs4.linkSync(draft, file);
    } catch (error) {
      if (error?.code === "EEXIST")
        return this.get(handoff.id);
      throw error;
    } finally {
      try {
        fs4.unlinkSync(draft);
      } catch {}
    }
    return handoff;
  }
  list() {
    let names = [];
    try {
      names = fs4.readdirSync(this.directory);
    } catch (error) {
      if (error?.code !== "ENOENT")
        throw error;
    }
    return names.filter((name) => /^[a-f0-9-]{36}\.json$/i.test(name)).map((name) => {
      try {
        return this.get(name.slice(0, -5));
      } catch {
        return null;
      }
    }).filter(Boolean).sort((left, right) => String(right.completedAt || "").localeCompare(String(left.completedAt || "")));
  }
  latest() {
    return this.list()[0] || null;
  }
  findCompletedGoal(goalId, revision) {
    return this.list().find((handoff) => handoff.goal?.id === goalId && handoff.goal?.revision === revision && handoff.goal?.phase === "complete") || null;
  }
  getFindings(id) {
    const file = this.findingsFile(id);
    try {
      const info = fs4.lstatSync(file);
      if (!info.isFile() || info.nlink !== 1 || fs4.realpathSync.native(file) !== file)
        throw Error("invalid_review_findings");
      const value = JSON.parse(fs4.readFileSync(file, "utf8"));
      if (value?.version !== 1 || value.assignmentId !== id || value.repositoryId !== this.repositoryId || !Array.isArray(value.findings))
        throw Error("invalid_review_findings");
      return value;
    } catch (error) {
      if (error?.code === "ENOENT")
        return null;
      throw error;
    }
  }
  publishFindings(id, { findings, summary = null, reviewer = null } = {}) {
    if (!this.get(id))
      throw Error("assignment_not_found");
    const normalized = normalizeFindings(findings);
    const publishedAt = new Date().toISOString();
    const previous = this.getFindings(id);
    const record = {
      version: 1,
      assignmentId: id,
      repositoryId: this.repositoryId,
      findings: normalized,
      ...typeof summary === "string" && summary.trim() ? { summary: summary.trim().slice(0, maxFindingText) } : {},
      ...typeof reviewer === "string" && reviewer.trim() ? { reviewer: reviewer.trim().slice(0, 120) } : {},
      ...previous?.firstPublishedAt ? { firstPublishedAt: previous.firstPublishedAt } : { firstPublishedAt: publishedAt },
      publishedAt
    };
    const file = this.findingsFile(id), draft = file + "." + randomUUID2();
    fs4.writeFileSync(draft, JSON.stringify(record), { mode: 384, flag: "wx" });
    fs4.renameSync(draft, file);
    return record;
  }
}

// server/test-evidence.mjs
import fs5 from "node:fs";
import path5 from "node:path";
function evidenceFile(root, repositoryId) {
  return path5.join(stateRoot(root, repositoryId), "test-evidence.jsonl");
}
function listTestEvidence(root, repositoryId) {
  let raw = "";
  try {
    raw = fs5.readFileSync(evidenceFile(root, repositoryId), "utf8");
  } catch (error) {
    if (error?.code === "ENOENT")
      return [];
    throw error;
  }
  return raw.split(`
`).filter(Boolean).flatMap((line) => {
    try {
      const value = JSON.parse(line);
      return value?.version === 1 && value.state ? [value] : [];
    } catch {
      return [];
    }
  }).reverse();
}
function recordedTestEvidence(root, repositoryId, head) {
  const rows = listTestEvidence(root, repositoryId);
  return rows.find((row) => row.head && (!head || row.head === head)) || null;
}

// server/goal-review.mjs
var goalUuid = /^goal-([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i;
var sha = /^[a-f0-9]{40,64}$/i;
function normalizeGoalView(value) {
  if (!value || typeof value !== "object")
    return null;
  const base = value.goal && typeof value.goal === "object" ? value.goal : value;
  if (typeof base.id !== "string" || !Number.isSafeInteger(base.revision) || typeof base.phase !== "string")
    return null;
  const roundsStarted = Number(value.roundsStarted ?? base.roundsStarted ?? 0);
  const createdAt = Number(value.createdAt ?? base.createdAt);
  const updatedAt = Number(value.updatedAt ?? base.updatedAt);
  const maxGoalRounds = Number(value.maxGoalRounds ?? base.maxGoalRounds);
  return {
    id: base.id,
    revision: base.revision,
    objective: typeof base.objective === "string" ? base.objective : "",
    phase: base.phase,
    roundsStarted: Number.isFinite(roundsStarted) ? roundsStarted : 0,
    ...Number.isFinite(maxGoalRounds) ? { maxGoalRounds } : {},
    ...Number.isFinite(createdAt) ? { createdAt } : {},
    ...Number.isFinite(updatedAt) ? { updatedAt } : {},
    ...typeof value.activation === "string" ? { activation: value.activation } : {}
  };
}
function git(root, args) {
  try {
    return execFileSync2("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 8000,
      maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"]
    }).replace(/\r\n/g, `
`);
  } catch {
    return "";
  }
}
function goalReviewId(goal) {
  const match = goalUuid.exec(String(goal?.id || ""));
  if (!match)
    throw Error("invalid_goal_id");
  return match[1].toLowerCase();
}
function branchAt(root, head) {
  const rows = git(root, ["for-each-ref", "--points-at", head, "--format=%(refname:short)", "refs/heads"]).split(`
`).filter(Boolean);
  if (!rows.length)
    return null;
  const current = git(root, ["branch", "--show-current"]).trim();
  return rows.includes(current) ? current : rows[0];
}
function goalHeadNow(root) {
  const head = git(root, ["rev-parse", "--verify", "HEAD"]).trim();
  if (!sha.test(head))
    return null;
  return { head, branch: git(root, ["branch", "--show-current"]).trim() || null, source: "working tree at Goal completion" };
}
function goalHeadAt(root, timestampMs) {
  if (!Number.isFinite(timestampMs))
    return null;
  const goalSecond = Math.floor(timestampMs / 1000);
  let best = null, boundary = false;
  for (const line of git(root, ["reflog", "show", "--date=unix", "--format=%H %gd", "HEAD"]).split(`
`)) {
    const match = /^([a-f0-9]{40,64}) HEAD@\{(\d+)\}$/i.exec(line.trim());
    if (!match)
      continue;
    const at = Number(match[2]);
    if (at === goalSecond)
      boundary = true;
    if (at >= goalSecond || best && at <= best.at)
      continue;
    best = { head: match[1], at };
  }
  if (boundary || !best)
    return null;
  return { head: best.head, branch: branchAt(root, best.head), at: new Date(best.at * 1000).toISOString(), source: "git reflog strictly before Goal timestamp" };
}
function contentText(content) {
  return Array.isArray(content) ? content.filter((part) => part?.type === "text" && typeof part.text === "string").map((part) => part.text).join(`
`).trim() : "";
}
function goalFinalResponse(records, goal) {
  const events = (records || []).map((record) => record?.event || record).filter((event) => event && typeof event === "object");
  const completion = events.find((event) => event.type === "goal/change" && event.data?.operation === "complete" && event.data?.goal?.id === goal?.id && event.data.goal.revision === goal?.revision);
  if (!completion || !Number.isSafeInteger(completion.seq))
    return null;
  const from = completion.seq;
  const endEvent = events.find((event) => event.type === "turn/end" && event.seq > from);
  if (!endEvent || !Number.isSafeInteger(endEvent.seq))
    return null;
  const end = endEvent.seq;
  let candidates = events.filter((event) => event.seq > from && event.seq < end && event.type === "assistant/message").map((event) => ({ seq: event.seq, text: contentText(event.data?.message?.content) })).filter((event) => event.text);
  if (!candidates.length) {
    let turnStart = null;
    for (const event of events) {
      if (event.seq > from)
        break;
      if (event.type === "turn/start" && event.seq < from)
        turnStart = event.seq;
    }
    if (turnStart !== null)
      candidates = events.filter((event) => event.seq > turnStart && event.seq < from && event.type === "assistant/message").map((event) => ({ seq: event.seq, text: contentText(event.data?.message?.content) })).filter((event) => event.text);
  }
  const last = candidates.at(-1);
  return last ? { text: last.text, seq: last.seq, completionSeq: completion.seq } : null;
}
function publishGoalReviewHandoff({
  root,
  repositoryId,
  sessionId,
  sessionTitle = null,
  goal,
  response = null,
  baseline = null,
  final = null,
  requestId = null
}) {
  goal = normalizeGoalView(goal) || goal;
  if (!goal || goal.phase !== "complete")
    throw Error("goal_not_complete");
  const id = goalReviewId(goal);
  const reviews = new ReviewHandoffs(root, repositoryId);
  const existing = reviews.get(id) || reviews.findCompletedGoal(goal.id, goal.revision);
  if (existing)
    return existing;
  const createdAtMs = Number(goal.createdAt), completedAtMs = Number(goal.updatedAt);
  const start = baseline?.head ? baseline : Number.isFinite(createdAtMs) ? goalHeadAt(root, createdAtMs) : null;
  const end = final?.head ? final : Number.isFinite(completedAtMs) ? goalHeadAt(root, completedAtMs) : null;
  const evidence = end?.head ? recordedTestEvidence(root, repositoryId, end.head) : null;
  const createdAt = Number.isFinite(createdAtMs) ? new Date(createdAtMs).toISOString() : null;
  const completedAt = Number.isFinite(completedAtMs) ? new Date(completedAtMs).toISOString() : new Date().toISOString();
  const missingEvidence = [];
  if (!start?.head)
    missingEvidence.push("goal_baseline_commit");
  if (!end?.head)
    missingEvidence.push("goal_final_commit");
  if (typeof response !== "string" || !response.trim())
    missingEvidence.push("goal_final_response");
  if (!evidence)
    missingEvidence.push("test_evidence");
  missingEvidence.push("goal_scope");
  const verification = evidence ? {
    state: "recorded",
    outcome: evidence.state,
    headMatches: true,
    head: evidence.head,
    branch: evidence.branch || null,
    paths: evidence.paths || [],
    summary: evidence.summary || null,
    cases: evidence.cases || [],
    incomplete: !!evidence.incomplete,
    completedAt: evidence.completedAt || null,
    ...evidence.completedAt && Date.parse(evidence.completedAt) > Date.parse(completedAt) ? { recordedAfterGoalCompletion: true } : {}
  } : { state: "not_recorded", reason: "no_matching_test_run" };
  const handoff = {
    version: 1,
    id,
    repositoryId,
    coderId: "deepseek",
    origin: "native_goal",
    requestId,
    threadId: sessionId,
    sessionTitle: sessionTitle || null,
    goal: {
      id: goal.id,
      revision: goal.revision,
      objective: goal.objective,
      phase: goal.phase,
      roundsStarted: Number.isFinite(Number(goal.roundsStarted)) ? Number(goal.roundsStarted) : 0,
      ...Number.isFinite(Number(goal.maxGoalRounds)) ? { maxGoalRounds: Number(goal.maxGoalRounds) } : {},
      ...Number.isFinite(createdAtMs) ? { createdAt: createdAtMs } : {},
      ...Number.isFinite(completedAtMs) ? { updatedAt: completedAtMs } : {}
    },
    prompt: goal.objective,
    finalResponse: typeof response === "string" && response.trim() ? response : null,
    baseline: {
      head: start?.head || null,
      branch: start?.branch || null,
      source: start?.source || null,
      ...start?.at ? { observedAt: start.at } : {}
    },
    final: {
      head: end?.head || null,
      branch: end?.branch || null,
      headChanged: start?.head && end?.head ? start.head !== end.head : null,
      source: end?.source || null,
      ...end?.at ? { observedAt: end.at } : {}
    },
    scope: { files: [], tests: [], preserve: [], state: "not_recorded", reason: "native_goal_has_no_structured_scope" },
    verification,
    missingEvidence,
    createdAt,
    completedAt
  };
  return reviews.create(handoff);
}

// integrations/dsh/src/goal-review.ts
var home = process.env.CODEFOREST_CONNECTION_DIR || path6.join(process.env.LOCALAPPDATA || path6.join(os2.homedir(), ".local", "share"), "CodeForest", "connections");
var canonicalRoot = (value) => {
  try {
    return fs6.realpathSync.native(value);
  } catch {
    return "";
  }
};
function bindings() {
  try {
    const rows = JSON.parse(fs6.readFileSync(path6.join(home, "repositories.json"), "utf8"));
    return Array.isArray(rows) ? rows.filter((row) => row?.enabled && typeof row.repositoryId === "string" && typeof row.root === "string") : [];
  } catch {
    return [];
  }
}
function bindingForRoot(root) {
  const real = canonicalRoot(root);
  if (!real)
    return;
  return bindings().find((row) => canonicalRoot(row.root) === real);
}
function log(error) {
  console.error("CodeForest Goal review", error instanceof Error ? error.message : String(error));
}
function installGoalReviewPublisher(ctx) {
  const sc = ctx.sessionController;
  if (!sc || typeof ctx.on !== "function")
    return () => {};
  let closed = false;
  const starts = new Map;
  const pending = new Map;
  const timers = new Set;
  const idleChecks = new Set;
  const enqueue = (sessionId, root, repositoryId, goal, baseline, final) => {
    const key = goal.id + "@" + goal.revision;
    if (!pending.has(key))
      pending.set(key, { key, sessionId, root, repositoryId, goal: { ...goal }, baseline, final, attempts: 0 });
  };
  const directoryOf = (agent) => {
    try {
      return canonicalRoot(ctx.workingDirectory?.get(agent?.session ?? agent));
    } catch {}
    return canonicalRoot(agent?.session?.header?.cwd || "");
  };
  const readEvents = async (sessionId) => {
    try {
      const result = await sc.events({ address: { kind: "session", sessionId }, maxMessages: 120 }, AbortSignal.timeout(20000));
      return Array.isArray(result?.records) ? result.records : [];
    } catch (error) {
      log(error);
      return [];
    }
  };
  const publishSession = async (sessionId) => {
    if (closed)
      return;
    const items = [...pending.values()].filter((item) => item.sessionId === sessionId);
    if (!items.length)
      return;
    for (const item of items)
      pending.delete(item.key);
    let sessionTitle = null;
    try {
      const projection = await sc.projections({ sessionId }, AbortSignal.timeout(1e4));
      sessionTitle = typeof projection?.values?.title === "string" ? projection.values.title : null;
    } catch {}
    const records = await readEvents(sessionId);
    for (const item of items) {
      try {
        publishGoalReviewHandoff({
          root: item.root,
          repositoryId: item.repositoryId,
          sessionId,
          sessionTitle,
          goal: item.goal,
          response: goalFinalResponse(records, item.goal)?.text ?? null,
          baseline: item.baseline,
          final: item.final
        });
      } catch (error) {
        log(error);
        if (!closed && item.attempts < 2) {
          pending.set(item.key, { ...item, attempts: item.attempts + 1 });
          const timer = setTimeout(() => {
            timers.delete(timer);
            publishSession(sessionId);
          }, 1500);
          timer.unref?.();
          timers.add(timer);
        }
      }
    }
  };
  function hasPending(sessionId) {
    return [...pending.values()].some((item) => item.sessionId === sessionId);
  }
  function scheduleIdleCheck(sessionId) {
    if (closed || idleChecks.has(sessionId) || !hasPending(sessionId))
      return;
    idleChecks.add(sessionId);
    const timer = setTimeout(() => {
      timers.delete(timer);
      idleChecks.delete(sessionId);
      checkIdle(sessionId);
    }, 1500);
    timer.unref?.();
    timers.add(timer);
  }
  async function checkIdle(sessionId) {
    if (closed || !hasPending(sessionId))
      return;
    try {
      const state = await sc.state({ sessionId }, AbortSignal.timeout(1e4));
      if (state?.running === false)
        await publishSession(sessionId);
      else if (state?.running !== true)
        scheduleIdleCheck(sessionId);
    } catch {
      scheduleIdleCheck(sessionId);
    }
  }
  const offGoal = ctx.on("goal/changed", (payload) => {
    const agent = payload?.agent, change = payload?.change, goal = normalizeGoalView(change?.goal);
    if (!agent?.id || !change || !goal?.id)
      return;
    const root = directoryOf(agent);
    if (!root)
      return;
    if (change.operation === "create") {
      const head = goalHeadNow(root);
      if (head)
        starts.set(goal.id, { ...head, source: "working tree at native Goal creation" });
      return;
    }
    if (change.operation !== "complete" || goal.phase !== "complete")
      return;
    const repository = bindingForRoot(root);
    if (!repository)
      return;
    const final = goalHeadNow(root);
    const baseline = starts.get(goal.id) || null;
    enqueue(agent.id, root, repository.repositoryId, goal, baseline, final);
    checkIdle(agent.id);
  });
  const offStatus = ctx.on("agent/status", (payload) => {
    if (payload?.status === "idle" && payload?.agent?.id)
      publishSession(payload.agent.id);
  });
  const reconcile = async () => {
    try {
      const listed = await sc.list({}, AbortSignal.timeout(20000));
      const items = Array.isArray(listed?.items) ? listed.items : [];
      for (const item of items) {
        if (closed)
          return;
        const goal = normalizeGoalView(item?.projections?.values?.goal);
        if (goal?.phase !== "complete" || !goal.id || !item.cwd)
          continue;
        const root = canonicalRoot(item.cwd);
        const repository = bindingForRoot(root);
        if (!repository)
          continue;
        enqueue(item.sessionId, root, repository.repositoryId, goal, starts.get(goal.id) || null, null);
        if (item.running === false)
          await publishSession(item.sessionId);
        else
          checkIdle(item.sessionId);
      }
    } catch (error) {
      log(error);
    }
  };
  reconcile();
  return () => {
    closed = true;
    for (const timer of timers)
      clearTimeout(timer);
    timers.clear();
    idleChecks.clear();
    pending.clear();
    if (typeof offGoal === "function")
      offGoal();
    if (typeof offStatus === "function")
      offStatus();
  };
}

// integrations/dsh/src/dsh-bridge.ts
var SYMBOL = Symbol.for("codeforest.dsh-session-bridge");
var home2 = process.env.CODEFOREST_CONNECTION_DIR || path7.join(process.env.LOCALAPPDATA || path7.join(os3.homedir(), ".local", "share"), "CodeForest", "connections");
var stateFile = path7.join(home2, "dsh-bridge.json");
function reply(res, status, value) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(value));
}
async function body(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64000)
      throw new Error("payload_too_large");
  }
  const parsed = raw ? JSON.parse(raw) : {};
  return parsed && typeof parsed === "object" ? parsed : {};
}
function sessionIdOf(value) {
  if (typeof value !== "string" || !value || value.length > 200)
    throw new Error("invalid_session");
  return value;
}
function installDshBridge(ctx) {
  const sc = ctx.sessionController;
  if (!sc)
    throw new Error("DSH session controller is unavailable.");
  const prior = globalThis[SYMBOL];
  if (prior?.close)
    prior.close();
  const token = randomBytes(32).toString("hex");
  const signal = (ms) => AbortSignal.timeout(ms);
  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.origin || !["GET", "POST"].includes(req.method || "") || req.headers.authorization !== "Bearer " + token) {
        reply(res, 401, { error: "unauthorized" });
        return;
      }
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname === "/health") {
        reply(res, 200, { ok: true, service: "codeforest-dsh-session-bridge", version: 1 });
        return;
      }
      if (url.pathname === "/sessions" && req.method === "GET") {
        reply(res, 200, await sc.list({}, signal(20000)));
        return;
      }
      if (url.pathname === "/goal" && req.method === "POST") {
        const input = await body(req);
        const sessionId = sessionIdOf(input.sessionId);
        if (typeof input.objective !== "string" || !input.objective.trim() || input.objective.length > 50000) {
          throw new Error("invalid_objective");
        }
        if (input.maxGoalRounds !== undefined && (!Number.isSafeInteger(input.maxGoalRounds) || Number(input.maxGoalRounds) < 1)) {
          throw new Error("invalid_max_goal_rounds");
        }
        const resolved = await sc.resolveAgent(sessionId);
        if (resolved?.error) {
          reply(res, 200, { ok: false, error: resolved.error.code || "session_unavailable" });
          return;
        }
        const goals = ctx.goals;
        if (!goals) {
          reply(res, 200, { ok: false, error: "goal_service_unavailable" });
          return;
        }
        const current = goals.get(resolved.agent);
        const expectedGoalId = typeof input.expectedGoalId === "string" ? input.expectedGoalId : null;
        const expectedRevision = Number.isSafeInteger(input.expectedRevision) ? Number(input.expectedRevision) : null;
        if (!current) {
          if (expectedGoalId || expectedRevision !== null) {
            reply(res, 200, { ok: false, error: "goal_not_found" });
            return;
          }
          const view = goals.create(resolved.agent, {
            objective: input.objective.trim(),
            ...input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }
          });
          reply(res, 200, { ok: true, action: "created", goal: view });
          return;
        }
        if (expectedGoalId && expectedRevision !== null) {
          if (current.id !== expectedGoalId || current.revision !== expectedRevision) {
            reply(res, 200, { ok: false, error: "goal_conflict", goal: current });
            return;
          }
          const view = goals.edit(resolved.agent, { id: expectedGoalId, revision: expectedRevision }, {
            objective: input.objective.trim(),
            ...input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }
          });
          reply(res, 200, { ok: true, action: "edited", goal: view });
          return;
        }
        if (current.phase === "complete") {
          const view = goals.create(resolved.agent, {
            objective: input.objective.trim(),
            ...input.maxGoalRounds === undefined ? {} : { maxGoalRounds: input.maxGoalRounds }
          });
          reply(res, 200, { ok: true, action: "created", goal: view });
          return;
        }
        reply(res, 200, { ok: false, error: "goal_revision_required", goal: current });
        return;
      }
      if (url.pathname === "/state" && req.method === "GET") {
        const sessionId = sessionIdOf(url.searchParams.get("sessionId"));
        reply(res, 200, await sc.state({ sessionId }, signal(20000)));
        return;
      }
      if (url.pathname === "/projections" && req.method === "GET") {
        const sessionId = sessionIdOf(url.searchParams.get("sessionId"));
        reply(res, 200, await sc.projections({ sessionId }, signal(20000)));
        return;
      }
      if (url.pathname === "/events" && req.method === "GET") {
        const sessionId = sessionIdOf(url.searchParams.get("sessionId"));
        const maxMessages = Math.max(1, Math.min(120, Number(url.searchParams.get("maxMessages")) || 60));
        reply(res, 200, await sc.events({
          address: { kind: "session", sessionId },
          maxMessages
        }, signal(20000)));
        return;
      }
      if (url.pathname === "/wait" && req.method === "GET") {
        const sessionId = sessionIdOf(url.searchParams.get("sessionId"));
        const timeoutMs = Math.max(0, Math.min(25000, Number(url.searchParams.get("timeoutMs")) || 1e4));
        const afterSeq = url.searchParams.has("afterSeq") ? Number(url.searchParams.get("afterSeq")) : undefined;
        reply(res, 200, await sc.wait({ sessionId, timeoutMs, ...Number.isFinite(afterSeq) ? { afterSeq } : {} }, signal(timeoutMs + 5000)));
        return;
      }
      if (url.pathname === "/prompt" && req.method === "POST") {
        const input = await body(req);
        const sessionId = sessionIdOf(input.sessionId);
        if (typeof input.requestId !== "string" || !input.requestId || input.requestId.length > 200 || typeof input.prompt !== "string" || !input.prompt.trim() || input.prompt.length > 16000) {
          throw new Error("invalid_prompt");
        }
        const mode = input.mode === "steer" ? "steer" : "queue";
        reply(res, 200, await sc.prompt({
          requestId: input.requestId,
          sessionId,
          mode,
          content: [{ type: "text", text: input.prompt }]
        }, signal(30000)));
        return;
      }
      if (url.pathname === "/cancel" && req.method === "POST") {
        const input = await body(req);
        reply(res, 200, await sc.cancel({ sessionId: sessionIdOf(input.sessionId) }, signal(20000)));
        return;
      }
      reply(res, 404, { error: "not_found" });
    } catch (error) {
      reply(res, 400, { error: String(error?.message || error).slice(0, 300) });
    }
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : 0;
    fs7.mkdirSync(home2, { recursive: true, mode: 448 });
    fs7.writeFileSync(stateFile, JSON.stringify({ version: 1, port, token, pid: process.pid }), { mode: 384 });
    console.log("CodeForest DSH session bridge listening on loopback port " + port + ".");
  });
  server.on("error", (error) => console.error("CodeForest DSH session bridge", error.message));
  const stopGoalReview = installGoalReviewPublisher(ctx);
  const close = () => {
    stopGoalReview();
    try {
      const current = JSON.parse(fs7.readFileSync(stateFile, "utf8"));
      if (current.token === token)
        fs7.rmSync(stateFile, { force: true });
    } catch {}
    server.close();
    if (globalThis[SYMBOL]?.token === token)
      delete globalThis[SYMBOL];
  };
  globalThis[SYMBOL] = { token, close };
  ctx.effect(() => close, "codeforest: DSH session bridge");
}

// integrations/dsh/src/index.ts
var here = path8.dirname(fileURLToPath2(import.meta.url));
var graphUi = path8.resolve(here, "..", "..", "..");
var codeforestPort = 5288;
var inject = ["workingDirectory", "sessionController", "goals"];
function apply(ctx) {
  ctx.effect(() => {
    const node = process.env.DSH_NODE_EXECUTABLE || process.execPath;
    const launcher = spawn(node, [path8.join(graphUi, "server", "launch.mjs")], {
      cwd: graphUi,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      windowsHide: true,
      stdio: "ignore"
    });
    launcher.on("error", (error) => console.error("CodeForest launcher", error.message));
    return () => {};
  }, "codeforest: local CodeForest workspace server");
  installSelectionContext(ctx);
  installDshBridge(ctx);
}
export {
  apply,
  codeforestPort,
  inject
};
