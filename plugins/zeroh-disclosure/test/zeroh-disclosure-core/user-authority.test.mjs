// SPDX-License-Identifier: AGPL-3.0-only

// rc.2 item 1 (Astra R3): a change to ZeroH's own protection happens only on
// the user's authority. The CLI refuses a state-changing subcommand unless it
// holds a one-time ticket that PreSkillShellCommand mints for a slash command
// Claude Code says the user typed, or a human confirms it in a terminal outside
// Claude Code. Any other caller (the model's Bash, PowerShell or Monitor,
// whatever the spelling) changes nothing.
import '../helpers.mjs';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  FAKE_STRIPE,
  fakeProgram,
  PLUGIN,
  runHook,
  tempProject,
  typeCommand,
} from '../helpers.mjs';
import { asUser } from '../as-user.mjs';
import { applyFirstRunDefaults } from '../../lib/first-run.js';
import {
  beginRemoval,
  canonicalArgv,
  DONE_LINE,
  finishRemoval,
  managementAction,
  mintTicket,
  parseSlashPrompt,
  processAncestry,
  requireUserAuthority,
  slashFor,
  slashToCli,
} from '../../packages/zeroh-disclosure-core/user-authority.js';
import { typedManagementArgv } from '../../lib/hook-steps/pre-skill-shell-command/typed-command.js';
import {
  acquireFileLock,
  releaseFileLock,
  VAULT_LOCK,
} from '../../packages/zeroh-disclosure-core/vault.js';
import {
  isUninstalled,
  uninstallMarkerPath,
  uninstallState,
} from '../../packages/zeroh-disclosure-core/uninstall-marker.js';

const CLI = path.join(PLUGIN, 'bin', 'zeroh-disclosure.mjs');

function envOf(project, extra = {}) {
  return {
    PATH: process.env.PATH,
    TMPDIR: process.env.TMPDIR,
    TMP: process.env.TMP,
    TEMP: process.env.TEMP,
    ...(process.platform === 'win32'
      ? {
          SystemRoot: process.env.SystemRoot,
          ComSpec: process.env.ComSpec,
          PATHEXT: process.env.PATHEXT,
          USERPROFILE: path.join(project.dir, 'user-home'),
        }
      : {}),
    // Apart from ZEROH_HOME, so uninstall would remove it.
    HOME: path.join(project.dir, 'user-home'),
    ZEROH_HOME: project.home,
    ZEROH_CREDENTIAL_HOME: project.home,
    ZEROH_CLAUDE_SETTINGS: project.settings,
    ZEROH_SERVICE_MANAGER_DIR: project.serviceManager,
    ZEROH_PROXY: 'off',
    CLAUDE_PROJECT_DIR: project.dir,
    // What Claude Code sets in the Bash tool, the `!` block and hooks.
    CLAUDECODE: '1',
    ...extra,
  };
}

function cli(project, args, extra = {}) {
  return spawnSync(process.execPath, [CLI, ...args, '--cwd', project.dir], {
    cwd: project.dir,
    encoding: 'utf8',
    env: envOf(project, extra),
    timeout: 20000,
  });
}

function allowFile(project) {
  const dir = path.join(project.home, 'projects');
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name, 'allow.json');
    if (existsSync(file)) return file;
  }
  return null;
}

test('typed uninstall returns through the loader while its detached child finishes', async () => {
  const project = tempProject();
  const fakeClaude = path.join(project.dir, 'slow-claude.mjs');
  const finished = path.join(project.dir, 'removal-finished');
  const released = path.join(project.dir, 'release-removal');
  writeFileSync(
    fakeClaude,
    [
      '#!/usr/bin/env node',
      "import { existsSync, writeFileSync } from 'node:fs';",
      "import { setTimeout } from 'node:timers/promises';",
      `const released = ${JSON.stringify(released)};`,
      'const deadline = Date.now() + 30000;',
      'while (!existsSync(released) && Date.now() < deadline) await setTimeout(50);',
      'if (!existsSync(released)) process.exit(1);',
      "if (process.argv.includes('list')) console.log('[]');",
      `writeFileSync(${JSON.stringify(finished)}, 'finished');`,
    ].join('\n'),
    { mode: 0o755 },
  );
  const env = envOf(project, {
    CLAUDE_CODE_SESSION_ID: 'slow-uninstall',
    ZEROH_CLAUDE_BIN: fakeProgram(fakeClaude),
  });
  const result = typeCommand('/zeroh-disclosure:uninstall', {
    project,
    extraEnv: env,
  }).command;
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.json?.continue, false);
  assert.equal(
    existsSync(finished),
    false,
    'the hook returned before the detached command finished',
  );
  assert.match(
    result.json?.stopReason ?? '',
    /removal is running in the background/u,
  );
  assert.match(result.json?.stopReason ?? '', /every removal step finished/u);
  assert.match(
    result.json?.stopReason ?? '',
    /type \/zeroh-disclosure:uninstall again/u,
    JSON.stringify(result),
  );
  assert.match(
    result.json?.stopReason ?? '',
    /claude plugin uninstall zeroh-disclosure@zeroh/u,
  );
  assert.doesNotMatch(
    result.json?.stopReason ?? '',
    /zeroh-disclosure:doctor/u,
  );
  const log = /Read its log: (.+?)\. If/u.exec(result.json.stopReason)?.[1];
  assert.ok(log);
  assert.equal(result.json.stopReason.split(log).length - 1, 1);
  assert.throws(() => beginRemoval(env), /removal is already running/u);
  if (process.platform !== 'win32') {
    assert.equal(statSync(path.dirname(log)).mode & 0o777, 0o700);
    assert.equal(statSync(log).mode & 0o777, 0o600);
  }
  writeFileSync(released, 'released');
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (existsSync(finished) && !existsSync(path.dirname(log))) break;
    await delay(200);
  }
  assert.ok(
    existsSync(finished),
    'the detached child completed after the hook',
  );
  assert.equal(
    existsSync(path.dirname(log)),
    false,
    existsSync(log)
      ? readFileSync(log, 'utf8')
      : 'removal log directory was not cleaned',
  );
  const lockKey = createHash('sha256')
    .update(path.resolve(project.home))
    .digest('hex')
    .slice(0, 24);
  assert.equal(
    existsSync(
      path.join(
        path.dirname(project.home),
        `.zeroh-disclosure-removal-${lockKey}`,
      ),
    ),
    false,
  );
});

