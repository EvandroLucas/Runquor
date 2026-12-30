# Development

[English user guide](README.md) · [Guia em português](docs/pt-BR/README.md)

Runquor currently builds and runs on **Windows x64**. Its Rust engine uses Windows process ownership and Job Objects; macOS/Linux are not supported targets.

## Prerequisites

- Node.js **24 LTS**, npm and Git on PATH.
- Rust stable with the `x86_64-pc-windows-msvc` toolchain, `rustfmt` and `clippy`.
- Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK.
- Microsoft Edge WebView2 for the desktop app.
- VS Code 1.106+ for local Extension Host integration tests.

See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows). Project runtimes such as Java are independent of Runquor's own build tools.

## Build and run

```powershell
npm ci
npm run tauri -- dev
```

For the extension:

```powershell
npm run build:extension
```

Open `vscode/` in VS Code and use its **Runquor Extension** F5 launch configuration. The extension includes a compiled Rust helper. Close test Extension Hosts before rebuilding that helper, because Windows may lock the executable.

## Verification

```powershell
npm run check:release
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml --all-targets --locked
npm run build:extension
npx playwright install chromium
npm run test:ui
npm run test:extension
```

The UI tests use bundled Chromium in CI and installed Google Chrome locally. Set `RUNQUOR_BROWSER=chromium` to use bundled Chromium locally. Extension tests use a temporary VS Code profile and temporary projects. If VS Code is not installed, CI downloads a test copy. Set `RUNQUOR_VSCODE_EXECUTABLE` to use another installation.

GUI tests run on an isolated Windows desktop through `scripts/run-hidden-tests.ps1`; they do not switch desktops or show windows on the user's screen. Use the npm test commands rather than launching GUI test scripts directly. The wrapper owns the process tree through a kill-on-close Job Object. Workspace persistence is tested in normal editor instances because VS Code intentionally uses in-memory storage under `extensionTestsPath`.

The isolated native smoke test stops its registered fixtures before closing the window and does not invoke modal confirmation dialogs. Process-tree cleanup is covered by engine and Extension Host integration tests; interaction with native confirmation dialogs is outside this unattended smoke test.

`npm run test:native` builds an isolated desktop identity (`com.runquor.validation`) and exercises a real WebView2 instance on the private test desktop. It requires Windows desktop APIs and is intended for local validation. It does not use the production project registry. Some tests launch and terminate their own temporary child processes; they must never target a contributor's applications.

## Packages

```powershell
npm run package:extension
python scripts/verify-vsix.py
npm run bundle
npm run prepare:release
```

The release staging directory contains the installer, extension, translated documentation ZIP, dependency notices, checksums and release manifest. Build outputs and personal project registries are ignored by Git. See [Releasing](docs/RELEASING.md).

## Changes and translations

Keep changes focused and preserve process ownership, readiness detection, workspace trust and cleanup behavior. Add meaningful regression coverage for behavior changes. Do not start or stop real user projects in tests.

User documentation lives in `README.md` (English) and `docs/{pt-BR,es,fr,de}/README.md`. Keep installation, command labels and limitations consistent across languages. Command labels intentionally match the current Portuguese interface; adding translated documentation does not translate the application itself.

Open a pull request with the problem, resulting behavior and validation. Do not include tokens, `.env` files, project registries, private logs or screenshots of personal projects. Follow [SECURITY.md](SECURITY.md) for suspected vulnerabilities.
