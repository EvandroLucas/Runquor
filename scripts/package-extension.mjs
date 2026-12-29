import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { mkdir } from 'node:fs/promises'
const version = JSON.parse(await (await import('node:fs/promises')).readFile('vscode/package.json', 'utf8')).version
await mkdir('artifacts', { recursive: true })
const result = spawnSync(process.execPath, [path.resolve('node_modules/@vscode/vsce/vsce'), 'package', '--target', 'win32-x64', '--no-dependencies', '--allow-missing-repository', '--skip-license', '--out', path.resolve(`artifacts/runquor-${version}-win32-x64.vsix`)], { cwd: path.resolve('vscode'), stdio: 'inherit', windowsHide: true })
if (result.error) throw result.error
process.exitCode = result.status || 0