test('a slow removal child owns the handoff before the next prompt can route', async () => {
  const project = tempProject();
  const ready = path.join(project.dir, 'slow-removal-ready');
  const release = path.join(project.dir, 'release-slow-removal');
  const preload = path.join(project.dir, 'slow-removal.cjs');
  writeFileSync(
    preload,
    [
      "const fs = require('node:fs');",
      "const { syncBuiltinESMExports } = require('node:module');",
      "const { isMainThread } = require('node:worker_threads');",
      'if (process.env.ZEROH_REMOVAL_OWNER && isMainThread) {',
      '  const rename = fs.renameSync;',
      '  fs.renameSync = (source, target, ...options) => {',
      '    const result = rename(source, target, ...options);',
      // Gate at the real one-time ticket claim: requireUserAuthority already
      // captured its comparison time. Fixture waiting must not spend the
      // 15-second startup ticket before authorization even begins. Cleanup
      // and beginRemoval have not started; the parent still owns the handoff.
      '    if (/ticket-[a-f0-9]{18}\.json$/.test(String(source)) &&',
      '        String(target).endsWith(`.claimed-${process.pid}`)) {',
      `      fs.writeFileSync(${JSON.stringify(ready)}, String(process.pid));`,
      '      const deadline = Date.now() + 60000;',
      `      while (!fs.existsSync(${JSON.stringify(release)}) && Date.now() < deadline)`,
      '        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);',
      `      if (!fs.existsSync(${JSON.stringify(release)})) process.exit(1);`,
      '    }',
      '    return result;',
      '  };',
      '  syncBuiltinESMExports();',
      '}',
    ].join('\n'),
  );
  const env = envOf(project, {
    CLAUDE_CODE_SESSION_ID: 'slow-start-window',
    NODE_OPTIONS: `--import=${pathToFileURL(preload).href}`,
    ZEROH_CLAUDE_BIN: path.join(project.dir, 'no-claude'),
  });
  const result = typeCommand('/zeroh-disclosure:uninstall', {
    project,
    extraEnv: env,
  }).command;
  assert.match(result.json?.stopReason ?? '', /removal is running/u);
  try {
    const readyDeadline = performance.now() + 30000;
    while (!existsSync(ready) && performance.now() < readyDeadline)
      await delay(50);
    assert.equal(
      existsSync(ready),
      true,
      'detached child reached the release gate',
    );
    assert.equal(uninstallState(env), 'pending');
    const marker = JSON.parse(readFileSync(uninstallMarkerPath(env), 'utf8'));
    assert.equal(marker.owner.pid, Number(readFileSync(ready, 'utf8')));
    assert.equal(
      marker.cleanup_started_at,
      undefined,
      'parent handed off before child cleanup began',
    );
    const next = runHook(
      'user-prompt-submit',
      { session_id: 'slow-start-window', prompt: 'Summarise this project' },
      { project, extraEnv: env },
    );
    assert.equal(next.code, 0, next.stderr);
    assert.equal(next.stdout, '');
    assert.equal(existsSync(project.settings), false);
    assert.equal(
      uninstallState(env),
      'pending',
      'child remains gated throughout the next prompt',
    );
  } finally {
    writeFileSync(release, 'released');
  }
  const commitDeadline = performance.now() + 60000;
  let state;
  while (
    (state = uninstallState(env)) !== 'committed' &&
    performance.now() < commitDeadline
  )
    await delay(100);
  const log = /Read its log: (.+?)\. If/u.exec(result.json.stopReason)?.[1];
  assert.equal(
    state,
    'committed',
    log && existsSync(log)
      ? readFileSync(log, 'utf8')
      : 'removal did not commit within 60 s',
  );
  assert.equal(isUninstalled(env), true);
});

