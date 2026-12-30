# Runquor

Run, restart and monitor local Java, Kotlin and Vue projects from Windows or a dedicated VS Code sidebar.

[English](README.md) · [Português (Brasil)](docs/pt-BR/README.md) · [Español](docs/es/README.md) · [Français](docs/fr/README.md) · [Deutsch](docs/de/README.md)

[Download the latest release](https://github.com/EvandroLucas/Runquor/releases/latest) · [Report a bug](https://github.com/EvandroLucas/Runquor/issues/new/choose) · [Build from source](CONTRIBUTING.md)

![Runquor project cards with readiness, console and Git actions](docs/images/runquor.png)

## Install

Runquor currently targets **Windows x64**. Its interface is in **Brazilian Portuguese**; documentation and the desktop installer are available in the five languages above.

| Choose | Release asset | Requirements |
| --- | --- | --- |
| VS Code extension | `runquor-0.16.1-win32-x64.vsix` | VS Code 1.106+ on Windows x64 |
| Standalone desktop | `Runquor_0.16.1_x64-setup.exe` | Windows x64 with Microsoft Edge WebView2 |

The extension includes its Rust engine; **you do not need the desktop app**. Projects still need their normal runtimes and dependencies: a JDK for Java/Kotlin, Node.js and a package manager for Vue, and Git for Git actions. Runquor does not install project dependencies.

### VS Code

1. Download the `.vsix` asset from Releases, rather than the source archive.
2. Press `Ctrl+Shift+P` and run **Extensions: Install from VSIX…**. Select the file.
3. Reload if prompted. Click the Runquor icon in the editor title bar or run **Runquor: Abrir fixo à direita** to open the dedicated right sidebar.
4. **Expandir painel** opens a larger editor panel.

Alternatively: `code --install-extension .\runquor-0.16.1-win32-x64.vsix`.

### Desktop

1. Download and run `Runquor_0.16.1_x64-setup.exe`.
2. Choose your installer language and complete setup. Installation is for the current Windows user.
3. Open Runquor from the Start menu. WebView2 may need installation if absent.

The executable is not Authenticode-signed. Windows may display an unknown-publisher warning; check the source, release URL and SHA-256 checksums before deciding whether to run it. Checksums verify integrity, not publisher identity.

## Use

1. **Adicionar projeto** (Add project): choose a folder, review the suggested command and save. Customize it through `⋮ → Editar projeto`.
2. **Executar** (Run): start the project. The card shows **Iniciando** (Starting), then **Pronto** (Ready) when a readiness marker appears.
3. **Console**: inspect output; adjust font size, collapse entries, wrap lines and hide metadata.
4. **Reiniciar** (Restart): stop and start again. **Encerrar** (Stop): stop the process and its descendants.

Multiple projects can run together. **Novo grupo** creates a tab; use **Adicionar pasta** or **Adicionar existentes** within it. The project editor also supports a profile image.

The VS Code extension remembers the selected group **per folder/workspace**, including **Todos os projetos** (All projects). Reopening the folder restores its own selection; switching between the sidebar and editor panel preserves it. If that group is removed, the view falls back to All projects.

Running projects show a **clickable URL** that opens in your default browser. Runquor detects Vue/Vite addresses and Spring Boot's bound port, HTTPS and context path from logs. Use **URL do projeto (opcional)** in the editor for an explicit address, such as Swagger. Runtime URLs are cleared when the execution stops or restarts; the URL is also available through MCP listings.

### Readiness and hot reload

Spring Boot readiness follows `Started … in … seconds (process running for …)`. Vite, Vue CLI and Nuxt have recognized markers. Any app can print `RUNQUOR_READY`, or use a custom **Marcador de prontidão**. This is a startup log signal, not continuous health monitoring. Without a recognized marker the card remains **Iniciando**.

In VS Code, Vue/Vite uses native HMR. Spring DevTools can use compilation on save; custom reload commands and restart-on-save are configurable. File-change indicators respect Git ignore rules and distinguish reloadable changes from changes requiring a restart. [Advanced extension guide, in Portuguese](vscode/README.md).

### Formatting, tests and notifications

- **Formatar**: detected Spotless, ktlint/Detekt or Vue/Node formatting scripts. Hover to see the tools, or customize the command in the editor. Formatting modifies files according to that command.
- **Testar**: Maven/Gradle tests or an existing Vue/Node test script, with its own console, result and cancellation. Vue supports tests when a suite is configured; Runquor does not create tests.
- **Bell**: Windows readiness/error notifications requesting the notification sound. Windows settings and Do Not Disturb can suppress notifications or sound.
- `⋮ → Avançado`: configure a literal substring for known errors. Matching errors and their stack traces become orange and do not trigger error notifications.

### Commit and push

Use **Commit** or **Push** on a card. For a batch, click **Selecionar projetos**, check cards and use the selection bar.

Review files, branch, remote and destination. Select files, enter a message and optionally enable **Fazer push após o commit**. New files start unchecked. Each checked file's **entire current content** is committed, including unstaged changes. Unselected staged files remain staged. Projects sharing a repository are grouped. Push sends the branch's commits, including previous commits, without force push. Results are per repository; a failed push does not undo a successful commit. Configure Git identity/authentication beforehand; repository hooks remain active.

### Claude Code / Codex through MCP

The 0.16.1 MCP has nine tools: start/restart/stop applications, run/cancel tests, run/cancel formatting, list projects and read logs. After updating the VSIX, reload VS Code and reconnect the agent’s MCP session to refresh its tool list. Long tasks can return immediately and be monitored or cancelled independently.

The **VS Code extension** offers local MCP tools to list projects, restart/stop owned executions and read logs. Run **Runquor: Configurar MCP (Claude/Codex)**, choose your client and execute the copied setup command once. Requires Node.js 20+ on PATH. Example: “Restart my API through Runquor and check whether it becomes ready.” The standalone desktop does not expose MCP. [Detailed MCP guide](vscode/MCP.md).

## Update and uninstall

Stop active projects before updating or reloading VS Code. Install the newer VSIX or desktop installer. Desktop and extension keep separate registries; **Runquor: Importar cadastros do aplicativo** copies registrations without adopting running processes.

Hiding/closing a VS Code view keeps executions running. Closing/reloading its VS Code window stops the processes it started. Closing the desktop stops its owned executions. Runquor does not adopt servers started in unrelated terminals. Removing a registration preserves its project folder.

Uninstall the extension from VS Code's Extensions view. Uninstall the desktop through **Windows Settings → Apps → Installed apps → Runquor**. Uninstalling Runquor does not delete your source projects.

## Troubleshooting

| Problem | Check |
| --- | --- |
| Command not found | Install the required JDK/Node/package manager and restart Runquor or VS Code to refresh PATH. |
| Vue does not start | Install project dependencies and verify the configured script. |
| Card stays **Iniciando** | Inspect the console and configure the correct readiness marker. |
| Push fails | Check remote, credentials, hooks and branch divergence in Git output. No automatic force push or rebase. |
| Execution refused in VS Code | Trust the workspace only if you trust its code and commands. |
| No notification/sound | Enable the bell and check Windows notification/Do Not Disturb settings. |

[Contributing and builds](CONTRIBUTING.md) · [Releasing](docs/RELEASING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md).

Runquor is available under the [MIT License](LICENSE). Third-party components retain their own licenses; dependency notices accompany the release.
