import { runTests, downloadAndUnzipVSCode } from '@vscode/test-electron'
import { mkdtemp, mkdir, rm, access, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

if (process.env.RUNQUOR_HIDDEN_TESTS !== '1') throw new Error('Run the Extension Host tests through scripts/run-hidden-tests.ps1 to keep windows isolated.')

const root = await mkdtemp(path.join(tmpdir(), 'Runquor VSCode '))
const workspace = path.join(root, 'workspace')
await mkdir(workspace)
await mkdir(path.join(root, 'profile', 'User'), { recursive: true })
await writeFile(path.join(root, 'profile', 'User', 'settings.json'), JSON.stringify({ 'window.confirmBeforeClose': 'never' }))
let executable = process.env.RUNQUOR_VSCODE_EXECUTABLE || path.join(process.env.LOCALAPPDATA || '', 'Programs/Microsoft VS Code/Code.exe')
try { await access(executable) } catch(error) {
  if (process.env.RUNQUOR_VSCODE_EXECUTABLE || !process.env.CI) throw error
  executable = await downloadAndUnzipVSCode('stable')
}
// Codex/VS Code CLI shells may inherit this; Electron must launch as an editor.
delete process.env.ELECTRON_RUN_AS_NODE
delete process.env.VSCODE_IPC_HOOK_CLI
try {
  await runTests({
    vscodeExecutablePath: executable,
    extensionDevelopmentPath: path.resolve('vscode'),
    extensionTestsPath: path.resolve('vscode/tests/integration.cjs'),
    extensionTestsEnv: { RUNQUOR_TEST_ROOT: root, RUNQUOR_TEST_NODE: process.execPath },
    launchArgs: [workspace, '--user-data-dir', path.join(root, 'profile'), '--extensions-dir', path.join(root, 'extensions'), '--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-gpu', '--no-sandbox', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
  })
} finally {
  // Exact directory returned by mkdtemp above; never the user's VS Code profile.
  await new Promise(resolve => setTimeout(resolve, 1200))
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}