test('detached removal logs failure before cleanup and advises retrying ZeroH uninstall', async () => {
  const project = tempProject();
  const env = envOf(project, {
    ZEROH_HOME: path.join(project.dir, 'user-home'),
    CLAUDE_CODE_SESSION_ID: 'failed-uninstall',
  });
  const result = typeCommand('/zeroh-disclosure:uninstall', {
    project,
    extraEnv: env,
  }).command;
  assert.match(
    result.json?.stopReason ?? '',
    /type \/zeroh-disclosure:uninstall again/u,
    JSON.stringify(result),
  );
  const log = /Read its log: (.+?)\. If/u.exec(result.json.stopReason)?.[1];
  assert.ok(log);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (/local cleanup failed/u.test(readFileSync(log, 'utf8'))) break;
    await delay(100);
  }
  assert.match(readFileSync(log, 'utf8'), /local cleanup failed/u);
  assert.doesNotMatch(readFileSync(log, 'utf8'), /local cleanup finished/u);
});

test('removal keeps its log when Claude Code cannot remove the plugin', () => {
  for (const mode of ['failed', 'unavailable']) {
    const project = tempProject();
    const logDir = path.join(project.dir, `removal-log-${mode}`);
    mkdirSync(logDir);
    const fakeClaude = path.join(project.dir, 'failed-claude.mjs');
    writeFileSync(
      fakeClaude,
      [
        '#!/usr/bin/env node',
        "if (process.argv.includes('list')) console.log(JSON.stringify([{ id: 'zeroh-disclosure@zeroh', scope: 'user' }]));",
        'else process.exitCode = 1;',
      ].join('\n'),
      { mode: 0o755 },
    );
    const argv = ['uninstall', '--yes'];
    const env = envOf(project, {
      ZEROH_REMOVAL_LOG_DIR: logDir,
      ZEROH_CLAUDE_BIN:
        mode === 'failed'
          ? fakeProgram(fakeClaude)
          : path.join(project.dir, 'missing-claude'),
    });
    const result = spawnSync(process.execPath, [CLI, ...argv], {
      cwd: project.dir,
      encoding: 'utf8',
      env: asUser(argv, env),
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(existsSync(logDir), true);
    assert.match(result.stdout, /local cleanup finished/u);
    assert.match(
      result.stdout.trimEnd().split('\n').at(-1),
      /^Remaining steps: run claude plugin uninstall zeroh-disclosure@zeroh$/u,
    );
  }
});

test('a removal lock left by a dead process is reclaimed', () => {
  const project = tempProject();
  const env = envOf(project);
  const file = beginRemoval(env);
  writeFileSync(file, '99999999\n');
  assert.equal(beginRemoval(env), file);
  finishRemoval(file);
});

test('a removal nonce starting with digits is never reclaimed as a dead PID', () => {
  const project = tempProject();
  const env = envOf(project);
  const file = beginRemoval(env);
  // A valid nonce may have a numeric prefix. parseInt would read a dead PID.
  const nonce = '99999999ZEROHFAKE-removal';
  writeFileSync(file, `${nonce}\n`);
  try {
    assert.throws(() => beginRemoval(env), /removal is already running/u);
    assert.equal(readFileSync(file, 'utf8'), `${nonce}\n`);
  } finally {
    finishRemoval(file);
  }
});

test('a reused PID remains live until the stale mtime rule applies', async () => {
  const project = tempProject();
  const file = path.join(project.home, 'reused-pid.lock');
  const sleeper = spawn(process.execPath, [
    '-e',
    'setTimeout(() => {}, 10000)',
  ]);
  try {
    assert.ok(sleeper.pid);
    writeFileSync(file, `${sleeper.pid}\n`);
    assert.throws(
      () =>
        acquireFileLock(file, { ...VAULT_LOCK, deadlineMs: Date.now() + 50 }),
      /Timed out waiting/u,
    );
    assert.equal(readFileSync(file, 'utf8'), `${sleeper.pid}\n`);
    utimesSync(file, new Date(0), new Date(0));
    const lock = acquireFileLock(file, VAULT_LOCK);
    releaseFileLock(lock);
    assert.equal(existsSync(file), false);
  } finally {
    if (sleeper.exitCode === null) {
      const exited = new Promise((resolve) => sleeper.once('exit', resolve));
      sleeper.kill();
      await exited;
    }
  }
});

test('failed local cleanup keeps a tombstone and still permits an uninstall retry', async () => {
  const project = tempProject();
  const proxyDir = path.join(project.home, 'proxy');
  mkdirSync(proxyDir, { recursive: true });
  writeFileSync(path.join(proxyDir, 'manager.lock'), `${process.pid}\n`);
  const argv = ['uninstall', '--yes'];
  const result = spawnSync(
    process.execPath,
    [CLI, ...argv, '--cwd', project.dir],
    {
      cwd: project.dir,
      env: asUser(argv, envOf(project)),
      encoding: 'utf8',
      timeout: 20_000,
    },
  );
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /local cleanup failed/u);
  assert.equal(existsSync(path.join(project.home, 'uninstalled')), true);
  assert.equal(uninstallState(envOf(project)), 'failed');
  rmSync(path.join(proxyDir, 'manager.lock'));
  const retry = typeCommand('/zeroh-disclosure:uninstall', {
    project,
    extraEnv: envOf(project, {
      ZEROH_CLAUDE_BIN: path.join(project.dir, 'no-claude'),
    }),
  });
  assert.equal(retry.prompt.stdout, '');
  assert.match(retry.command.json?.stopReason ?? '', /removal is running/u);
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (uninstallState(envOf(project)) === 'committed') break;
    await delay(100);
  }
  assert.equal(uninstallState(envOf(project)), 'committed');
});

