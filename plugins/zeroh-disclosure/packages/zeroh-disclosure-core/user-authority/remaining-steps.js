// SPDX-License-Identifier: AGPL-3.0-only

import { isUninstalled } from '../uninstall-marker.js';
import { PUBLIC_PLUGIN_ID } from '../product.js';
import {
  DONE_LINE,
  parseSlashPrompt,
  runAsUser,
  slashFor,
} from './authority.js';
import { startDetachedRemoval } from './removal.js';

// The commands that are the way out when the proxy is dead, so
// UserPromptSubmit lets them through before it checks the proxy. The whole
// prompt must be one of these: any other text in it could hold a secret, and
// goes through the normal check.
const WAY_OUT_RE =
  /^\/zeroh-disclosure:(?:proxy (?:on|off)|doctor --fix|uninstall(?: --delete-receipts)?|settings uncertain (?:pass|block)|settings statusline (?:on|off))$/u;

export function isManagementPrompt(prompt) {
  return WAY_OUT_RE.test(String(prompt).trim());
}

// The typed prompts UserPromptSubmit answers itself, since they change
// nothing: the allow list, and a dry run after a finished uninstall. Null for
// any other prompt.
export function handleManagementPrompt({
  prompt,
  sessionId,
  cwd,
  env = process.env,
}) {
  const slash = parseSlashPrompt(prompt);
  if (!slash) return null;
  if (slash.namespaced && slash.name === 'allow' && slash.args.length === 0) {
    const listed = runAsUser({
      argv: ['allow'],
      cwd,
      timeoutMs: 6_000,
      env: {
        ...env,
        CLAUDE_CODE_SESSION_ID: sessionId || '',
        CLAUDE_PROJECT_DIR: cwd,
      },
    });
    if (listed.timedOut || listed.status !== 0) {
      return {
        applied: false,
        message:
          'Nothing changed: ZeroH could not list allowed destinations. Run /zeroh-disclosure:doctor if it keeps happening.',
      };
    }
    return {
      applied: true,
      message: `${DONE_LINE} ${listed.output || 'Allowed destinations listed.'}`,
    };
  }
  if (
    slash.namespaced &&
    slash.name === 'uninstall' &&
    slash.args.includes('--dry-run') &&
    isUninstalled(env)
  ) {
    return {
      applied: false,
      message:
        'Nothing changed: ZeroH is already removed. The dry run has no remaining local cleanup to show.',
    };
  }
  return null;
}

// Makes the change `argv` names on the authority of the user who typed it
// (typed-command.js is the only caller), and returns what to show.
export function applyManagement({
  argv,
  sessionId,
  cwd,
  env = process.env,
  // lib/hook-io.js markSideEffect: a timeout mid-change then says so.
  markSideEffect = () => {},
}) {
  markSideEffect(`running ${slashFor(argv)}`);
  if (argv[0] === 'uninstall') {
    let log;
    try {
      log = startDetachedRemoval({
        argv,
        cwd,
        onLog: (file) =>
          markSideEffect(`running ${slashFor(argv)}; log: ${file}`),
        env: {
          ...env,
          CLAUDE_CODE_SESSION_ID: sessionId || '',
          CLAUDE_PROJECT_DIR: cwd,
        },
      });
    } catch (error) {
      markSideEffect(null);
      return { applied: false, message: `Nothing changed: ${error.message}` };
    }
    markSideEffect(null);
    return {
      applied: true,
      message: `${DONE_LINE} ZeroH Disclosure removal is running in the background. Read its log: ${log}. If the log is gone, every removal step finished. If it remains, follow the Remaining steps at its end; if it says "local cleanup failed", type /zeroh-disclosure:uninstall again. Check \`claude plugin list\`; if the plugin remains after local cleanup, run \`claude plugin uninstall ${PUBLIC_PLUGIN_ID}\`.`,
    };
  }
  const run = runAsUser({
    argv,
    cwd,
    timeoutMs: 6_000,
    env: {
      ...env,
      CLAUDE_CODE_SESSION_ID: sessionId || '',
      CLAUDE_PROJECT_DIR: cwd,
    },
  });
  markSideEffect(null);
  if (run.timedOut) {
    return {
      applied: false,
      message: `ZeroH started ${slashFor(argv)} and it was still finishing when the wait ended. Run /zeroh-disclosure:doctor to check the current state.`,
    };
  }
  const applied =
    run.status === 0 && !/^(?:Nothing changed|Cancelled)/u.test(run.output);
  // Claude Code shows this after "Operation stopped by hook:", so the first
  // line says it is done.
  return {
    applied,
    message: applied
      ? `${DONE_LINE} ${run.output || slashFor(argv)}`
      : run.output || `Nothing changed: ${slashFor(argv)} failed.`,
  };
}
