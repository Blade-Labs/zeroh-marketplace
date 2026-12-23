// Ordinary text that can follow a secret-like key and is never the secret:
// a divider line, and a relative path of plain words.

// One mark repeated four times or more, also with spaces between.
function isDivider(value) {
  return /^([-=_*~#.+])(?:[ \t]*\1){3,}$/u.test(value.trim());
}

// `docs/roadmap/lib/`. A digit or a capital makes a possible base64 key, which
// stays a secret.
const WORD_PATH = /^[a-z]+(?:[-_.][a-z]+)*(?:\/[a-z]+(?:[-_.][a-z]+)*)+\/?$/u;
const PASSWORD_NAME = /password|passwd|passphrase|(?:^|[_.-])pwd$/iu;

// Words with slashes can be a passphrase, so after a password name a path is
// still a value.
export function isOrdinaryValue(value, name = '') {
  return (
    isDivider(value) || (WORD_PATH.test(value) && !PASSWORD_NAME.test(name))
  );
}