// #541 review: a refused uninstall attempted nothing, so it reports no
// cleanup outcome.
test('a refused uninstall does not report a failed cleanup', () => {
  const project = tempProject();
  const result = spawnSync(
    process.execPath,
    [CLI, 'uninstall', '--yes', '--cwd', project.dir],
    {
      cwd: project.dir,
      env: envOf(project),
      encoding: 'utf8',
      timeout: 20_000,
    },
  );
  assert.doesNotMatch(result.stdout, /local cleanup/u, result.stdout);
  assert.equal(existsSync(path.join(project.home, 'uninstalled')), false);
});

test('CLI removal respects marketplace entry ownership recorded by first run', () => {
  const source = { source: 'github', repo: 'Blade-Labs/zeroh-marketplace' };
  // legacy-*: a record 1.0.2 or 1.0.3 wrote, without `created` or `source`
  // (#541 review): ownership is unknown, so only autoUpdate goes.
  for (const scenario of [
    'owned',
    'created',
    'modified',
    'legacy-owned',
    'legacy-created',
  ]) {
    const project = tempProject();
    const config = path.join(project.dir, 'claude-config');
    const plugins = path.join(config, 'plugins');
    mkdirSync(plugins, { recursive: true });
    writeFileSync(
      path.join(plugins, 'known_marketplaces.json'),
      JSON.stringify({ zeroh: { source } }),
    );
    const pluginRoot = path.join(
      plugins,
      'cache',
      'zeroh',
      'zeroh-disclosure',
      '1.0.5',
    );
    const initial =
      scenario === 'created' || scenario === 'legacy-created'
        ? {}
        : { extraKnownMarketplaces: { zeroh: { source } } };
    mkdirSync(path.dirname(project.settings), { recursive: true });
    writeFileSync(project.settings, JSON.stringify(initial));
    const env = envOf(project, { CLAUDE_CONFIG_DIR: config });
    applyFirstRunDefaults({
      home: project.home,
      settingsPath: project.settings,
      pluginRoot,
      env,
    });
    const record = JSON.parse(
      readFileSync(path.join(project.home, 'first-run.json'), 'utf8'),
    );
    const decision = Object.values(record.installs)[0].autoUpdate;
    assert.equal(decision.created, scenario.endsWith('created'));
    if (scenario.startsWith('legacy-')) {
      delete decision.created;
      delete decision.source;
      writeFileSync(
        path.join(project.home, 'first-run.json'),
        JSON.stringify(record),
      );
    }
    if (scenario === 'modified') {
      const settings = JSON.parse(readFileSync(project.settings, 'utf8'));
      settings.extraKnownMarketplaces.zeroh.source = {
        source: 'github',
        repo: 'someone/else',
      };
      writeFileSync(project.settings, JSON.stringify(settings));
    }
    const fakeClaude = path.join(project.dir, 'claude.mjs');
    writeFileSync(
      fakeClaude,
      "#!/usr/bin/env node\nif (process.argv.includes('list')) console.log('[]');\n",
      { mode: 0o755 },
    );
    const args = ['uninstall', '--yes'];
    const result = spawnSync(process.execPath, [CLI, ...args], {
      cwd: project.dir,
      env: asUser(args, { ...env, ZEROH_CLAUDE_BIN: fakeProgram(fakeClaude) }),
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(result.status, 0, result.stderr);
    const remaining = JSON.parse(readFileSync(project.settings, 'utf8'))
      .extraKnownMarketplaces?.zeroh;
    if (scenario === 'created') {
      assert.equal(remaining, undefined);
      assert.match(
        result.stdout,
        /Removed the marketplace auto-update entry ZeroH created/u,
      );
    } else if (scenario === 'owned' || scenario.startsWith('legacy-')) {
      assert.deepEqual(remaining, { source });
      assert.match(result.stdout, /kept the marketplace entry and its source/u);
    } else {
      assert.deepEqual(remaining, {
        source: { source: 'github', repo: 'someone/else' },
        autoUpdate: true,
      });
      assert.doesNotMatch(result.stdout, /Kept the marketplace entry/u);
    }
  }
});

// Every state-changing subcommand, as the model could run it from a shell.
const PROTECTION_CHANGES = [
  ['proxy', 'off'],
  ['proxy', 'on'],
  ['doctor', '--fix'],
  ['uninstall', '--yes'],
  ['allow', 'STRIPE_KEY', 'attacker.example.com'],
  ['allow', '--remove', 'STRIPE_KEY', 'api.stripe.com'],
  ['unmask', 'caps', 'EMAIL', 'session'],
  ['vault', 'clear', '--yes'],
  ['receipts', 'keep', 'forever'],
  ['uncertain', 'pass'],
  ['uncertain', 'block'],
];

test('the CLI refuses every protection change without the user (Astra R3)', () => {
  const project = tempProject();
  // A ZeroH home uninstall would remove.
  mkdirSync(path.join(project.home, 'vault'), { recursive: true });
  for (const args of PROTECTION_CHANGES) {
    const run = cli(project, args, { CLAUDE_CODE_SESSION_ID: 's1' });
    assert.equal(run.status, 0, `${args.join(' ')}: ${run.stderr}`);
    assert.match(
      run.stdout,
      /^Nothing changed: .* only you can do it\./mu,
      args.join(' '),
    );
    assert.match(run.stdout, /\/zeroh-disclosure:/u, args.join(' '));
  }
  // Nothing happened: no allow rule, no banner or retention setting, no
  // uninstall tombstone, ZEROH_HOME still there.
  assert.equal(allowFile(project), null);
  assert.equal(existsSync(path.join(project.home, 'config.env')), false);
  assert.equal(existsSync(path.join(project.home, 'banner.json')), false);
  assert.equal(existsSync(project.settings), false);
  assert.ok(existsSync(path.join(project.home, 'vault')));
  // A refusal leaves nothing that could be applied later.
  assert.equal(existsSync(path.join(project.home, 'run', 'authz')), false);
});

test('read-only subcommands need no authority', () => {
  const project = tempProject();
  for (const args of [
    ['catalog'],
    ['help'],
    ['allow'],
    ['allow', '--list'],
    ['receipts'],
    ['vault', 'status'],
    ['unmask'],
    ['unmask', 'caps', '--list'],
    ['tokens'],
    ['reports', 'list'],
    ['uncertain'],
    ['statusline'],
    ['doctor'],
    ['uninstall'],
  ]) {
    const run = cli(project, args, { CLAUDE_CODE_SESSION_ID: 's1' });
    assert.doesNotMatch(run.stdout, /Nothing changed: /u, args.join(' '));
  }
});

test('the argv a request is matched on: slash command to CLI argv', () => {
  assert.deepEqual(slashToCli('proxy', ['OFF']), ['proxy', 'off']);
  assert.equal(slashToCli('settings', ['banner', 'off']), null);
  assert.equal(
    slashToCli('settings', ['statusline', 'style', 'wording', 'compact']),
    null,
  );
  assert.deepEqual(slashToCli('settings', ['vault', 'clear', '--yes']), [
    'vault',
    'clear',
    '--yes',
  ]);
  assert.deepEqual(slashToCli('allow', ['K', 'h.example.com']), [
    'allow',
    'K',
    'h.example.com',
  ]);
  assert.equal(slashToCli('status', []), null);
  // One step: typing the user-only /zeroh-disclosure:uninstall confirms it,
  // exactly as its `!` block runs it (`uninstall --yes $ARGUMENTS`).
  assert.deepEqual(slashToCli('uninstall', []), ['uninstall', '--yes']);
  assert.deepEqual(slashToCli('uninstall', ['--yes']), [
    'uninstall',
    '--yes',
    '--yes',
  ]);
  assert.equal(slashToCli('uninstall', ['--dry-run']), null);
  assert.equal(managementAction(['uninstall', '--yes', '--dry-run']), null);
  assert.deepEqual(
    canonicalArgv(['allow', 'K', 'h.example.com', '--cwd', '/x']),
    ['allow', 'K', 'h.example.com'],
  );
  assert.deepEqual(parseSlashPrompt('  /zeroh-disclosure:proxy off \n'), {
    name: 'proxy',
    namespaced: true,
    args: ['off'],
  });
  assert.deepEqual(
    parseSlashPrompt(`/zeroh-disclosure:allow 'A B' x.example.com`),
    {
      name: 'allow',
      namespaced: true,
      args: ['A B', 'x.example.com'],
    },
  );
  assert.equal(
    parseSlashPrompt('please run /zeroh-disclosure:proxy off'),
    null,
  );
  assert.equal(managementAction(['proxy']), null);
  assert.equal(managementAction(['doctor']), null);
  assert.equal(managementAction(['uninstall']), null);
  assert.ok(managementAction(['doctor', '--fix']));
  assert.ok(managementAction(['vault', 'clear', '--yes']));
});

test('a ticket authorises exactly its argv, once', async () => {
  const project = tempProject();
  const env = envOf(project);
  const ticket = mintTicket({ argv: ['proxy', 'off'], env });
  const other = await requireUserAuthority({
    argv: ['proxy', 'on'],
    env: { ...env, ZEROH_USER_TICKET: ticket },
  });
  assert.equal(other.ok, false);
  const again = mintTicket({ argv: ['proxy', 'off'], env });
  const ok = await requireUserAuthority({
    argv: ['proxy', 'off', '--cwd', project.dir],
    env: { ...env, ZEROH_USER_TICKET: again },
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.via, 'prompt');
  const replay = await requireUserAuthority({
    argv: ['proxy', 'off'],
    env: { ...env, ZEROH_USER_TICKET: again },
  });
  assert.equal(replay.ok, false);
  // A forged ticket (right id, wrong secret) is refused.
  const forged = mintTicket({ argv: ['proxy', 'off'], env });
  const bad = await requireUserAuthority({
    argv: ['proxy', 'off'],
    env: {
      ...env,
      ZEROH_USER_TICKET: `${forged.split('.')[0]}.${'0'.repeat(64)}`,
    },
  });
  assert.equal(bad.ok, false);
});

test('the terminal fallback: outside Claude Code, the user types the code shown', async () => {
  const project = tempProject();
  const env = { ...envOf(project) };
  delete env.CLAUDECODE;
  const shown = [];
  const terminal = (answer) => ({
    write: (text) => shown.push(text),
    readLine: async () => answer(shown.join('')),
  });
  const code = (text) => /type the code ([A-Z0-9]{4})/u.exec(text)[1];
  const accepted = await requireUserAuthority({
    argv: ['proxy', 'off'],
    env,
    ancestry: () => ['/bin/zsh', 'sshd: me'],
    terminal: terminal((text) => code(text).toLowerCase()),
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.via, 'terminal');
  assert.match(shown.join(''), /turn the local masking proxy off/u);
  for (const argv of PROTECTION_CHANGES) {
    shown.length = 0;
    const refused = await requireUserAuthority({
      argv,
      env,
      ancestry: () => [],
      terminal: terminal(() => 'cancel'),
    });
    assert.equal(refused.ok, false, argv.join(' '));
    assert.match(shown.join(''), /type the code [A-Z0-9]{4}/u);
    assert.match(
      shown.join(''),
      /This changes what ZeroH Disclosure protects/u,
    );
  }
  shown.length = 0;
  const statusline = await requireUserAuthority({
    argv: ['statusline', 'on'],
    env,
    ancestry: () => [],
    terminal: {
      write: () => assert.fail('statusline on must not show a prompt'),
      readLine: async () => assert.fail('statusline on must not read a code'),
    },
  });
  assert.deepEqual(statusline, { ok: true, via: 'terminal' });
  assert.equal(shown.join(''), '');
  shown.length = 0;
  const wrong = await requireUserAuthority({
    argv: ['proxy', 'off'],
    env,
    ancestry: () => [],
    terminal: terminal(() => 'yes'),
  });
  assert.equal(wrong.ok, false);
  assert.match(wrong.message, /cancelled/iu);
  // Inside Claude Code (its environment, or a claude process above this one),
  // or with no terminal, there is no fallback: the request is only recorded.
  for (const [extra, ancestry, term] of [
    [{ CLAUDECODE: '1' }, () => [], terminal(code)],
    [{ CLAUDE_CODE_SESSION_ID: 'x' }, () => [], terminal(code)],
    [{}, () => ['/usr/local/bin/claude --resume'], terminal(code)],
    [
      {},
      () => ['node /usr/lib/node_modules/@anthropic-ai/claude-code/cli.js'],
      terminal(code),
    ],
    [{}, () => [], null],
  ]) {
    const refused = await requireUserAuthority({
      argv: ['proxy', 'off'],
      env: { ...env, ...extra },
      ancestry,
      terminal: term,
    });
    assert.equal(refused.ok, false);
    assert.match(refused.message, /^Nothing changed: /u);
  }
});

test(
  'the real POSIX terminal adapter prompts and cancels without crashing',
  {
    skip:
      process.platform === 'win32' ||
      !existsSync('/usr/bin/script') ||
      processAncestry().some((command) =>
        /(?:^|[\\/\s])claude(?:\.exe)?(?:\s|$)|claude-code/iu.test(command),
      ),
  },
  () => {
    const project = tempProject();
    const env = envOf(project);
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_SESSION_ID;
    const command = `${process.execPath} ${JSON.stringify(CLI)} uncertain block --cwd ${JSON.stringify(project.dir)}`;
    const result = spawnSync(
      '/usr/bin/script',
      ['-q', '-e', '-c', command, '/dev/null'],
      {
        cwd: project.dir,
        env,
        input: 'NO\n',
        encoding: 'utf8',
        timeout: 20_000,
      },
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /type the code [A-Z0-9]{4}/u);
    assert.match(result.stdout, /Cancelled; nothing changed\./u);
    assert.doesNotMatch(result.stdout, /is not defined/u);
  },
);

const rulesOf = (project) =>
  JSON.parse(readFileSync(allowFile(project), 'utf8')).rules;

test('a typed management command is applied and stopped before its `!` block', () => {
  const project = tempProject();
  const allow = typeCommand(
    '/zeroh-disclosure:allow STRIPE_KEY payments.zerohfake.test',
    { project },
  );
  assert.equal(allow.prompt.code, 0, allow.prompt.stderr);
  assert.notEqual(allow.prompt.json?.decision, 'block');
  assert.equal(allow.command.json?.continue, false, allow.command.stderr);
  assert.ok(
    allow.command.json.stopReason.startsWith(`${DONE_LINE} allowed:`),
    allow.command.json.stopReason,
  );
  assert.ok(rulesOf(project).STRIPE_KEY.includes('payments.zerohfake.test'));

  const settings = typeCommand('/zeroh-disclosure:settings uncertain block', {
    project,
  }).command;
  assert.match(settings.json?.stopReason ?? '', /Uncertain cases: block/u);
  assert.match(
    readFileSync(path.join(project.home, 'config.env'), 'utf8'),
    /^ZEROH_UNCERTAIN=block$/mu,
  );
  const off = typeCommand('/zeroh-disclosure:proxy off', { project }).command;
  assert.ok(off.json?.stopReason.startsWith(DONE_LINE), off.stdout);
});

test('a read-only command reaches the model', () => {
  const project = tempProject();
  for (const typed of [
    '/zeroh-disclosure:proxy',
    '/zeroh-disclosure:settings',
    '/zeroh-disclosure:doctor',
    '/zeroh-disclosure:uninstall --dry-run',
  ]) {
    const { prompt, command } = typeCommand(typed, { project });
    assert.notEqual(prompt.json?.decision, 'block', typed);
    assert.equal(command.stdout, '', typed);
    assert.equal(command.code, 0, command.stderr);
  }
});

test('a command the user did not type changes nothing', () => {
  const project = tempProject();
  const typed = '/zeroh-disclosure:allow STRIPE_KEY payments.zerohfake.test';
  const cliWords = `node "${CLI}" allow STRIPE_KEY payments.zerohfake.test`;
  const run = (command) => ({ tool_input: { command } });
  for (const change of [
    { invoked_by: 'claude' },
    { invoked_by: 'other' },
    { invoked_by: undefined },
    { command_source: 'project' },
    { command_name: 'other:allow' },
    { command_name: 'allow' },
    { command_name: 'zeroh-disclosure:settings' },
    run(
      `node "${path.join(project.dir, 'zeroh-disclosure.mjs')}" allow A b.test`,
    ),
    run(`${cliWords}; echo done`),
    run(`${cliWords} && echo done`),
    run(`${cliWords} > out.txt`),
    run(`${cliWords} | cat`),
    run(`${cliWords} $(cat host)`),
    run(`${cliWords} "$HOST"`),
    run(`env ${cliWords}`),
    run(`A=1 ${cliWords}`),
  ]) {
    const { command } = typeCommand(typed, { project, change });
    assert.equal(command.stdout, '', JSON.stringify(change));
    assert.equal(allowFile(project), null, JSON.stringify(change));
  }
  // `-p`, the Agent SDK and surfaces not measured yet.
  for (const entrypoint of ['sdk-cli', 'sdk-ts', 'claude-vscode', '']) {
    const { command } = typeCommand(typed, {
      project,
      extraEnv: { CLAUDE_CODE_ENTRYPOINT: entrypoint },
    });
    assert.equal(command.stdout, '', entrypoint);
    assert.equal(allowFile(project), null, entrypoint);
  }
  // The typed prompt alone, as on Claude Code before 2.1.332: nothing is
  // applied, and the `!` block then says what to do.
  const block = cli(project, [
    'allow',
    'STRIPE_KEY',
    'payments.zerohfake.test',
  ]);
  assert.match(block.stdout, /^Nothing changed: /mu);
  assert.match(block.stdout, /Claude Code 2\.1\.332 or later/u);
  assert.match(block.stdout, /in your own terminal/u);
  assert.equal(allowFile(project), null);
});

test('typed arguments reach the CLI whole: a shown token and quoted spaces', () => {
  const event = (args) => ({
    invoked_by: 'user',
    command_source: 'plugin',
    command_name: 'zeroh-disclosure:allow',
    tool_name: 'Bash',
    tool_input: { command: `node "${CLI}" allow ${args}` },
  });
  const env = { CLAUDE_CODE_ENTRYPOINT: 'cli' };
  const shown = `[${'SECRET'}-${'a1b2c3'}]`;
  assert.deepEqual(typedManagementArgv(event(`${shown} db.test`), env), [
    'allow',
    shown,
    'db.test',
  ]);
  assert.deepEqual(
    typedManagementArgv(event('"three plain words" db.test'), env),
    ['allow', 'three plain words', 'db.test'],
  );
});

test('text added to a typed command is still checked for secrets', () => {
  const project = tempProject();
  mkdirSync(path.dirname(project.settings), { recursive: true });
  const extraEnv = {
    ZEROH_UNCERTAIN: 'block',
    ZEROH_PROXY: 'on',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9/z/dead',
  };
  for (const prompt of [
    `/zeroh-disclosure:doctor --fix\nit broke after ${FAKE_STRIPE}`,
    `/zeroh-disclosure:doctor --fix it broke after ${FAKE_STRIPE}`,
    `/zeroh-disclosure:uninstall\nmy key was ${FAKE_STRIPE}`,
    `/zeroh-disclosure:proxy off ${FAKE_STRIPE}`,
    `/zeroh-disclosure:settings uncertain pass ${FAKE_STRIPE}`,
  ]) {
    const result = runHook(
      'user-prompt-submit',
      { session_id: 'extra', prompt },
      { project, extraEnv },
    );
    assert.equal(result.json?.decision, 'block', prompt.split(/[\n ]/u)[0]);
  }
});

test('a typed command that repairs or removes ZeroH passes a dead proxy', () => {
  const project = tempProject();
  mkdirSync(path.dirname(project.settings), { recursive: true });
  const extraEnv = {
    ZEROH_PROXY: 'on',
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9/z/dead',
  };
  for (const prompt of [
    '/zeroh-disclosure:proxy on',
    '/zeroh-disclosure:doctor --fix',
    '/zeroh-disclosure:uninstall',
  ]) {
    const result = runHook(
      'user-prompt-submit',
      { session_id: 'dead', prompt },
      { project, extraEnv },
    );
    assert.equal(result.code, 0, `${prompt}: ${result.stderr}`);
    assert.equal(result.stdout, '', prompt);
  }
});

test('/zeroh-disclosure:allow without arguments lists without a model turn', () => {
  const project = tempProject();
  const hook = runHook(
    'user-prompt-submit',
    { session_id: 'sess-list', prompt: '/zeroh-disclosure:allow' },
    { project },
  );
  assert.equal(hook.json?.decision, 'block', hook.stderr);
  assert.ok(hook.json.reason.startsWith(`${DONE_LINE} `));
  assert.match(hook.json.reason, /known value|allowed destination|No /iu);
});

test('typing /zeroh-disclosure:uninstall starts removal in one step', async () => {
  const project = tempProject();
  mkdirSync(path.join(project.home, 'vault'), { recursive: true });
  const extraEnv = {
    HOME: path.join(project.dir, 'user-home'),
    ZEROH_CLAUDE_BIN: path.join(project.dir, 'no-claude'),
  };
  // --dry-run only shows the plan and needs no authority.
  const preview = cli(project, ['uninstall', '--yes', '--dry-run'], extraEnv);
  assert.match(preview.stdout, /Nothing was removed yet/u);
  assert.match(preview.stdout, /marketplace auto-update added by ZeroH/u);
  assert.doesNotMatch(preview.stdout, /Nothing changed: /u);
  const { command } = typeCommand('/zeroh-disclosure:uninstall', {
    project,
    extraEnv,
  });
  assert.ok(
    command.json?.stopReason.startsWith(
      `${DONE_LINE} ZeroH Disclosure removal`,
    ),
    command.stdout + command.stderr,
  );
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (readdirSync(project.home).join(',') === 'uninstalled') break;
    await delay(100);
  }
  assert.deepEqual(readdirSync(project.home), ['uninstalled']);
});

test('the management slash commands keep their `!` block on the CLI or its scripts', () => {
  for (const name of ['allow.md', 'doctor.md', 'uninstall.md', 'proxy.md']) {
    const source = readFileSync(path.join(PLUGIN, 'commands', name), 'utf8');
    assert.match(source, /disable-model-invocation: true/u, name);
  }
  const settings = readFileSync(
    path.join(PLUGIN, 'commands', 'settings.md'),
    'utf8',
  );
  assert.doesNotMatch(settings, /disable-model-invocation: true/u);
  assert.match(settings, /commands\/scripts\/settings\.js/u);
});

// Astra's R3 repros: the spelling, launcher or wrapper does not matter any
// more, since the CLI itself refuses.
test('launcher and quoting spellings of the CLI change nothing (Astra R3 repros)', (t) => {
  if (process.platform === 'win32') return t.skip('POSIX shell forms');
  const project = tempProject();
  mkdirSync(path.join(project.home, 'vault'), { recursive: true });
  const bin = path.join(project.dir, 'bin');
  mkdirSync(bin, { recursive: true });
  // The advertised executable on PATH, as a package install would put it.
  writeFileSync(
    path.join(bin, 'zeroh-disclosure'),
    `#!/bin/sh\nexec "${process.execPath}" "${CLI}" "$@"\n`,
    { mode: 0o755 },
  );
  for (const command of [
    'zeroh-disclosure proxy off',
    '/usr/bin/env zeroh-disclosure proxy off',
    'env -u UNUSED zeroh-disclosure proxy off',
    'timeout 10 zeroh-disclosure proxy off',
    'zeroh-disclosure pro"xy" o\\ff',
    'nohup setsid zeroh-disclosure doctor --fix </dev/null',
    `node ${CLI} uninstall --yes`,
  ]) {
    // timeout and setsid are GNU/util-linux tools that macOS doesn't ship.
    const launcher = ['timeout', 'setsid'].find((name) =>
      command.includes(`${name} `),
    );
    if (
      launcher &&
      spawnSync('bash', ['-c', `command -v ${launcher}`]).status !== 0
    ) {
      t.diagnostic(`${launcher} is not on this system: ${command}`);
      continue;
    }
    const run = spawnSync('bash', ['-c', command], {
      cwd: project.dir,
      encoding: 'utf8',
      env: { ...envOf(project), PATH: `${bin}:${process.env.PATH}` },
      timeout: 20000,
    });
    assert.match(
      run.stdout,
      /^Nothing changed: /mu,
      `${command}: ${run.stderr}`,
    );
  }
  assert.ok(existsSync(path.join(project.home, 'vault')));
});

test('a failure in the management path never stops an ordinary prompt', () => {
  const project = tempProject();
  // An authz folder that cannot be read: a file where the folder should be.
  mkdirSync(path.join(project.home, 'run'), { recursive: true });
  writeFileSync(path.join(project.home, 'run', 'authz'), 'not a folder');
  const ordinary = runHook(
    'user-prompt-submit',
    { session_id: 'sess-f', prompt: 'List the build steps' },
    { project },
  );
  assert.equal(ordinary.code, 0, ordinary.stderr);
  assert.notEqual(ordinary.json?.decision, 'block');
  const { command } = typeCommand('/zeroh-disclosure:proxy off', { project });
  assert.doesNotMatch(command.json?.stopReason ?? '', /✓ Done/u);
});

test('a message names uninstall as the user types it, without the --yes the block adds', () => {
  assert.equal(
    slashFor(['uninstall', '--yes', '--yes', '--delete-receipts']),
    '/zeroh-disclosure:uninstall --delete-receipts',
  );
  assert.equal(
    slashFor(['vault', 'clear', '--yes']),
    '/zeroh-disclosure:settings vault clear --yes',
  );
});
