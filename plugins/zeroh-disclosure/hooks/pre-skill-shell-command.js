#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
// PreSkillShellCommand: applies a ZeroH management command the user typed and
// stops it there (lib/hook-steps/pre-skill-shell-command/typed-command.js).
// Every other command passes; its `!` block then runs, and the CLI refuses a
// change it holds no ticket for.
import {
  emit,
  markSideEffect,
  projectDir,
  readStdinJson,
} from '../lib/hook-io.js';
import { handleTypedCommand } from '../lib/hook-steps/pre-skill-shell-command/typed-command.js';

const event = await readStdinJson();
const result = handleTypedCommand({
  event,
  cwd: projectDir(event),
  env: process.env,
  markSideEffect,
});
if (result) emit({ continue: false, stopReason: result.message });
