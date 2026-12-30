# Changelog

## 0.16.1 — remember the selected group per workspace

- Save the selected Runquor group in VS Code workspace storage so different folders/workspaces keep separate selections across restarts.
- Restore selection when recreating the sidebar or editor panel, without overwriting it during initialization.
- Synchronize open views in the same workspace, follow renames and fall back to All projects when the selected group is removed.
- Verify persistence with five real VS Code sessions across two temporary folders, plus UI coverage for restoration and view synchronization.
- Run GUI test processes on a private Windows desktop without showing test windows or switching the user's desktop.

## 0.16.0 — complete MCP execution controls

- Clickable project URLs in cards, detected from HTTP(S) log addresses and Spring Boot bound ports/context paths. Normalize wildcard listen hosts, prefer Vue's local address, and clear runtime links on stop/restart.
- Optional URL override in the project editor, browser opening through the native host and URL exposure in MCP listings.

- Nine MCP tools: start/restart/stop applications, run/cancel tests, run/cancel formatting, list projects and read all task consoles.
- Start a stopped project without silently restarting an already running application.
- Run tests and formatters while the application is stopped or running, using configured/detected commands and existing build locks.
- Wait for completion or return immediately; report success, exit codes, cancellation and timeout truthfully. A wait timeout does not cancel the task.
- Route each action and console to the owner of that specific task across VS Code windows.
- Expose test/formatter commands and statuses in project listings and reject unknown or invalid arguments before executing anything.
- Show cancelled formatting explicitly. SDK and real Extension Host tests cover start, task failure, duplicate prevention and descendant cleanup.
- Update the MCP guide and all five user guides, including reconnection instructions for clients that cache tool lists.

## 0.15.0 — first GitHub distribution

Desktop and VS Code packages now share the same version number. Earlier local builds used separate sequences (desktop 0.8.0 and extension 0.14.0).

- Windows desktop installer and VS Code extension with a shared Rust engine.
- Compact project cards, groups, profile images, current Git branch and light/dark themes. VS Code follows host fonts and theme tokens.
- Run, stop and restart Java, Kotlin, Vue and custom projects, with separate startup/readiness states.
- Spring Boot/Vite/Vue CLI/Nuxt readiness detection and custom markers.
- Per-project consoles, collapsible log entries and line-based activity graphs.
- Native HMR, configurable reload/compilation on save and Git-aware change indicators in VS Code.
- Formatting and cancellable test commands with independent results and consoles.
- Optional audible Windows notifications for readiness/errors and advanced known-error filtering.
- Commit and push per project or selected projects, repository deduplication, file review and per-repository results.
- Local MCP for Claude Code/Codex: list, restart, stop and read logs from owned VS Code sessions.
- Installation and usage documentation in English, Brazilian Portuguese, Spanish, French and German.
- Open-source distribution under the MIT License.
- Desktop installer language selection, repeatable release packaging, SHA-256 checksums and GitHub Actions validation/release workflows.

The application interface remains Brazilian Portuguese. Windows x64 is the supported platform; the VSIX is distributed through GitHub Releases, not the Visual Studio Marketplace. Binaries are not Authenticode-signed.
