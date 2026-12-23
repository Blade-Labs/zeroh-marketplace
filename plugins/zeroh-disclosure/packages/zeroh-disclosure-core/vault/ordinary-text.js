// SPDX-License-Identifier: AGPL-3.0-only

// Text that was found only because a secret-like key stood next to it and that
// also occurs in ordinary work: a divider line, a path of plain words, or a
// phrase. It is masked next to its key, never everywhere in the project. The
// rule stands apart from the detector, so a vault works without loading it.
const DIVIDER = /^([-=_*~#.+])(?:[ \t]*\1){3,}$/u;
const WORD_PATH = /^[a-z]+(?:[-_.][a-z]+)*(?:\/[a-z]+(?:[-_.][a-z]+)*)+\/?$/iu;
const PHRASE =
  /^\p{L}[\p{L}'’-]*[,;:]?(?:[ \t]+\p{L}[\p{L}'’-]*[,;:]?)+[.!?]?$/u;

// Words and paths after a password name can be a passphrase, so those still
// match everywhere. So do values from .env and values the user reported.
export function isOrdinaryText({ type, value, source = 'detected' }) {
  if (source !== 'detected' && source !== 'prompt') return false;
  const text = String(value).trim();
  if (DIVIDER.test(text)) return true;
  if (type === 'PASSWORD') return false;
  return (
    (WORD_PATH.test(text) && !/[a-z][A-Z]/u.test(text)) || PHRASE.test(text)
  );
}
