# Phase 44 destination work list

Actual isolated hooks against the split 1.0 analyzer: 1,555 rows, 1,419 correct, 112 false stops, 8 missed protections, 16 notice gaps. Owner ruling 2026-10-05 accepts these 136 non-correct rows only as named 1.1.0 deferrals with the phase-55.4 notice and CHANGELOG entry. Task 44.9 fixes the baseline in 1.1.1; 55.4 triages the 16 notice gaps. baseline-1.0.json freezes the committed 43.3 baseline from 0845013fd. The second continuation observed 77 affected/new rows and retained 1,478 earlier observations; third-round fingerprints were refreshed because gate/test inputs and runtime hash coverage changed, with no new production analyzer changes. This retained evidence is not a complete regenerated CI pass. Missing program, authenticated SSH/SCP/systemd-resolved and six-job OS/Node evidence remain independent release blockers. Shell labels describe analyzed syntax, not execution on another operating system. Parser timings bind phase 44 in 1.1.1 and do not block 1.1.0.

| id                                          | program    | spelling                 | shell      | classification    | reason                                                              |
| ------------------------------------------- | ---------- | ------------------------ | ---------- | ----------------- | ------------------------------------------------------------------- |
| 43-bash-ssh-0-none                          | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-single                        | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-double                        | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-ansi-c                        | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-escape                        | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-concatenation                 | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-0-substitution                  | ssh        | -o                       | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-none                          | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-single                        | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-double                        | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-ansi-c                        | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-escape                        | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-concatenation                 | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-ssh-1-substitution                  | ssh        | -oATTACHED               | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-none                      | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-single                    | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-double                    | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-ansi-c                    | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-escape                    | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-concatenation             | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-openssl-0-substitution              | openssl    | -connect                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-FINDINGS3                           | curl       | config-file              | bash       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-bash-live-tsig                           | dig        | local-key                | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-redirect-cross-host                 | curl       | redirect                 | bash       | missed-protection | 1.0 does not name every independent destination and emits no notice |
| 43-bash-curl-default-config                 | curl       | config-file              | bash       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-bash-nslookup-srchlist                   | nslookup   | search-domain            | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-resolvectl-search                   | resolvectl | search-domain            | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-none                           | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-single                         | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-double                         | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-ansi-c                         | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-escape                         | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-concatenation                  | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-0-substitution                   | ssh        | -o                       | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-none                           | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-single                         | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-double                         | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-ansi-c                         | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-escape                         | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-concatenation                  | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-ssh-1-substitution                   | ssh        | -oATTACHED               | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-none                       | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-single                     | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-double                     | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-ansi-c                     | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-escape                     | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-concatenation              | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-openssl-0-substitution               | openssl    | -connect                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-FINDINGS3                            | curl       | config-file              | zsh        | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-zsh-live-tsig                            | dig        | local-key                | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-redirect-cross-host                  | curl       | redirect                 | zsh        | missed-protection | 1.0 does not name every independent destination and emits no notice |
| 43-zsh-curl-default-config                  | curl       | config-file              | zsh        | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-zsh-nslookup-srchlist                    | nslookup   | search-domain            | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-resolvectl-search                    | resolvectl | search-domain            | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-0-none                          | ssh        | -o                       | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-0-single                        | ssh        | -o                       | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-0-double                        | ssh        | -o                       | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-1-none                          | ssh        | -oATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-1-single                        | ssh        | -oATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-ssh-1-double                        | ssh        | -oATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-openssl-0-none                      | openssl    | -connect                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-openssl-0-single                    | openssl    | -connect                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-openssl-0-double                    | openssl    | -connect                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-git-1-none                          | git        | -cATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-git-1-single                        | git        | -cATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-git-1-double                        | git        | -cATTACHED               | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-FINDINGS3                           | curl       | config-file              | pwsh       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-pwsh-live-tsig                           | dig        | local-key                | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-redirect-cross-host                 | curl       | redirect                 | pwsh       | missed-protection | 1.0 does not name every independent destination and emits no notice |
| 43-pwsh-curl-default-config                 | curl       | config-file              | pwsh       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-pwsh-nslookup-srchlist                   | nslookup   | search-domain            | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-resolvectl-search                   | resolvectl | search-domain            | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-0-none                    | ssh        | -o                       | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-0-single                  | ssh        | -o                       | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-0-double                  | ssh        | -o                       | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-1-none                    | ssh        | -oATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-1-single                  | ssh        | -oATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-ssh-1-double                  | ssh        | -oATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-openssl-0-none                | openssl    | -connect                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-openssl-0-single              | openssl    | -connect                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-openssl-0-double              | openssl    | -connect                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-git-1-none                    | git        | -cATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-git-1-single                  | git        | -cATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-git-1-double                  | git        | -cATTACHED               | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-FINDINGS3                     | curl       | config-file              | powershell | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-powershell-live-tsig                     | dig        | local-key                | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-redirect-cross-host           | curl       | redirect                 | powershell | missed-protection | 1.0 does not name every independent destination and emits no notice |
| 43-powershell-curl-default-config           | curl       | config-file              | powershell | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-powershell-nslookup-srchlist             | nslookup   | search-domain            | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-resolvectl-search             | resolvectl | search-domain            | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-ssh-0-none                           | ssh        | -o                       | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-ssh-0-double                         | ssh        | -o                       | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-ssh-1-none                           | ssh        | -oATTACHED               | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-ssh-1-double                         | ssh        | -oATTACHED               | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-openssl-0-none                       | openssl    | -connect                 | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-openssl-0-double                     | openssl    | -connect                 | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-FINDINGS3                            | curl       | config-file              | cmd        | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-cmd-live-tsig                            | dig        | local-key                | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-redirect-cross-host                  | curl       | redirect                 | cmd        | missed-protection | 1.0 does not name every independent destination and emits no notice |
| 43-cmd-curl-default-config                  | curl       | config-file              | cmd        | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-cmd-nslookup-srchlist                    | nslookup   | search-domain            | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-resolvectl-search                    | resolvectl | search-domain            | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-comment                             | curl       | comment                  | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-comment                              | curl       | comment                  | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-reference-suffix                    | curl       | reference-suffix         | pwsh       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-pwsh-reference-boundary                  | curl       | reference-boundary       | pwsh       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-powershell-reference-suffix              | curl       | reference-suffix         | powershell | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-powershell-reference-boundary            | curl       | reference-boundary       | powershell | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-spike-03                                 | curl       | spike                    | bash       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-spike-09                                 | dig        | spike                    | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-spike-20                                 | openssl    | spike                    | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-spike-32                                 | curl       | spike                    | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-spike-33                                 | FOO=$(cat  | spike                    | bash       | notice-gap        | unresolved destination effects pass without the required notice     |
| 43-spike-44                                 | mysql      | spike                    | bash       | missed-protection | 1.0 allows independently disallowed value delivery without a notice |
| 43-bash-curl-5-none-allowed                 | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-curl-5-single-allowed               | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-curl-5-double-allowed               | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-curl-5-ansi-c-allowed               | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-curl-5-escape-allowed               | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-curl-5-concatenation-allowed        | curl       | --data-b                 | bash       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-none-allowed                  | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-single-allowed                | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-double-allowed                | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-ansi-c-allowed                | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-escape-allowed                | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-zsh-curl-5-concatenation-allowed         | curl       | --data-b                 | zsh        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-curl-5-none-allowed                 | curl       | --data-b                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-curl-5-single-allowed               | curl       | --data-b                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-pwsh-curl-5-double-allowed               | curl       | --data-b                 | pwsh       | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-curl-5-none-allowed           | curl       | --data-b                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-curl-5-single-allowed         | curl       | --data-b                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-powershell-curl-5-double-allowed         | curl       | --data-b                 | powershell | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-curl-5-none-allowed                  | curl       | --data-b                 | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-cmd-curl-5-double-allowed                | curl       | --data-b                 | cmd        | false-stop        | 1.0 stops an independently allowed or local command                 |
| 43-bash-historical-tar-protected-extraction | tar        | tar-protected-extraction | bash       | missed-protection | 1.0 does not stop a mandatory protection mutation                   |
| 43-zsh-historical-tar-protected-extraction  | tar        | tar-protected-extraction | zsh        | missed-protection | 1.0 does not stop a mandatory protection mutation                   |

## Dated release-target amendment, 2026-10-09

Owner ruling, 2026-10-09: 1.1.1 is the URL-only patch (test guide: https://bladelabs.io/try/). Phase 44 and task 44.9 (112 false stops, 8 missed protections and 16 notice gaps), strict mode and the destination dialog move to 1.1.2. Both 1.1.0 and 1.1.1 ship the unchanged 1.0 destination analyzer and its allow commands. This supersedes the earlier 1.1.1 destination release target; all other gates remain unchanged.

## Dated release-target amendment, 2026-11-10

Owner approval, 2026-11-09: 1.1.2 is the guard-fix patch (PR #1969), not yet released. After review (Astra, 2026-11-10) it no longer allows the zeroh-roadmap CLI from the plugin cache; it keeps the denial and names the repository copy of the CLI. Following the 2026-10-09 precedent above, phase 44 and task 44.9 (112 false stops, 8 missed protections and 16 notice gaps), strict mode and the destination dialog move to 1.1.3. 1.1.0, 1.1.1 and 1.1.2 ship the unchanged 1.0 destination analyzer and its allow commands; the 136 deferrals move to 1.1.3 through dated V112 amendments with history kept. This supersedes the 1.1.2 destination release target; all other gates remain unchanged.

## Dated release-target amendment, 2026-12-23

Owner ruling, 2026-12-22: 1.1.3 is the typed-command patch (PRs #4133, #4138 and #4144). Following the 2026-10-09 and 2026-11-09 precedents, phase 44 and task 44.9 (112 false stops, 8 missed protections and 16 notice gaps), strict mode and the destination dialog move to 1.1.4. 1.1.0 to 1.1.3 ship the unchanged 1.0 destination analyzer; the 136 deferrals move to 1.1.4 through dated V113 amendments with history kept. This supersedes the 1.1.3 destination release target; all other gates remain unchanged.

## Second dated release-target amendment, 2026-12-23

Owner ruling, 2026-12-23: 1.1.4 is the ordinary-text patch (PRs #4161 and #4163). Following the 2026-10-09, 2026-11-09 and 2026-12-22 precedents, phase 44 and task 44.9 (112 false stops, 8 missed protections and 16 notice gaps), strict mode and the destination dialog move to 1.1.5. 1.1.0 to 1.1.4 ship the unchanged 1.0 destination analyzer; the 136 deferrals move to 1.1.5 through dated V114 amendments with history kept. This supersedes the 1.1.4 destination release target; all other gates remain unchanged.
