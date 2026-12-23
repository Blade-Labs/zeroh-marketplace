import { configurationLine } from './assignment-value.js';

// Whole documentation values only. Every word must be in this closed
// vocabulary; case, character diversity and entropy cannot grant an exemption.
const DOCUMENTATION_WORDS = new Set(
  (
    'api key keys token tokens access secret secrets pass passwd password pwd pw ' +
    'passphrase credential credentials auth bearer client id user username ' +
    'login email name host hostname port db database value string your my the here ' +
    'insert enter replace put placeholder example sample redacted xxx x ' +
    'change me changeme org account project region bucket url'
  ).split(' '),
);

export function isDocumentationPlaceholder(value) {
  // The 40-character whole-value bound includes both brackets.
  if (typeof value !== 'string' || !/^<[^<>\r\n]{1,38}>$/u.test(value))
    return false;
  const name = value.slice(1, -1).toLowerCase();
  // Preserve the explicitly documented spelling without allowing attached
  // digits on arbitrary words (for example, Password1 or Summer24).
  if (name === 'token1') return true;
  const words = name.split(/[-_. ]/u);
  if (/^[0-9]{1,2}$/u.test(words.at(-1))) words.pop();
  return (
    words.length > 0 && words.every((word) => DOCUMENTATION_WORDS.has(word))
  );
}

// A whole unquoted value that only names where a secret lives is a name, not a
// value (owner ruling, 11 Dec 2026): `$NAME`, `${NAME}`, `%NAME%`, `$env:Name`,
// `${env:Name}`, `$1`..`$9`, or `${NAME:-…}` whose operand is empty, `$NAME`,
// `${NAME}` or a documentation placeholder (one level; deeper is a value).
// NAME must read as an environment-variable name, upper case after `$` and `%`:
// letter words with at most 3 trailing digits, joined by underscores, so
// `HUNTER2`, `HUNTER_2` and `PASS1_WORD2` stay values. A quoted reference keeps
// the 1.0 rule (README, "References"): it is a value.
const NAME_CHARS = /^[A-Za-z0-9_]{1,64}$/u;
function environmentName(name, upper) {
  if (!NAME_CHARS.test(name)) return false;
  if (upper && /[a-z]/u.test(name)) return false;
  const parts = name.split('_');
  if (parts.length === 1) return /^[A-Za-z]{1,12}$/u.test(name);
  let lettered = 0;
  let word = false;
  for (const [index, part] of parts.entries()) {
    if (/^[A-Za-z]{1,15}[0-9]{0,3}$/u.test(part)) {
      lettered += 1;
      if (/^[A-Za-z]{2,15}$/u.test(part)) word = true;
    } else if (index === 0 || !/^[0-9]{1,3}$/u.test(part)) return false;
  }
  return lettered >= 2 && word;
}
const PLAIN_REFERENCE =
  /^(?:\$([A-Z0-9_]+)|%([A-Z0-9_]+)%|\$env:([A-Za-z0-9_]+)|\$\{env:([A-Za-z0-9_]+)\})$/u;
const POSITIONAL_REFERENCE = /^(?:\$[1-9]|\$\{[1-9]\})$/u;
const BRACED_REFERENCE = /^\$\{([A-Z0-9_]+)(?::?[-=?+](.*))?\}$/su;
const SHELL_OPERAND = /^\$(?:([A-Z0-9_]+)|\{([A-Z0-9_]+)\})$/u;
export function isPlainVariableReference(value) {
  const v = String(value);
  if (POSITIONAL_REFERENCE.test(v)) return true;
  const plain = PLAIN_REFERENCE.exec(v);
  if (plain) {
    const [, dollar, percent, env, bracedEnv] = plain;
    return environmentName(
      dollar ?? percent ?? env ?? bracedEnv,
      !(env ?? bracedEnv),
    );
  }
  const braced = BRACED_REFERENCE.exec(v);
  if (!braced || !environmentName(braced[1], true)) return false;
  const operand = braced[2] ?? '';
  const inner = SHELL_OPERAND.exec(operand);
  return (
    operand === '' ||
    Boolean(inner && environmentName(inner[1] ?? inner[2], true)) ||
    isDocumentationPlaceholder(operand)
  );
}

const isName = (value) =>
  isPlainVariableReference(value) || isDocumentationPlaceholder(value);
// Lines are read at most this far either side of a value, so a long line with
// many candidates stays linear.
const WINDOW = 200;

// The unquoted value text[start, end) is only a reference or a documentation
// placeholder, and the value really ends there. No quote may open it
// (`password="$X`). On a configuration line (assignment-value.js grammar) and
// in the config channel the value runs to the end of the line or a comment;
// elsewhere it ends at white space, `;`, a closing backtick or parenthesis
// (inline code in prose), or `,` or `.` that ends a sentence.
export function unquotedNameAt(text, start, end, context) {
  if (start > 0 && /["'`]/u.test(text[start - 1])) return false;
  const before = text.slice(Math.max(0, start - WINDOW), start);
  const lineStart = before.lastIndexOf('\n') + 1;
  const after = text.slice(end, end + WINDOW);
  const newline = after.indexOf('\n');
  const raw =
    before.slice(lineStart) +
    text.slice(start, end) +
    (newline < 0 ? after : after.slice(0, newline));
  const line = configurationLine(raw, context);
  const offset = before.length - lineStart;
  const wholeLine = lineStart > 0 || start <= WINDOW;
  if (context?.channel === 'config' || (wholeLine && line.rhs === offset)) {
    const valueEnd = offset + end - start;
    const comment = line.comment >= valueEnd;
    return (
      /^[ \t]*\r?$/u.test(
        raw.slice(valueEnd, comment ? line.comment : undefined),
      ) &&
      (comment || newline >= 0 || end + WINDOW >= text.length) &&
      isName(text.slice(start, end))
    );
  }
  // An unquoted scalar can run through the closing inline-code backtick,
  // parenthesis or sentence punctuation that ends it in prose.
  if (
    end - start > 1 &&
    /[`,.)]/u.test(text[end - 1]) &&
    (end === text.length || /[\s;`)]/u.test(text[end]))
  )
    end -= 1;
  const next = text.slice(end, end + 2);
  if (next && !/^(?:[\s;`)]|[,.](?:\s|$))/u.test(next)) return false;
  return isName(text.slice(start, end));
}
