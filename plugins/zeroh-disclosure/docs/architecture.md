# ZeroH Disclosure architecture

The plugin is a local pipeline of Claude Code hooks and a local proxy. It replaces sensitive values
with tokens, restores them only for local tools, and writes signed evidence per turn. For a map of
the source files, see [Where things live](development.md#where-things-live).

## Contents

- [Threat model](#threat-model)
- [Components](#components)
- [Hook lifecycle](#hook-lifecycle)
- [Local proxy](#local-proxy)
- [Local unmask grants](#local-unmask-grants)
- [Vault and tokens](#vault-and-tokens)
- [Destination enforcement](#destination-enforcement)
- [PostToolUse format decisions](#posttooluse-format-decisions)
- [Bash late binding](#bash-late-binding)
- [PowerShell late binding](#powershell-late-binding)
- [Literal restore](#literal-restore)
- [Exit-status wrapper](#exit-status-wrapper)
- [What the Stop line may show](#what-the-stop-line-may-show)
- [Settings guard](#settings-guard)
- [Status line](#status-line)
- [Evidence contracts](#evidence-contracts)
- [Project root](#project-root)

## Threat model

ZeroH runs inside Claude Code as the same operating-system user as the model's shell. Anything
that user can do, a command the model writes can also do, so most of ZeroH's checks read text and
are best effort. This section says which parts are a boundary and which are not.
[Product principles](product-principles.md) set the defaults.

```mermaid
flowchart TB
    User([You, typing in Claude Code])
    Model([The model])

    subgraph Boundary["Boundaries"]
        UPS["PreSkillShellCommand<br/>Claude Code says who started the command"]
        Auth["User authority<br/>one-time ticket"]
        CLI["zeroh-disclosure CLI<br/>requireUserAuthority()"]
        Proxy["Local proxy<br/>masks every request to the API"]
    end

    subgraph BestEffort["Best effort (text checks)"]
        Guard["Settings guard<br/>shared tokenizer"]
        Dest["Destination check<br/>shared tokenizer"]
        Scan["Detectors<br/>prompt and tool output"]
        Watchdog["Hook watchdog<br/>deadline = timeout - 2 s"]
    end

    User -->|/zeroh-disclosure:proxy off| UPS --> Auth --> CLI
    Model -->|tool call| Guard
    Model -->|tool call with a token| Dest
    Guard -.->|write / delete / execute on protected paths: stop| Model
    Dest -.->|host known not allowed: stop| Model
    Dest -->|allowed, or uncertain in pass mode| Shell[Command runs with the real value]
    Scan --> Proxy
    Watchdog -.->|timeout: pass with a notice, or block| Model
```

**Boundaries:**

- **User authority for management actions.** Turning the proxy off or on, `doctor --fix`,
  uninstall, allow rules, unmask caps, clearing the vault, keeping receipts, the banner and the
  `uncertain` setting all change what ZeroH protects. PreSkillShellCommand performs the action
  just before the slash command's `!` block runs, and only when Claude Code (2.1.332 or later) says
  the user started the command, it is this plugin's own, the session is Claude Code's interactive
  terminal, and the block is one plain call of that command's script
  (`lib/hook-steps/pre-skill-shell-command/typed-command.js`). A prompt Claude scheduled is
  not the user's. The hook then stops the command, so its `!` block never runs. UserPromptSubmit
  cannot tell the two apart and decides nothing. The CLI refuses these subcommands without a
  one-time ticket minted on that path, or a human confirmation in a terminal outside Claude Code:
  no Claude Code environment or ancestor process, plus a one-time code shown and typed back on the
  controlling terminal.
- **The local proxy.** Every request to the API passes through it, so what it masks never
  reaches the model, whatever a hook missed.
- **Planned opt-in strict mode** (1.1.4; absent from 1.1.0 to 1.1.3) adds Claude Code's own sandbox as an
  operating-system boundary: its network allowlist generated from ZeroH's allow list and its
  filesystem rules around ZeroH's state. See [Destination policy (planned for 1.1.4)](#destination-policy-planned-for-114).

**Best effort:**

- **The settings guard and the destination check** read the model's commands with one shared Bash
  tokenizer (checked against real bash) and a conservative PowerShell parser. A command can still
  build a path or a host at run time.
- **Unknown scripts and interpreters** that receive a secret (`node x.js`, `python -c`, a pipe
  into a shell, `source x.sh`, sed's `e`, awk's `system()`) cannot be followed; their destination
  is unknown. Neither can a Git command that talks to a remote without naming it (the remote and
  its URL come from the repository's configuration), nor a `gh` command that names no host (gh's
  configuration picks it).
- **Code running as the same user** can forge the hook input, or read a ticket from a process
  environment for the milliseconds it exists. It can also type into the user's own terminal: ZeroH
  refuses a shell command that hands one of its slash commands to a program such as
  `tmux send-keys`, but a script can hide it. A nested headless session is not the interactive
  terminal, so a command given to it changes nothing. Per-turn tamper checks are planned for 1.1.x
  (phase 51); they are absent from 1.1.0. Stop verifies signed receipts, which does not check forged
  hook input.
- **Hook time limits.** The watchdog answers 2 s before Claude Code's timeout, so a slow scan
  can return the configured pass notice or block answer. A separate hard exit one second after ZeroH's deadline terminates a stuck loader and emits its prepared answer if none was delivered. If the mode cannot be read, it uses pass. A native Node/V8 crash can bypass both timers; see the Windows known limitation.

**Outside ZeroH: Claude Code's session files.** Claude Code saves each session to
`<CLAUDE_CONFIG_DIR or ~/.claude>/projects/<project>/<session>.jsonl`. It saves the prompt as the
user typed it, before the proxy masks the request, so a secret typed into a prompt is in that
file as it is (1.0.1, Mac /try review C1). Tool output and file reads are saved with tokens,
because PostToolUse rewrites them before Claude Code stores them; the inputs ZeroH restores into
Edit, Write, MultiEdit, NotebookEdit and MCP calls are saved with the real value (see
[Literal restore](#literal-restore)), and so are values shown under an unmask grant. ZeroH does
not rewrite these files. The session briefing says so, and a shell command that names them
(`packages/zeroh-disclosure-core/transcript-files.js`) runs with a notice for the user and a note for Claude; `uncertain
block` stops it. The check is best effort: it matches a `.claude`, `.claude-<name>` or
`.claude.<name>` folder (not `.claude-plugin`), then its `projects` folder, a project folder or a
`.jsonl` file below it, and leaves Claude Code's auto-memory (`projects/<project>/memory/`) alone.
It does not recognise a path it can't see in the command, such as `cd ~/.claude && cp projects/…`
or `tar -C ~ .claude`.

### Pass mode and block mode

When ZeroH can't decide, `uncertain` decides what happens. The default is `pass`, because ZeroH
adds masking where there was none and must never break work that plain Claude Code allows:

| Uncertain case                                                          | `pass` (default)                                 | `block`             |
| ----------------------------------------------------------------------- | ------------------------------------------------ | ------------------- |
| A secret sent to a dynamic destination, a script or an unknown launcher | the command runs with the real value, as in rc.1 | denied              |
| A secret given to `source`/`.`, a Git remote operation or a Git alias   | the command runs with the real value             | denied              |
| A secret-bearing command or protected-path access ZeroH can't parse     | runs                                             | denied              |
| A secret typed while the proxy isn't running                            | sent as typed                                    | prompt stopped      |
| Reading a credential store (SSH keys, kubeconfig, AWS credentials)      | read, and what the detector finds is masked      | refused             |
| A raw known secret the model wrote into a command                       | same destination rules as a restored token       | denied              |
| A hook that runs out of time                                            | passes unchecked                                 | stopped or withheld |
| A project `.zeroh.env` that can't be read during PreToolUse             | the defaults apply                               | denied              |
| Tool output over 1 MB, or whose check fails                             | passed unscanned                                 | withheld            |
| A raw secret in a WebFetch URL                                          | same destination rules as a command              | denied              |
| A token that can't be put back (vault, expiry, Monitor, late binding)   | runs with the token                              | denied              |

In pass mode, every such case shows one line (`ZeroH Disclosure: this command was not protected
(<reason>).`) and is counted by reason in the receipt and `/zeroh-disclosure:report`. Two things
stop in both modes: a secret heading to a host ZeroH knows isn't allowed, and the model changing
ZeroH's own protection.

## Components

```mermaid
flowchart LR
    CC[Claude Code]

    subgraph Hooks
        SS[SessionStart]
        UP[UserPromptSubmit]
        PRE[PreToolUse]
        POST[PostToolUse]
        MD[MessageDisplay]
        STOP[Stop]
        END[SessionEnd]
    end

    subgraph Core_lib
        DET[detector.js and rules]
        SEC[secrets.js]
        LB[late-bind.js]
        DEST[allow-rules.js]
        GUARD[settings-guard.js]
        PDF[pdf-text.js and format-audit.js]
        DISC[disclosure.js and protection engines]
        REC[receipt.js and receipt-bundle.js]
        SES[session.js]
    end

    VAULT[(ZEROH_HOME encrypted vault and keys)]
    RUN[(ZEROH_HOME/run values files)]
    PROJECT[(ZEROH_HOME/projects per-project sessions and allow rules)]
    CLI[zeroh-disclosure CLI and slash commands]
    PROXY[Copied local masking proxy]
    SETTINGS[Claude Code settings and restore record]
    UPSTREAM[Prior gateway or Anthropic]
    MCP[Unmask and report-miss MCP server]
    GRANTS[(ZEROH_HOME signed caps and grants)]

    CC --> SS & UP & PRE & POST & MD & STOP & END
    END --> VAULT
    SS --> SEC & SES & DEST
    UP --> DET & DISC & VAULT
    PRE --> GUARD & SEC & DEST & LB
    LB --> RUN
    POST --> SEC & PDF & VAULT
    MD --> VAULT
    STOP --> REC & SES
    SES --> PROJECT
    DEST --> PROJECT
    REC --> PROJECT
    CLI --> DEST & DISC & REC & SES
    SS --> PROXY
    SETTINGS --> PROXY
    CC --> PROXY --> UPSTREAM
    CC --> MCP
    MCP --> GRANTS
    UP & POST & PROXY --> GRANTS
```

The hooks and default local proxy use Node built-ins and the detection engine vendored under
`vendor/sensitive-data-detectors/`: a synced, MIT-licensed copy of Blade Labs'
`@bladelabs/sensitive-data-detectors`, which itself vendors validator.js, libphonenumber-js,
i18n-iso-countries and Saudi-ID-Validator (they decide what counts as personal data).
`packages/zeroh-disclosure-core/detector.js` adds the plugin's parts on top. The proxy's runtime
copy under `ZEROH_HOME` takes that vendored folder with it.
[What ZeroH Disclosure detects](detection.md) lists the rules.

### Package homes

The three reusable packages live inside the plugin at `packages/zeroh-disclosure-core/`,
`packages/shell-analysis/` and `packages/local-proxy/`. They deliberately have no individual
`package.json`; the plugin's one manifest remains the install and publish unit. The
`pnpm boundary:explain` decision had two outcomes:

- `packages/zeroh-disclosure-core/package.json` at the workspace root was **open**, outside the
  experimental lane. A new top-level package would create an ownership boundary, require governed
  review and require vendoring back into the self-contained public plugin.
- `apps/zeroh-marketplace/plugins/zeroh-disclosure/packages/<name>/` was **experimental**, in the
  agentic review lane and still owned by the `zeroh-marketplace` project.

The internal home keeps the public plugin self-contained, needs no install, sync script or hash
pin, and keeps this refactor within the existing ownership boundary. Promotion to workspace-level
`packages/*` waits until a second host consumes the code; that decision can then use the detector
package's explicit vendoring pattern.

### Claude Code host adapter contract

`hooks/`, `commands/scripts/`, `bin/zeroh-disclosure.mjs`, `mcp/` and the remaining `lib/` files
are the Claude Code adapter. Code under `packages/` does not implement direct hook stdin/stdout,
Claude-settings discovery or terminal rendering. Imports from `packages/` to `hooks/`,
`commands/`, `bin/` or `mcp/` are forbidden. The mechanically preserved reverse edges from
packages to `lib/` are measured and ratcheted transitional debt for phase 46 and the 1.2 host
extraction; they are not hidden behind a false strict-layering claim.

- **Hook I/O:** `hooks/run.js` and `hooks/worker.js` own process transport and failure handling.
  Hook implementations use `lib/hook-io.js` (`readStdinJson`, `emit`, `stopPrompt`, `projectDir`
  and the route helpers). `MessageDisplay` has equivalent inline input/output functions so its
  streaming fast path does not load the rest of `hook-io.js`. Package functions receive ordinary
  values and return ordinary values; they never emit Claude hook JSON.
- **Settings:** `lib/claude-settings.js` owns `resolveClaudeSettingsPath`, settings reads and
  writes, proxy restore records and the shape of Claude's settings document. Host code passes a
  resolved path where its current seam permits. The mechanically moved proxy and settings-guard
  code still calls these host adapter functions through measured package-to-host reverse edges;
  those calls are ratcheted cycle debt, not a transfer of settings ownership.
- **Display:** `lib/banner.js`, `lib/statusline.js`, `lib/statusline-settings.js`,
  `lib/display-carry.js`, `lib/format-audit.js`, `lib/stop-message.js` and `lib/clipboard.js` own
  user-facing rendering and terminal integration. Packages return findings, state, receipt data
  and lifecycle results; the adapter decides how Claude Code and the terminal show them.

The hook transport contract is JSON in and JSON out. `SessionStart` reads project, session and
startup-source fields and may return `systemMessage` plus `SessionStart.additionalContext`.
`UserPromptSubmit` reads the typed prompt and session fields and returns notices/context or a stop
decision. `PreToolUse` reads tool name, input and call id and returns `updatedInput`, context and
notices, or a deny decision. `PostToolUse` reads the tool response and returns
`updatedToolOutput`, context and notices. `PostToolUseFailure` and `PermissionDenied` consume the
session and call ids and intentionally write nothing. `MessageDisplay` reads one streaming delta
and, only when needed, returns `displayContent`. `Stop` reads the session, approves continuation
and may return the receipt line as its reason and `systemMessage`. `SessionEnd` consumes the
session identity and writes nothing.

Every event in `hooks/hooks.json` maps to package functions through this adapter:

| Claude hook            | Package calls made by its adapter                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStart`         | Core: `loadConfig`, `loadSession`, `pruneCommitmentKeys`, `Vault`, `vaultRetention`, `readAllowRules`, `scanSessionContext`, `registeredProjectRoots`, `registerProjectRoot`, `pruneReceipts`, `updateSessionStatus`, `checkPluginIntegrity`, `zerohHome`. Shell analysis: `cleanupStaleRunFiles`, `loadKnownSecrets`, `usersKnownSecrets`. Local proxy: `checkSessionProxy`, `ensureDefaultProxy`, `repairDeadProxySetting`.                                                                                                                     |
| `UserPromptSubmit`     | Core: `loadConfig`, `recordUnchecked`, `uncheckedNotice`, `addSent`, `updateSessionStatus`, `Vault`, `vaultProblem`, `zerohHome`, `detectEntropyWarnings`, session and token helpers, `applyDisclosurePolicy`, `ledgerFromDisclosureResult`, `markDisclosureResultCommitted`, grant helpers, `recordMaskedOutput`, `persistedEntries`, `handleManagementPrompt`, `isManagementPrompt`, `isUninstalled`. Shell analysis: `exactValueHits`, `loadKnownSecrets`, `scrub`. Local proxy: `baseUrlOverrideSource`, `checkSessionProxy`, `routeSession`. |
| `PreToolUse`           | Core: `loadConfig`, unchecked-recording helpers, session helpers, `applyMasked`, `evaluateToolUse`, `mintedTokens`, `restoreForTool`, `summariseFindings`, `tokenMapLines`, `Vault`, `saveRestorably`, `recordDestinationCheck`, data-kind helpers, `claimUnmaskMcpSession`, `terminalCommand`, `TOKEN_RE` and transcript-file helpers. Shell analysis: destination/reference helpers, secret and allow-rule helpers, exit-status wrappers, late-binding preparation, settings-guard decisions and `shellOf`.                                     |
| `PreSkillShellCommand` | Core: `handleTypedCommand`, which checks the event and calls `applyManagement`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `PostToolUse`          | Core: `loadConfig`, PDF extraction helpers, `Vault`, `saveRestorably`, grant helpers, session-status helpers, report helpers, unchecked-recording helpers and token naming helpers. Shell analysis: `shellOf`, `deleteValuesFile`, `loadKnownSecrets`, `scrub`, `scrubDeep`.                                                                                                                                                                                                                                                                      |
| `PostToolUseFailure`   | Shell analysis: `deleteValuesFile`. The shared `tool-not-run` adapter only reads the hook event and removes that call's late-binding file.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `PermissionDenied`     | Shell analysis: `deleteValuesFile`. It intentionally uses the same `tool-not-run` adapter and behavior as `PostToolUseFailure`.                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `MessageDisplay`       | Core: `containsToken`, `nameMentionedTokens`, `TOKEN_RE`, then lazily `loadConfig`, `Vault`, `saveQuietly`, `projectRootFromEnv`. The host's display-carry functions preserve streaming fragments and the adapter writes `displayContent`.                                                                                                                                                                                                                                                                                                        |
| `Stop`                 | Core: `loadConfig`, disclosure/ledger helpers, session helpers, grant-receipt helpers, report rendering and counts, `updateSessionStatus`, `signTurnSummary`, `takeDeferredNotices`, file-lock helpers and `Vault`. Shell analysis: `cleanupStaleRunFiles`.                                                                                                                                                                                                                                                                                       |
| `SessionEnd`           | Core: `loadConfig`, `Vault`, `vaultRetention`, `removeCommitmentKey`. Local proxy: `endSessionRoute`.                                                                                                                                                                                                                                                                                                                                                                                                                                             |

## Hook lifecycle

Every hook runs through `hooks/run.js <hook>`, a loader that reads the event and installs the
fail-closed answers before it loads the hook. So a hook that cannot even load (a syntax error, a
missing module) still stops the prompt, denies the tool call or withholds the tool output, like one
that fails while it runs (`hooks/fail-closed.js`). That is `uncertain block`; by default (pass)
the loader lets the event through with a "not protected" line.

| Hook                                     | Responsibility                                                                                                                                                                                                                                                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStart`                           | Removes stale run files, opens the local session, loads known values into the vault, checks the signed allow list, scans `CLAUDE.md`, imports, and memory, and gives Claude token-handling instructions.                                                                                                                     |
| `UserPromptSubmit`                       | Applies the disclosure policy and creates the turn ledger. When the daemon confirms that this session's requests pass through the proxy, the proxy is the masking boundary and the prompt goes on; otherwise a sensitive prompt is sent with a notice (pass) or blocked with a masked copy offered for resubmission (block). |
| `PreToolUse`                             | Applies the settings and sensitive-file guards before loading configuration, passes background shells and Monitor without the proxy with a notice, checks tool input policy, restores known tokens, enforces destinations, late-binds Bash or PowerShell values, and adds the exit-status wrapper.                           |
| `PreSkillShellCommand`                   | Applies a ZeroH management command the user typed and stops it before its `!` block runs. Every other command passes unchanged.                                                                                                                                                                                              |
| `PostToolUse`                            | Deletes any values file for the tool call (best effort), handles PDF, image, and notebook responses, and recursively masks strings in other tool output. An error, and output over 1 MB, pass the output with a notice (pass) or replace it with a notice in the tool's own shape (block).                                   |
| `PostToolUseFailure`, `PermissionDenied` | For Bash and PowerShell: deletes the values file of a command that failed, was interrupted, or was refused by auto mode.                                                                                                                                                                                                     |
| `MessageDisplay`                         | Replaces known tokens in display deltas with vault values unless `ZEROH_DISPLAY_REAL_VALUES=0`. It does not change the stored assistant message; a vault error leaves tokens visible.                                                                                                                                        |
| `Stop`                                   | Finalizes ledgers (which never hold the typed prompt, only masked text), writes signed receipts, writes `receipt.html`, and builds the session receipt bundle.                                                                                                                                                               |
| `SessionEnd`                             | Applies vault retention with the policy `SessionStart` stored: under `session` retention it removes the values the ending session used; under `7d` or `30d` it removes values past the window.                                                                                                                               |

### Naming a token

The screen shows the real value for every plain `[TYPE-xxxxxx]` in Claude's reply,
so a sentence about the token itself ("I saw the token [API_KEY-3f9a1c]") would show the key, as if
the model had seen it. Nothing leaks, but the display rules cannot tell which of the two the model
means: "STRIPE_KEY=[API_KEY-3f9a1c]" and "I saw [API_KEY-3f9a1c]" have the same shape. So the model
says it with the form it writes: `⟦TYPE-xxxxxx⟧` names the token and is never restored.
`SessionStart` explains the form once; on each turn that brings tokens, one short reminder tells the model
of it (`namingReminder` in `packages/zeroh-disclosure-core/token-pattern.js`): `UserPromptSubmit` adds it to the token map of
a prompt that references tokens, and otherwise the first `PostToolUse` that masks output in the
turn adds it to its context (a per-turn marker keeps it to once). `MessageDisplay` keeps a narrow
safety net for the one unambiguous case: the word `token` or `placeholder` directly before a plain
token (backticks allowed), or `is`/`was` `a`/`the`/`just a`/`only a` `token`/`placeholder`
directly after it, shows that token as `⟦TYPE-xxxxxx⟧`. Only the keywords ignore case; a keyword
inside a name (`GITHUB_TOKEN`) does not count, and every other plain token shows the real value.

## Local proxy

The local proxy is a separate request boundary. It masks user text, tool-result content, and the
text of system blocks, including `CLAUDE.md`, imports, and auto-memory. It refuses a text field
over 16 MiB or a body over 256 MiB instead of forwarding it, forwards `anthropic-*`,
`x-claude-code-*`, and authorization header values unchanged, and logs counts only. Thinking and redacted-thinking blocks, signatures, cache markers, tool
definitions, array order, and responses are unchanged. Deterministic tokens keep repeated system
text byte-identical after masking so prompt caching remains useful.

`SessionStart` copies the proxy runtime to `ZEROH_HOME/bin` when its build (plugin version and a
hash of its code) is newer than the copy, starts the daemon detached on `127.0.0.1` (replacing a
running daemon of an older build), verifies it answers with a proof of this home's control token,
registers a per-user login item (a refusal is a warning, not an error). The first prompt of a
session that does not use the proxy yet writes `env.ANTHROPIC_BASE_URL` as
`http://127.0.0.1:<port>/z/<key>` through the single settings-path resolver and waits two seconds:
Claude Code applies a changed settings file to the running session, so that prompt already goes
through the proxy (a write at `SessionStart` lands before Claude Code watches the file and is
missed). A session whose `ANTHROPIC_BASE_URL` comes from elsewhere (the shell, a higher-precedence
settings file) is never routed, and its typed secrets are sent with a notice (stopped in block
mode).

The proxy's state is one file, `<ZEROH_HOME>/proxy/proxy.json`: the port, the control
token, and one install per settings file (its key, upstream and the user's previous
`ANTHROPIC_BASE_URL`), written under a lock. A restore record next to each settings file holds the
previous `ANTHROPIC_BASE_URL` and the URL ZeroH wrote, so two Claude profiles share one daemon and
`proxy off` can restore the original URL after `ZEROH_HOME` is gone. No copy of the settings file is
kept. The daemon accepts only origin-form API paths under a known key and forwards to that
install's upstream, never to itself or another host; an upstream is checked when it is recorded,
and again for every request. A malformed request gets an error and never stops the daemon; a
client disconnect aborts the upstream request.

Every hook (`SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`) refreshes a
per-session route file (`<ZEROH_HOME>/proxy/routes/`) holding the project root, the settings file
it belongs to and the session's `ZEROH_PROXY=off` choice; `SessionEnd` marks it ended. A request
with a body is masked with the project vault of the live route of its `x-claude-code-session-id`,
and the daemon records that it has seen the session. A request without a session header, or of a
session no hook registered, passes through unmasked: ZeroH's hooks don't run in that session (the
plugin is disabled there, or Claude Code started it without plugins), so nothing could put a token
back into its commands, edits or screen ([rule 8](product-principles.md)). Before 1.0.0 such a
request was masked while another plugin session was live, and a git author email from `CLAUDE.md`
was committed as a token. A session opted out passes through. Routes older than 36 hours are pruned. Hooks decide whether typed secrets
are masked by asking the daemon about their own session (with a nonce proof), and then either by
the daemon's record that it has seen a request under that session id, or by the hook's own
environment naming this install's proxy URL for the active settings file: Claude Code then
sends the session's requests there, and the daemon masks the session's own requests (one it cannot
attribute passes through unmasked). Only a session put behind the proxy by the current prompt (its
environment does not name the proxy yet) waits for "seen". Nothing in the environment alone can
claim masking, and Bedrock, Vertex and Foundry count as unmasked. Measured on Claude Code 2.1.283: every request
with a body carries the session id (subagents, `--resume`, `--continue` and `--fork-session`
included); only `HEAD /api/hello` has none, and on resume one start-up quota request carries a new
id before the session switches to the resumed one. Provider
authentication environment values are neither catalogued nor copied into the daemon environment.

After 24 hours without a live route from an installed plugin, the daemon restores every recorded
settings file, unregisters the login item, logs one line, and exits. It also exits within seconds
when `proxy.json` is deleted (removing its login item) or replaced by another daemon's, on
SIGTERM, SIGINT or SIGHUP (shutdown, logout, `systemctl --user stop`), and at once when its port is
taken. Before it leaves for a deleted home or a signal it takes its entries out of the settings
files it serves (`takeEntryOut`, the one rule for taking an entry out), except for a settings file
with a live plugin session it has masked (seen, not ended, within the route window; remembered
from the routes while the home exists): Claude Code applies a changed settings file to a running
session, so the rest of that session's turn would go straight to the API with its whole history.
That session's next prompt restarts the daemon. While the home exists it decides under the
manager lock; when someone else holds the lock (a re-registered login item boots the daemon out
during `SessionStart`), it keeps every entry. A leaving daemon releases its port at once and drains
open requests for up to ten minutes.

A daemon is retired instead of stopped when a running session may still use its port: `proxy off`,
`doctor --fix` and uninstall retire it (`POST /_zeroh/retire`), and a daemon without a login item
retires itself once no live plugin session is left, after taking its settings entries out. A
retired daemon keeps serving, writes nothing under `ZEROH_HOME`, never restarts, removes its pid
file and exits after 12 hours without a request. What it masks follows
[rule 8](product-principles.md): after `proxy off` and `doctor --fix` (the vault and hooks remain) a
session it masked keeps its known values masked to the tokens it already saw, from memory, and
nothing new; after uninstall (`?masker=none`) and the session-only exit it masks nothing; a session
it never masked always passes. Each session keeps the masker of its own project: a value known
only in another project is never masked with that project's token, which this session's hooks
could not put back. A `SessionStart` that finds a retired daemon of its own home on the
port shuts it down and starts a new one.

When the project vault opens but can't be saved, the daemon masks only the values already on disk
and passes every new one unmasked, in `uncertain block` mode too: refusing the request would end
the running session (Claude Code retries, then gives up), so this is a deliberate exception to
block mode ([rule 8](product-principles.md)). The pass is recorded as `vault-unsaveable` and shown
by the turn's Stop line; `UserPromptSubmit` records the prompt's new values as sent as typed
(`raw_content_sent_to_ai_provider`, `values_sent`), never as masked.

The daemon reaches its upstream with explicit agents built
from the network environment (`HTTPS_PROXY`, `HTTP_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS`,
`SSL_CERT_FILE`) that `SessionStart` records in `proxy.json`; a session with a different one
restarts it. When the recorded network proxy itself cannot be reached, the daemon drops it (in
memory and in `proxy.json`, keeping the CA files) and connects directly. A network failure on the
way to the upstream is a retryable 502; everything else the proxy produces is a final 4xx with the
fix. A start that finds the port taken by another program moves to a free port and rewrites the
entry.

`proxy off` restores the current settings file, records the choice next to it (hooks and `SessionStart` honour
it until `proxy on` or `doctor --fix`) and stops the daemon when no other settings file uses it;
`doctor --fix` does the same without recording, forgets a `proxy off`, and also stops any ZeroH
daemon it finds by probing the ports ZeroH records name, except this home's daemon while another
settings file uses it. A failed `SessionStart` never stops the daemon; it only removes its own settings
entry when that entry points at a proxy that does not answer. Restores change only
`ANTHROPIC_BASE_URL` (and an `env` object ZeroH created and left empty); writes follow symlinks,
keep the file mode, and retry a locked rename on Windows.

The proxy masks every text field: user text with the prompt rules, and tool results, documents
(text, content and `text/*` base64 sources), the system prompt and assistant turns (model output,
which may hold restored tool input) with the tool rules. Image and PDF base64 data pass unchanged.
A non-JSON body, or a text field over 16 MiB, is refused instead of forwarded.

## Local unmask grants

The plugin-root `.mcp.json` starts `mcp/server.mjs` over stdio. The server is handwritten with
Node built-ins and exposes three tools: `request_unmask {kind, reason}`, `end_unmask {kind|all}`
and `report_missed_secret {value, type_guess, where, why}`. `end_unmask` needs no dialog: it only
ends grants (a signed revoke receipt with `by: end_unmask`), never creates or extends one. At initialization it records
whether the client advertised MCP elicitation. A missing capability or Claude Code's `sdk-cli`
headless entrypoint causes an immediate refusal, so print mode and older clients never wait for
input and never receive a grant. Claude Code advertises elicitation in print mode but auto-declines it,
so the entrypoint check makes that refusal explicit before a request is sent. `report_missed_secret`
with a value (Claude's own report, or one the user asked for) masks it and keeps a shape-only
note on this computer with no dialog; the PostToolUse hook shows the user one line. With no value
(the user's `/zeroh-disclosure:report-miss`) it opens one private form: Submit masks and keeps
the note, Cancel changes nothing. Reports stay on this computer; there is no network sender. Sending miss reports to Blade Labs is planned for later. Release 1.1 has no intake service.

Personal-data caps in `<ZEROH_HOME>/unmask.json` and per-project grant stores in
`<ZEROH_HOME>/grants/<project-hash>.json` are HMAC-signed with the allow-list key. Secrets are
classified before elicitation and fixed at cap zero. On acceptance, the server writes a timed or
session-bound grant plus a local grant receipt. Decline, cancel, unknown actions, invalid duration
content, invalid signatures, and cap zero all fail closed.

`PreToolUse` creates a locked, one-shot session claim for `request_unmask`; the MCP server
atomically consumes it before elicitation. This prevents parallel Claude sessions from binding a
session grant to one another. The proxy applies a grant only to the session named in the
request's `x-claude-code-session-id` header.

`PostToolUse` and the proxy load and verify grants on each call. The scrubber skips only active
grant kinds. Other findings follow the normal mask path. A later tool result that contains an
unmasked value adds a `revealed_under_grant` count and grant ID to the current turn receipt. The
local receipt extension is HMAC-authenticated with the allow-list key, updated under a file lock,
required by a marker in the compact signed receipt, verified locally, and carried into the
receipt bundle; an output whose reveal cannot be recorded passes with a "check failed" line
(withheld in block mode). Previous conversation content
is not rewritten. `UserPromptSubmit` emits the active countdown as a one-line `systemMessage`.
The status line (`/zeroh-disclosure:settings statusline on`, rc.2) shows active grants as
`unmask EMAIL 12m`; see [Status line](#status-line).

## Vault and tokens

The vault creates its key with exclusive-create semantics. Saves take an exclusive sibling lock,
remove only stale locks, re-read and merge the encrypted map while holding the lock, then replace it
with a temporary-file rename. Token names are HMAC-SHA256 of `type:value`, truncated to six hex
characters, under a per-install token key derived from the vault key, so a token cannot be used to
test guesses of the value. A value already in the vault keeps its stored token, including tokens
minted by earlier versions. Token collisions probe `type:value:N` instead of overwriting an
existing value.

## Destination enforcement

Destination enforcement reads the complete restored tool input. Local file tools (Read, Edit,
MultiEdit, Write, NotebookEdit, Grep and Glob) send nothing anywhere, so a host written in a file is
not a destination; a command that later runs the file is judged when it runs. A network command's operands are destinations whatever they look like (the shell
reader below). Elsewhere a host counts only where its spelling makes it one: a URL
(`https://host/…`, `//host/…`), `user@host`, `host:port` or `[v6]:port`, and PowerShell `-Uri`
values. A bare dotted word or address anywhere else is a field, a setting, a file or a name,
never a destination, even when its last label is a real TLD: `--query sku.name`, `-o
jsonpath={.status}`, `--set image.tag=…`, `gcloud config set compute.zone …`,
`app.kubernetes.io/name`, `config.yaml`, `@scope/pkg.name`, `--source-address-prefixes
198.51.100.0/24`. The program that reads it is either one ZeroH knows (its operands are read) or an
uncertain destination (pass with a notice, `block` mode denies). `name.ext:N` with a source or
data extension that is also a TLD (`app.py:12`) is a file and a line. Loopback hosts are
excluded. Each discovered host must be allowed for every restored token, with two exceptions for
values that name the destination rather than travel to it. An email address ZeroH restored is
data, not a destination (`git -c user.email=<token> commit`, a form field): its domain counts only
as a network command's operand (`ssh <token>`), which the shell reader finds. An IP address ZeroH
restored is not checked against its own host: exactly that address (`https://<ip>:8443/`,
`ssh root@<ip>`, `[v6]`) or its name on an address-mapping service with the exact suffix
(`<ip>.sslip.io`, `<a-b-c-d>.sslip.io`, `pm.<ip>.sslip.io`, `pm-<a-b-c-d>.nip.io`, IPv6 as
`2001-db8--1.sslip.io`; `sslip.io` and `nip.io` only): it is where the call goes, and as data
to that host it reaches the server that has it. Any other host, including one that merely
contains the address (`<ip>.evil.example`), is checked for it. A secret inside a host name is
checked too (resolving the name sends it to the name servers): every option of a network program
whose value is a host, a name or a URL is a destination, a name with a token in one of its labels
is the destination as a whole, and a deny shows such a name with the token. Subagent (Agent) input and the WebFetch `prompt` are never
restored. MCP input (other than ZeroH's own tools, which always keep tokens) is restored only for
values the user allowed for that MCP server with a signed `mcp:<server>` rule; hosts or loopback
URLs the input mentions never count, and other tokens pass through with a note to the model. The
hosts an allowed call names must still be allowed for the value.

Programs that are mostly local are read by subcommand and option (`packages/shell-analysis/shell-programs.js`): git
and gh network subcommands go to the host on the line or to a dynamic destination; `openssl
s_client`/`s_time`/`ocsp`/`cmp` to their `-connect`, `-host`, `-proxy`, `-url` or `-server`
host; `openssl s_server` answers anyone and an openssl subcommand ZeroH doesn't know may connect
anywhere (dynamic). A git `-c` that names a program (`core.sshCommand`) is a script whatever the
remote, and `gh extension exec` runs a local program. A local program's options that reach another machine or run
a program (tar's `host:path` archive and `-I`, `rg --pre`, `sort --compress-program`, `zip -TT`,
`less +…`, a UNC path) make the command uncertain; in PowerShell a UNC path's host is checked as
a destination.

### Destination policy (planned for 1.1.4)

**This entire section is a design for 1.1.4, not shipped behavior.** Versions 1.1.0 to 1.1.3 keep the
1.0.5 destination analyzer. Phase 43 adds test assets only; its parsers are not used by the
runtime. Phase 44 will implement the design in `internal/destination-policy-2026-10-03.md`.
The registry, `programEffects()`, parser selection, `ipaddr.js` evaluator, sandbox strict mode
and `ZEROH_RUN_HOME` below are planned. In 1.1.0 values files remain under `<ZEROH_HOME>/run`.
The intended design is:

- **Which layer decides.** By default (`uncertain pass`) static analysis of the command decides,
  as today, and nothing is enforced by the operating system; the two default stops of
  [rule 3](product-principles.md) stay the only stops. In the opt-in **strict mode** Claude Code's
  own sandbox enforces the network edge (every host a sandboxed command reaches is checked by
  Claude Code's proxy against an allowlist ZeroH generates from the project's allow list, with
  `strictAllowlist`) and the filesystem edge (ZeroH's state, Claude's settings and the plugin
  directory are deny-read or deny-write for sandboxed commands). Static analysis still runs in
  strict mode: the sandbox allows a host for every value, ZeroH's allow list is per value, and the
  sandbox cannot see a value inside a DNS label of an allowed host. ZeroH builds no proxy of its
  own for shell traffic and installs no certificate authority; the local proxy stays the model
  traffic boundary only. Strict mode needs Claude Code 2.1.285 or later, verifies the
  **effective** sandbox settings (every merged scope: a custom proxy port, excluded commands,
  pre-existing domain grants and managed overrides are reported, and the status line shows the
  effective host ceiling) rather than trusting what it wrote, and is unavailable on native
  Windows, where it says so. Claude Code's credential masks (sentinel injection with TLS
  termination) are deferred beyond the initial 1.1.4 strict mode. The late-binding values files move out of
  `ZEROH_HOME` into a sibling run directory (`ZEROH_RUN_HOME`) so the sandbox can deny every
  write to ZeroH's state while the command still sources and deletes its own values file.
- **One program registry.** A declarative table per program (option arity and spellings, config
  files, subcommands, and the effect of each option or operand: a host, a URL, a DNS name, a
  search domain, a proxy, a redirect, a config file, a locally consumed key such as a TSIG secret,
  a write, a program run, or plain data) feeds both the settings guard and the destination check
  through one `programEffects()`. Option arity is generated from the Fig completion specs where
  they cover the program and checked against the real program; effects are hand-written rows,
  each with a source note, and an option nobody reviewed has the effect _unknown_: with a
  restored value on the command it makes the command uncertain, never harmless. A command's
  decision aggregates every value, destination and effect, so an allowed host never hides a
  dynamic runner or an unreviewed option.
- **Real parsers.** `tree-sitter-bash` (vendored WebAssembly) gives the structure of a Bash
  command: words, strings, comments, heredocs, substitutions and expansions, so a restored
  occurrence is inline only when it is a complete, expanding reference in its real context. The
  oracle-checked word resolver of 1.0 keeps resolving each word's value. Claude Code runs the
  Bash tool with bash **or zsh** (`CLAUDE_CODE_SHELL`, else `SHELL`; zsh on a default macOS), so
  ZeroH resolves the execution shell the same way and applies zsh's word rules for a defined,
  oracle-checked subset; a zsh construct outside it makes the command uncertain. PowerShell
  commands are parsed by PowerShell's own parser through `pwsh` or `powershell.exe` with a time
  budget; a timeout makes the command uncertain, and the conservative 1.0 parser then only
  decides whether late binding is safe. `cmd` has no parser API and stays conservative.
- **One policy evaluator.** A small declarative evaluator (no OPA, no Cedar) answers
  `allow`, `stop`, `uncertain` or `pass` for a value, its kind and a destination, and names the
  rule it used, so the stop message and the allow command come from the same decision. Hosts are
  parsed with the WHATWG `URL` built-in and `ipaddr.js` (vendored).
- **What can't be checked passes with one notice** (rules 2, 5 and 6), and `uncertain block`
  stops it (rule 4); strict mode changes what the operating system enforces, never the defaults.

## PostToolUse format decisions

```mermaid
flowchart TD
    A[PostToolUse response] --> B{Read response type?}
    B -->|PDF| C[Try pdftotext, then built-in extractor]
    C --> D{At least 20 visible characters per page?}
    D -->|Yes| E[Mask extracted text]
    E --> F[Return a text response]
    F --> G[Record withheld: pdf sent as masked text]
    D -->|No| H[Pass original PDF response]
    H --> I[Show scanned-PDF notice once]
    I --> J[Record passed unmasked: pdf no text layer]
    B -->|Image| K[Pass original image response]
    K --> L[Show image notice once]
    L --> M[Record passed unmasked: image]
    B -->|Notebook| N[Mask cell source and text-like outputs]
    N --> O{Any image output?}
    O -->|Yes| P[Keep image output and show notice once]
    O -->|No| Q[Return masked notebook]
    P --> Q
    B -->|Other tool or text file| R[Recursively scrub every string]
    R --> S[Keep the response shape]
```

For notebooks, text-like output includes `text`, `traceback`, `evalue`, `text/plain`, `text/html`,
`text/markdown`, and `application/json`. Image media stays unchanged. Notice markers and format
counts are stored in the active session. Failure to persist a format audit never turns a readable
file into a denial.

## Bash late binding

`PreToolUse` first restores a copy of the input for destination inspection. If the destination is
allowed, `late-bind.js` rewrites the model's original tokenised command to refer to shell
variables. The real values go into:

```text
<ZEROH_HOME>/run/<session-id>/<tool-use-id>.sh
```

The directory is requested as `0700` and the file as `0600`. The final command is
`if . '<file>'; then rm -f '<file>'` / the rewritten command / `else echo '[…]'; rm -f '<file>'; false; fi`:
it sources the file, deletes it, and runs the rewritten command in the `then` branch. A file that
cannot be sourced prints `[ZeroH could not load the restored values, so the command did not run]`
and the command does not run; a file that cannot be deleted (a read-only run directory) does not
stop the command, and `PostToolUse` removes it.

The command is never wrapped in a `{ … }` group. Claude Code (checked in 2.1.281 to 2.1.283)
refuses a Bash command with an unquoted `{` followed by a quote before the next `}` ("Contains brace
with quote character (expansion obfuscation)"): it matches no allow rule, so a headless run refuses
it and an interactive one asks. `late-bind.js` carries a copy of that rule
(`claudeCodeBraceQuoteRefusal`) and `test/shell-analysis/claude-code-shell-check.test.mjs` runs every rewrite
through Claude Code's own code. When a token sits inside the user's own unquoted `{ … }` (a group,
or `${VAR:-…}`), a value with no whitespace and no glob characters is put back unquoted (the same
word); any other value there is not bound, and the command runs with the token (denied in block
mode).

A values file whose command never runs does not wait for the next session:
`PostToolUseFailure` and `PermissionDenied` (auto mode's refusals) remove the call's file at once;
`Stop` and the next prompt remove the session's files older than a minute (a refusal no hook hears
about, such as a headless run that cannot ask); `SessionEnd` removes all of the session's files;
and every hook removes any run file older than ten minutes.

| Bash token context                   | Rewrite behaviour                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| Unquoted                             | Insert a double-quoted parameter expansion (unquoted inside a `{ … }`, see above).        |
| Inside double quotes                 | Insert a parameter expansion without adding another quote pair.                           |
| Inside ordinary single quotes        | Close the single-quoted text, insert a double-quoted parameter expansion, then reopen it. |
| Inside `$(...)` or backticks         | Apply the same context rules inside the nested substitution.                              |
| Inside ANSI-C `$'...'`               | Close the ANSI-C string, insert a double-quoted expansion, then reopen it.                |
| Backslash immediately before a token | Preserve the intended literal backslash and use parameter expansion.                      |
| Unquoted heredoc body                | Use parameter expansion in the heredoc body.                                              |
| Quoted heredoc body                  | Unquote the delimiter, escape special body characters, then use parameter expansion.      |
| Comment                              | Leave the token text alone; it is not bound.                                              |

The scanner tracks nested substitutions and their local quote state. Quoted heredocs become
unquoted only after backslashes, dollar signs, and backticks in the body are escaped so their text
keeps the same meaning. An unterminated quote, substitution, or heredoc is not bound: the command
runs with the token (denied in block mode).

## PowerShell late binding

PowerShell uses the same lifecycle with a UTF-8 CSV values file (`"Name","Value"` and one quoted
row per value):

```text
<ZEROH_HOME>/run/<session-id>/<tool-use-id>.csv
```

| PowerShell token context   | Rewrite behaviour                                                                                  |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| Unquoted or double-quoted  | Insert the braced `${ZH_TYPE_hash}` form, including next to variable-name characters.              |
| A string that is one token | `'<token>'` or `"<token>"` standing alone becomes the bare `${ZH_TYPE_hash}`.                      |
| ASCII single-quoted string | Convert the whole literal to double quotes, escape its literal metacharacters, and interpolate.    |
| Single-quoted here-string  | Convert it to a double-quoted here-string, escape literal backticks and dollar signs, interpolate. |
| Double-quoted here-string  | Insert the braced variable form.                                                                   |
| Escaped token              | Replace it with the braced variable form.                                                          |
| Line or block comment      | Leave the token text alone; it is not bound.                                                       |

PowerShell typographic quote characters are not bound because their parsing is not portable enough
to prove a safe rewrite; neither are unterminated strings, here-strings, and block comments. Such a
command runs with the token (denied in block mode).

The final command loads each value with cmdlets only
(`Import-Csv -LiteralPath '<file>' -Encoding UTF8 -ErrorAction Stop | Where-Object Name -CEQ '<name>' | Select-Object -ExpandProperty Value | Set-Variable -Name <name>`
inside `try`), removes the file without failing if it cannot, and then runs the rewritten command.
No execution policy applies, the explicit encoding reads the file the same way in Windows
PowerShell 5.1 and PowerShell 7, and the loader has none of the constructs Claude Code's
PowerShell checks ask about (.NET method calls, type literals, `$()`, script blocks). If the file
cannot be read, the command throws `ZeroH could not load the restored values, so the command did
not run`, which the exit-status wrapper prints. A token inside a longer string still becomes an
expandable string (`"Bearer ${ZH_…}"`), which Claude Code asks about unless PowerShell is allowed. PowerShell 7 or later is required as `pwsh` for opt-in PowerShell use
on macOS and Linux.

## Literal restore

Bash and PowerShell never receive a literal restored value in `updatedInput`. When the scanner
cannot prove a rewrite safe, the command runs with the token text ("ran with the token, not your
key"), and Claude is told the token, the reason, and to use a plain argument, double quotes, or a
variable; block mode denies the call instead.

The one remaining literal-restore case is a non-shell tool whose input must carry the value: Edit,
Write, MultiEdit, NotebookEdit, and MCP calls. Claude Code can save those `updatedInput`
attachments in its local transcript. Bash and PowerShell never take this path.

`PostToolUse` deletes both possible values-file names for the completed tool call. `SessionStart`
and `Stop` prune files older than ten minutes.

## Exit-status wrapper

Claude Code routes a command that exits non-zero to `PostToolUseFailure`, whose output schema
accepts only `additionalContext`; the failing command's output would reach the model unmasked. So
`PreToolUse` rewrites every foreground Bash and PowerShell command, after late binding, to finish
with status 0 (`packages/shell-analysis/exit-status.js`):

- Bash: ` || printf '[ZeroH: exit status %s]\\n' "$?"` after the last
  command. When the command ends with a heredoc body, the suffix goes on the heredoc's opening
  line. Claude Code's permission rules check the rewritten command; this suffix keeps prefix allow
  rules working. A command that can leave the shell early (`exit`, `logout`, `set -e`, `source`,
  `.`) or that ends in a comment gets an `EXIT` trap instead, which reports the exact status and
  needs the user's approval.
- PowerShell: the command is kept as a single-quoted string, parsed, compiled with
  `[ScriptBlock]::Create` and dot-sourced inside `try`/`catch`/`finally`. A syntax error is caught
  and printed like any other error instead of stopping the script before the wrapper runs, and
  `using`, `param(...)` and `#requires` stay first in their own script. The `finally` block turns
  an early `exit` into status 0 and a trailing line reports `$LASTEXITCODE` (else `$?`), the status
  Claude Code would have used, then resets `$LASTEXITCODE`.

Background commands keep their status: their output bypasses `PostToolUse`, so without the proxy
they run with a "not protected" line (denied in block mode). Timeouts, interrupts and `exec` still end in `PostToolUseFailure`, as does a hook
process that fails before its error handlers are installed (a module that cannot load); with the
proxy on, the proxy masks that output.

## What the Stop line may show

The Stop hook's `systemMessage` is not screen-only. Claude Code (checked in 2.1.284) turns it into
a `hook_system_message` attachment of the conversation, which it writes to the session transcript
JSONL on disk (and to a file of its own when it is long). The model and the transcript keep the
tokens, so the Stop line never holds a whole value, and never the start of a secret. A key,
password, token, private key, connection string or any other secret shows no preview: the token
and where it came from, plus its last four characters only when the value is 24
characters or longer (`stopPreview` in packages/zeroh-disclosure-core/report.js). Personal data shows the preview receipt.html
shows (`previewValue` in packages/zeroh-disclosure-core/report-slip.js: `a…@domain` for an email address, the type and last
two characters of other personal data; a value of eight characters or fewer shows none).
receipt.html, a local file under `ZEROH_HOME`, keeps its fuller previews. Only MessageDisplay,
which changes the screen and never the stored message, shows whole values. Without
the vault (it can't be opened, or the value expired) an example says where the token came from
instead.

The places are one table (packages/zeroh-disclosure-core/report-counts.js `SOURCE_WORDS`, `sourcePlace`, `observationFrom`),
shared by the Stop line, `/zeroh-disclosure:mask-show` and receipt.html: `in your message`, `in
<file>` (a Read, or a plain `cat`/`head`/`tail`/`grep`/`rg` of one file), `in command output`,
`in <tool> output`, `for <NAME>` for a value known by its name, and `shown under your unmask` for
values an unmask grant let through. Receipts keep the stored channel names; only what is shown
changed (1.0.1).

## Settings guard

### Model versus user settings

The classification is by effect, not by which process invokes a command. Presentation is
model-changeable through the validated `style` command. A Claude Code settings write remains the
user's even when it changes only visibility. Protection and trusted state remain user-only under
product-principle rule 3.

| Setting or action                                                                                             | Class                      | Supported path                                                                      | Rule that stops the model                                                         |
| ------------------------------------------------------------------------------------------------------------- | -------------------------- | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Status-line `fields`, `separator`, `labels`, `emoji`, `wording`, `colour`, `onlyWhenNotProtected`, `position` | Model may change           | `style <key> <value>`; validated direct `presentation.json` edits remain compatible | Explicit style-file and `style` CLI exceptions                                    |
| Receipt/report format and presentation verbosity                                                              | Model may change           | `style <key> <value>`                                                               | Same presentation exception; signed evidence is unchanged                         |
| Banner `big`, `compact`, `mini`, `off`                                                                        | Model may change           | `style banner <mode>`; legacy `banner <mode>` remains compatible                    | Raw `banner.json` stays closed; only the validated command is exempt              |
| Status line on/off (`statusLine`)                                                                             | User only, no confirmation | `/zeroh-disclosure:settings statusline <on-or-off>` or terminal CLI                 | Rule 3 settings guard and user-only command guard; terminal path asks for no code |
| Proxy on/off                                                                                                  | User only, confirmed       | `proxy <on-or-off>`                                                                 | Rule 3 management guard plus ticket/code authority                                |
| Destination allow/add/remove                                                                                  | User only, confirmed       | `allow`, `allow --remove`                                                           | Rule 3 management guard plus ticket/code authority                                |
| Uncertain pass/block                                                                                          | User only, confirmed       | `uncertain <pass-or-block>`                                                         | Rule 3 management guard plus ticket/code authority                                |
| Vault clear                                                                                                   | User only, confirmed       | `vault clear --yes`                                                                 | Rule 3 management guard plus ticket/code authority                                |
| Receipt retention                                                                                             | User only, confirmed       | `receipts keep <period>`                                                            | Rule 3 management guard plus ticket/code authority                                |
| Unmask caps                                                                                                   | User only, confirmed       | `unmask caps <kind> <limit>`                                                        | Rule 3 management guard plus ticket/code authority                                |
| Doctor repair                                                                                                 | User only, confirmed       | `doctor --fix`                                                                      | Rule 3 management guard plus ticket/code authority                                |
| Uninstall                                                                                                     | User only, confirmed       | `uninstall --yes`                                                                   | Rule 3 management guard plus ticket/code authority                                |
| Hooks and every other Claude/ZeroH control setting                                                            | User only, confirmed       | Product lifecycle or explicit user command                                          | Rule 3 path, parsed-settings and Claude-control guards                            |

Every file family under `ZEROH_HOME` is assigned once below. Atomic temporary files, locks,
stale-lock names and unreadable backups have the class of their target.

| File family                                                                                                      | Class                              | Writer or command                                                | Model rule                                                                        |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `presentation.json`, `statusline-style.json` (migration only)                                                    | Model may change                   | `style <key> <value>` or direct file tool                        | Plain-file exception; values are validated on every read                          |
| `banner.json`                                                                                                    | Model may change through a command | `style banner <mode>`                                            | Direct file access remains rule 3 denied                                          |
| `config.env`                                                                                                     | User only, confirmed               | `uncertain`, `receipts keep`; other supported user configuration | Rule 3 protected-home guard                                                       |
| `banner-shown`, `statusline.json`, `plugin-root.json`, `first-run.json`, `projects.json`, `receipts-pruned.json` | User/runtime only                  | Session start, hooks and status-line commands                    | Rule 3 protected-home guard                                                       |
| `vault.key`, `vault/**`                                                                                          | User/runtime only                  | Vault runtime; confirmed clear/repair/uninstall                  | Rule 3 protected-home and sensitive-file guards                                   |
| `allow.key`, `projects/*/allow.json`, `unmask.json`, `grants/**`, `run/unmask-mcp/**`                            | User/runtime only                  | Confirmed allow/caps or interactive grant lifecycle              | Rule 3 protected-home guard                                                       |
| `run/authz/**`, `run/<session>/<tool-use>.sh`, `run/<session>/<tool-use>.csv`                                    | User/runtime only                  | Typed-command authority and late binding                         | Rule 3 protected-home guard                                                       |
| `session-keys/**`, `projects/*/sessions/**`                                                                      | User/runtime only                  | Receipt/session runtime                                          | Rule 3 blocks writes; sanitised receipt reads only are exempt, never private keys |
| `reports/**`, `display/**`, `display-trace.log`, `display-trace.log.1`                                           | User/runtime only                  | Report and display hooks; confirmed report deletion              | Rule 3 protected-home guard                                                       |
| `proxy/**`, `logs/proxy.log`, `logs/proxy.log.1`, `bin/zeroh-disclosure-proxy/**`                                | User/runtime only                  | Proxy lifecycle and confirmed repair/uninstall                   | Rule 3 protected-home guard                                                       |
| `.acl-protected`, `uninstalled`, `uninstall-failed.json`                                                         | User/runtime only                  | Private-filesystem setup and confirmed uninstall/retry state     | Rule 3 protected-home guard                                                       |

| `statusline-cache/**`, `bin/zeroh-statusline`, `bin/zeroh-statusline.mjs`, `bin/zeroh-statusline.cmd` | User/runtime only | Status-line cache and SessionStart launchers | Rule 3 protected-home guard; cached user text is removed at SessionEnd and pruned after seven days |

Claude Code integration outside `ZEROH_HOME` is also classified exactly once:

| File or settings key                                                                           | Class                                          | Writer or command                                    | Model rule                                          |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------- |
| `env.ANTHROPIC_BASE_URL`                                                                       | User/runtime only, confirmed for proxy changes | Proxy lifecycle                                      | Rule 3 base-URL and parsed-settings guards          |
| `statusLine`                                                                                   | User only, no confirmation                     | `statusline <on-or-off>`                             | Rule 3 parsed-settings and user-only command guards |
| `extraKnownMarketplaces.<marketplace>.source`, `.autoUpdate`                                   | User/runtime only                              | First-run setup and uninstall                        | Rule 3 parsed-settings/plugin control guards        |
| `enabledPlugins["zeroh-disclosure@…"]`                                                         | User only                                      | Claude Code/plugin lifecycle                         | Rule 3 parsed-settings and Claude-control guards    |
| `hooks`, `disableAllHooks`, `allowManagedHooksOnly`                                            | User only                                      | Claude Code/plugin lifecycle                         | Rule 3 parsed-settings and Elicitation-hook guards  |
| `plugins/installed_plugins.json`, `plugins/known_marketplaces.json`, plugin cache/source files | User only                                      | Claude Code/plugin lifecycle and confirmed uninstall | Rule 3 plugin-path and Claude-control guards        |
| `.<settings-name>.zeroh-restore.json`                                                          | User/runtime only                              | Proxy lifecycle                                      | Rule 3 restore-record guard                         |

#### macOS path reproduction (48.1)

The owner prompt was “how to make bigger status zeroh by default?”. A Bash listing of the ZeroH
folder and a Grep over it were correctly stopped by the protected-home rule. Direct access to
`banner.json` and `zeroh-disclosure banner big` were intentionally user-only in 1.0.5; banner is
presentation and the `style banner` path above fixes that policy. The defect was an Edit or Read
of `/System/Volumes/Data/Users/<user>/.zeroh/presentation.json`: it is the physical realpath of
the documented `/Users/<user>/.zeroh/presentation.json`, but the guard required the lexical
path to use only the latter spelling. The exception now accepts either lexical home spelling only
when its realpath is the real style path and the final component is a plain file or absent. Bash
folder reads, Grep over the home, raw banner-file access, symlinks and hard links remain denied.

`settings-guard.js` protects:

- the full user `ZEROH_HOME` directory (the vault, keys and signed allow list), except Read and
  Grep access to the project's receipts under `<ZEROH_HOME>/projects/<project>/sessions`;
- a `<project>/.zeroh` folder left by an earlier build;
- `.zeroh.env` and `.zeroh.policy` (Read stays allowed);
- Claude Code settings files (user, `CLAUDE_CONFIG_DIR`, project, local and managed) against
  changes that disable hooks, disable or remove the plugin, change `ZEROH_*` or
  `ANTHROPIC_BASE_URL` or the environment hooks run in, change any `statusLine`, or add an
  `Elicitation` hook. File tools are judged by parsing the JSON the
  write would leave;
- the plugin's own directory, installed plugins and proxy restore records.

The guard resolves existing path prefixes to catch symlinks, normalises Windows separators, and
compares case-insensitively on Windows and macOS. The one ZeroH file the model may write,
`presentation.json`, is exempt only as a plain file: a symbolic link in its place (even one
whose target doesn't exist yet) or a file with other hard links is protected like the rest.

Shell commands are read with the shared tokenizer in `shell-scan.js` (`analyzeBash`,
`parsePowerShell`): quote concatenation, escapes, `$'…'`, heredocs, substitutions and launchers
(env, timeout, sudo, nohup, xargs and others) are resolved before any check, so `--p"re"` is
`--pre`. `shell-programs.js` then reads each program's own arguments once, for the guard and the
destination check alike: options as getopt reads them (`-sKcfg` is `-s -K cfg`, `-c'code'` and
`--eval=code` carry their code), an interpreter's inline code (`-c`, `-e`, `--eval`, `-p`, a
heredoc or here-string on stdin), a sed script's commands (`w`, `W`, `s///w` write a file; `e`
and `s///e` run one), an awk program's output redirections, pipes and `system()` (from an awk
lexer: continuations, regex literals, parentheses), inline code's read, write and exec calls, and
git's subcommand after its global options, and the options of `tar`, `rg`, `sort`, `zip`, `less`
and `more` that run another program (`localProgramReach`) or write their value (`optionWrites`).
The guard has no reader of its own for these; `test/shell-analysis/guard-program-agreement.test.mjs` checks that
the guard and the destination check classify a corpus of such commands identically.
Program-specific grammars decide what an option takes:
Perl's `-l[octal]` and `-0[octal]` go on with the cluster, GNU long options may be abbreviated. For a command that names a protected path:

- **Both modes:** a command that clearly writes, deletes or executes against it is denied (rm,
  mv, `sed -i`, tee, `>` redirection, chmod, an option that runs a program (`rg --pre`, `tar
--to-command` or `-I`, `sort --compress-program`, `zip -TT`, `less +!cmd`, in any spelling) or
  writes its value (`sort -o`, `tar -cf`), `git rm`/`mv`/`checkout`/`restore`/`apply`/`clean`
  after any global options (`git -C /tmp rm …`), `find -exec`, a shell
  given the file as its script, a sed `w`/`e` or an awk redirection, pipe or `system()` whose
  target resolves to it, inline interpreter code whose write, delete or command call names it, and
  the same under launchers and in `bash -c`). Reading ZeroH's own state (vault, keys) is denied
  too.
- **Pass (default):** reads run, including inline code whose calls only read the file
  (`readCode` reads Python, JavaScript, Perl, Ruby, PHP and Lua calls, with strings and comments
  set aside). A command that names a protected path but whose effect can't be read (a sed or awk
  program ZeroH can't see or parse, a redirection to an expression, code that computes the file,
  the mode or the call) runs with the "not protected (script or interpreter)" line; a command that
  can't be parsed runs and is recorded as `unparseable`.
- **Block:** only `cat`, `head`, `tail`, `wc`, `ls`, `stat` and `jq`, each with an option
  allowlist, and no launcher, inline code or writing redirect.

The management CLI (`zeroh-disclosure proxy off` and the rest) is refused by the CLI itself without
user authority (see [Threat model](#threat-model)); the guard's own check of those commands is only
an early, friendlier message.

## Status line

`lib/statusline.js` renders one line for Claude Code's `statusLine` command: 🟢 protected, 🟡
protected in part or 🔴 not protecting, each with a reason and a fix; the session's `masked` and
`sent` counts, unmask grants and an OSC 8 link (closed with BEL) to `receipt.html`. It answers on
every Claude Code update, so it loads Node built-ins only (its copies of the path helpers are
tested against the originals), makes no network call and never asks the proxy or the vault. It
reads:

- `<ZEROH_HOME>/projects/<project>/sessions/<id>/status.json`, kept through
  `packages/zeroh-disclosure-core/session-status.js` (atomic write under a short lock, never throws, counts and states only;
  the schema only grows and carries `writer_version`). SessionStart writes `phase: 'starting'`
  first and the proxy state at the end; UserPromptSubmit the turn and whether the proxy masks it;
  `recordUnchecked` the passes of the turn; Stop the masked count. The hook loader
  (`hooks/run.js`) records every run per hook (`hooks.<name>.ok_at` / `failed_at`: a failure is
  cleared only by the same hook succeeding) and touches `hooks.alive`;
- the transcript's time (`transcript_path`) against `hooks.alive`: 30 seconds apart means the
  hooks stopped; no status 20 seconds into the session (`cost.total_duration_ms`) means they never
  ran;
- `<ZEROH_HOME>/proxy/daemon.pid`, written by the proxy daemon, checked with `kill(pid, 0)`;
- the project's grant store (shown without checking its signature: a forged grant could only
  show an unmask that isn't there);
- the `proxy off` record, the uninstall tombstone (`<ZEROH_HOME>/uninstalled`, a regular file
  owned by the user; before rc.2 it lived in the shared temporary folder, where anyone could plant
  it) and `enabledPlugins` in the user, project, local and managed settings.

**The entry** (`lib/statusline-settings.js`) is
`{"type":"command","command":"node -e \"…\"","padding":0,"refreshInterval":10}`.
`${CLAUDE_PLUGIN_ROOT}` is not expanded in `statusLine` and the plugin's cache folder changes with
each version, so the command is a minimal resolver: it runs `lib/statusline.js` only from a root
Claude Code lists as an `installPath` of `zeroh-disclosure@…` in `installed_plugins.json` or one
under `<CLAUDE_CODE_PLUGIN_CACHE_DIR or <config>/plugins/cache>/<marketplace>/zeroh-disclosure/`,
preferring the root SessionStart recorded for this config dir in `<ZEROH_HOME>/plugin-root.json`;
any other root only with `ZEROH_STATUSLINE_DEV=1`. With none it prints
`🛡️ ZeroH · 🔴 not installed · remove it with /statusline` (nothing as a segment). The script has
no `$`, backquote, double quote or bare backslash, so Bash, Git Bash and both PowerShells pass it to
node unchanged. `segment` as its argument prints ZeroH's part only.

**Who writes it** (`lib/first-run.js`, owner decision D-26): the first prompt ZeroH sees for a
settings file, when that file has no `statusLine` and ZeroH has no recorded choice for it; and the
user's `/zeroh-disclosure:settings statusline on`. It is written at the first prompt, like the proxy
entry, because Claude Code applies a settings change to a running session only once it watches
the file, which it doesn't yet during SessionStart. `<ZEROH_HOME>/statusline.json` records the
choice per settings file (`on`, `off` when the user removed it with `statusline off` or
`/statusline`, `theirs` for a status line of their own) and every file written, so a removal is
never undone and uninstall removes the entry everywhere. A choice is recorded only after the
settings file is written, so a write that fails is tried again at the next prompt. An entry is
ZeroH's only when its whole command is one ZeroH wrote (the resolver, or an older rc.2 form); a
command of the user's own that runs ZeroH's segment inside it (`zeroh=$(… segment); printf …`) is
theirs, and is never replaced or removed. An older form of ZeroH's entry is
rewritten to the current one. SessionStart says when a project or managed settings file shadows
ZeroH's entry with its own. The settings guard treats any model change to a `statusLine`, and to
the `env` keys hooks and the status line run under (`PATH`, `NODE_OPTIONS`, `HOME`,
`CLAUDE_CONFIG_DIR`, …), as weakening ZeroH.

## Evidence contracts

The architecture uses three linked evidence layers:

1. A turn ledger records the sanitised text, findings, replacements, receipt, token-chain link,
   and format disclosure counts.
2. A signed receipt exposes public claims and selectively disclosable details.
3. A session receipt bundle contains receipt records, summary counts, and chain evidence.

[Receipt format](receipt-format.md) documents the contracts. Receipts are signed and verified
locally; verification makes no network call.

## Project root

Sessions, the vault, allow rules and `.zeroh.env` all key on one project root:
`CLAUDE_PROJECT_DIR`, else the hook event's working directory, else the process's working
directory. The CLI, the slash-command scripts and the MCP server resolve it the same way, and the
CLI's `--cwd` overrides it. The allow command suggested in a destination denial passes `--cwd`, so
running it from a subdirectory still writes the rule the hooks read.

Status-line exact-byte restoration keeps only the original settings bytes and a digest of the owned result. The backup is cleared on observation of any different settings bytes, including manual removal, off and uninstall.

### Limits of uncertain block in 1.1.0

Block mode applies to the operations ZeroH checks. Images, scanned PDFs and non-text image
blocks still pass unmasked with an unknown-format notice. During a proxy request, a vault that
opens but cannot be saved leaves already saved values masked and sends new values unmasked;
Stop reports them. Node older than 20 steps aside in both modes, with one SessionStart warning.
These three cases do not gain protection from block mode. A Node 26 V8 crash on Windows can
also lose an event before any check or notice; use Node 22 LTS there.

Unparseable commands without a known secret, restored token or protected path run unchecked
without a notice in both modes. With an unreadable project `.zeroh.env`, PreToolUse can stop
only when the user's readable settings establish block mode; prompt and output hooks continue
with defaults, and a block setting confined to the unreadable file is lost.

If this session is still pointed at a dead ZeroH proxy and it cannot be restarted in the
three-second prompt budget, the prompt stops in either mode: that request would fail. This
also applies after proxy off when the session still points at an unavailable proxy. A session
not routed through the proxy instead follows the typed-secret pass/block rule.

### Environment routing release check

The release plan calls the environment-routing work B1. It means only Anthropic's default
process-environment URL is routed; session routing uses the session-id header and route files,
and the upstream comes from the saved settings original. It is unrelated to the older LP-B1
network-startup test label. The [Dots release notes](../CHANGELOG.md#dots) state the verified
headless routing results and the pending AF2 settings change.
