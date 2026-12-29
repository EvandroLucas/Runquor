# Changelog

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
