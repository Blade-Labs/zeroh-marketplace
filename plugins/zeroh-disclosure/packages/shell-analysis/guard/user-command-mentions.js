// SPDX-License-Identifier: AGPL-3.0-only

// Text that names a user-only ZeroH command (#1746).
//
// Naming one is not running it, but a program can be handed the text and run
// it (`script -c`), or type it into the user's own session (`tmux send-keys`),
// where it would count as the user's. Neither those programs nor the ways text
// travels between two of them can be listed completely. So a mention is
// refused, except when every program in the command is on the short list of
// plain text programs below. Add to that list only what can't start a program
// or write a file by itself; a refused command can be split in two.
import { shellReadings } from '../shell-scan.js';

const NAME_RE = /zeroh-disclosure/iu;
// The CLI, one of the plugin's scripts or the slash form; a path or a branch
// that only contains the name is none of these.
const CLI_RE =
  /zeroh-disclosure(?:(?:\.(?:m?js|ps1|cmd|exe))?(?![\w./\\-])|[\w./\\-]{0,200}[\\/](?:bin|commands[\\/]scripts)[\\/])/iu;
const SLASH_RE =
  /zeroh-disclosure:(?:settings|uninstall|report-miss)(?![\w.-])/iu;
const CHANGE_RE =
  /\b(?:proxy[\s'",\\]{1,20}(?:on|off)|vault[\s'",\\]{1,20}clear|receipts[\s'",\\]{1,20}keep|uncertain[\s'",\\]{1,20}(?:pass|block)|reports[\s'",\\]{1,20}delete)\b/iu;

// The part of each simple command in `text` after the first match of `start`.
// Plain searches on it keep the time linear: a check that runs out of time
// lets the command through.
function after(text, start) {
  return text.split(/[\r\n;&|]+/u).flatMap((piece) => {
    const at = piece.search(start);
    return at < 0 ? [] : [piece.slice(at)];
  });
}

const namesGrant = (text) =>
  after(text, NAME_RE).some((rest) =>
    /\b(?:allow|unmask|statusline)\b/iu.test(rest),
  );

const namesChange = (text) =>
  SLASH_RE.test(text) ||
  after(text, CLI_RE).some(
    (rest) =>
      CHANGE_RE.test(rest) ||
      (/\buninstall\b/iu.test(rest) && /--yes\b/iu.test(rest)) ||
      (/\bdoctor\b/iu.test(rest) && /--fix\b/iu.test(rest)),
  );

const names = (text) => namesGrant(text) || namesChange(text);

// The common programs that type into a session. They can add the rest of a
// slash command as key names or in a later call, so its start is enough; and
// Claude Code also takes the short form.
const TYPING_PROGRAMS = new Set([
  'claude',
  'expect',
  'herdr',
  'screen',
  'tmux',
  'wtype',
  'xdotool',
  'ydotool',
  'zellij',
]);
const TYPED_RE =
  /(?<![\w.~-])\/zeroh-disclosure(?![\w./-])|zeroh-disclosure:[a-z]|(?:^\s*|['"])\/(?:allow|doctor|proxy|settings|uninstall|unmask|report-miss)(?![\w./-])/iu;
// Arithmetic, `${…}` and `$[…]` can run or assign text the parser does not
// report as a command.
const UNREAD_RE = /\(\(|\$[[{]/u;

const PLAIN_PROGRAMS = new Set([
  'cat',
  'cd',
  'cut',
  'diff',
  'echo',
  'egrep',
  'fgrep',
  'grep',
  'head',
  'jq',
  'ls',
  'printf',
  'rg',
  'tail',
  'tr',
  'wc',
  'get-childitem',
  'get-content',
  'select-object',
  'select-string',
  'sls',
  'write-host',
  'write-output',
]);
// git and gh by subcommand: `git -c`, an alias or `gh alias` can run a program.
const PLAIN_SUBCOMMANDS = new Map([
  [
    'git',
    new Set([
      'add',
      'branch',
      'checkout',
      'commit',
      'diff',
      'grep',
      'log',
      'push',
      'show',
      'stash',
      'status',
      'switch',
      'tag',
      'worktree',
    ]),
  ],
  ['gh', new Set(['api', 'issue', 'pr', 'search'])],
]);
// Options, in any abbreviation, with which these run a program or write a file.
const ACTIVE_OPTIONS = new Map([
  // Sets a variable, such as GIT_EDITOR.
  ['printf', /^-v/u],
  ['rg', /^--(?:pre|hostname-bin)/u],
  ['git', /^(?:--(?:e|op|ou|rec|up)|-[A-Za-z]*O|ext::)/u],
]);

function isPlain(command) {
  if (
    !command.program ||
    command.foreignCode ||
    command.dynamicCode ||
    command.dynamicProgram ||
    // GIT_EDITOR, PAGER, GH_BROWSER… name a program to run.
    command.assignments?.length ||
    command.launchers?.length
  )
    return false;
  let args = (command.args ?? []).map((word) => String(word.value));
  const active = ACTIVE_OPTIONS.get(command.program);
  if (active && args.some((arg) => active.test(arg))) return false;
  const subcommands = PLAIN_SUBCOMMANDS.get(command.program);
  if (!subcommands) return PLAIN_PROGRAMS.has(command.program);
  if (args[0] === '--no-pager') args = args.slice(1);
  if (args[0] === '-C') args = args.slice(2);
  return subcommands.has(args[0]);
}

function writesFile(command) {
  return (command.redirects ?? []).some(
    (redirect) =>
      redirect.op.includes('>') &&
      !/^(?:\/dev\/null|\$null|\d)$/iu.test(redirect.target?.value ?? ''),
  );
}

// True when `command` is given a user-only command, also in parts: tmux joins
// its arguments itself.
function isGiven(command) {
  const words = command.words.map((word) => String(word.value));
  return (
    names(words.join(' ')) ||
    names(words.join('')) ||
    (TYPING_PROGRAMS.has(command.program) &&
      words.some((word) => TYPED_RE.test(word)))
  );
}

// True when `text` may run a user-only ZeroH command. Without a shell (an MCP
// input) any mention counts; so does one in a command that can't be read.
export function mentionsUserCommand(text, shell) {
  if (!shell) return namesGrant(text);
  const named = names(text);
  const readings = shellReadings(text, shell).filter((reading) => reading.ok);
  if (!readings.length) return named;
  return readings.some(({ commands }) => {
    if (!named && !commands.some(isGiven)) return false;
    return (
      !commands.length ||
      UNREAD_RE.test(text) ||
      !commands.every(isPlain) ||
      // A file written here could be a hook the next program starts.
      (commands.length > 1 && commands.some(writesFile))
    );
  });
}
