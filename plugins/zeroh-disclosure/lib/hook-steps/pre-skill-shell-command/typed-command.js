// SPDX-License-Identifier: AGPL-3.0-only

// The user's own typed management command, proven by Claude Code itself.
//
// Claude Code runs UserPromptSubmit before a command's `!` block, and that
// event also fires for prompts Claude schedules, with nothing to tell them
// apart. PreSkillShellCommand (Claude Code 2.1.332) fires just before the `!`
// block and says who started the command. The change is made here, and the
// caller then stops the command, so its `!` block never runs.
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyzeShell } from '../../../packages/shell-analysis/shell-scan.js';
import { shellOf } from '../../../packages/shell-analysis/shell-tools.js';
import {
  applyManagement,
  slashToCli,
} from '../../../packages/zeroh-disclosure-core/user-authority.js';

const PLUGIN_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CLI = 'bin/zeroh-disclosure.mjs';
// What each command's `!` block runs before $ARGUMENTS (commands/*.md).
const BLOCKS = {
  allow: [CLI, 'allow'],
  doctor: [CLI, 'doctor'],
  unmask: [CLI, 'unmask'],
  uninstall: [CLI, 'uninstall', '--yes'],
  proxy: ['commands/scripts/proxy-status.js'],
  settings: ['commands/scripts/settings.js'],
  'report-miss': ['commands/scripts/report-miss.js'],
};

function sameFile(a, b) {
  try {
    return realpathSync(a) === realpathSync(b);
  } catch {
    return false;
  }
}

// The words of `command` when it is one plain command, else null: `X host;
// other`, a substitution, a redirect or a launcher is not a plain request.
function plainWords(command, shell) {
  const { ok, commands } = analyzeShell(String(command ?? ''), shell);
  if (!ok || commands.length !== 1) return null;
  const [only] = commands;
  if (
    only.inline ||
    only.dynamicProgram ||
    only.dynamicCode ||
    only.launchers?.length ||
    only.assignments?.length ||
    only.redirects?.length ||
    only.piped ||
    only.background ||
    only.words.some((word) => word.dynamic || word.brace || word.subs?.length)
  )
    return null;
  return only.words.map((word) => word.value);
}

// The CLI argv of a management command the user typed, or null for anything
// else: a read-only form, another plugin's command, or one started by Claude,
// a schedule or an app. `-p` and Agent SDK sessions also say "user", so only
// Claude Code's own interactive terminal counts.
export function typedManagementArgv(event, env = process.env) {
  if (
    event?.invoked_by !== 'user' ||
    event.command_source !== 'plugin' ||
    env.CLAUDE_CODE_ENTRYPOINT !== 'cli'
  )
    return null;
  const name = /^zeroh-disclosure:([a-z-]+)$/u.exec(
    String(event.command_name ?? ''),
  )?.[1];
  if (!name || !Object.hasOwn(BLOCKS, name)) return null;
  const words = plainWords(event.tool_input?.command, shellOf(event.tool_name));
  if (!words) return null;
  const [script, ...fixed] = BLOCKS[name];
  const [runner, file, ...rest] = words;
  if (
    runner !== 'node' ||
    !file ||
    !path.isAbsolute(file) ||
    !sameFile(file, path.join(PLUGIN_ROOT, script)) ||
    fixed.some((word, index) => rest[index] !== word)
  )
    return null;
  return slashToCli(name, rest.slice(fixed.length));
}

// Applies the typed command and returns { applied, message }, or null when
// the event is not one.
export function handleTypedCommand({ event, cwd, env, markSideEffect }) {
  const argv = typedManagementArgv(event, env);
  if (!argv) return null;
  return applyManagement({
    argv,
    sessionId: event.session_id,
    cwd,
    env,
    markSideEffect,
  });
}
