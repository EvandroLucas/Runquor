import { build } from 'esbuild'
import { cp, mkdir, copyFile, rm, readFile, writeFile, readdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
function run(command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', windowsHide: true })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
run(process.execPath, ['node_modules/vue-tsc/bin/vue-tsc.js', '--noEmit'])
run(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'vscode/tsconfig.json'])
run(process.execPath, ['node_modules/vite/bin/vite.js', 'build'])
run('cargo', ['build', '--manifest-path', 'src-tauri/Cargo.toml', '--locked', '--release', '--bin', 'runquor-engine'])
await mkdir(path.join(root, 'vscode/bin'), { recursive: true })
await mkdir(path.join(root, 'vscode/dist'), { recursive: true })
await copyFile(path.join(root, 'LICENSE'), path.join(root, 'vscode/LICENSE'))
await copyFile(path.join(root, 'src-tauri/target/release/runquor-engine.exe'), path.join(root, 'vscode/bin/runquor-engine.exe'))
const webviewDist = path.resolve(root, 'vscode/dist/webview')
if (path.relative(root, webviewDist) !== path.join('vscode', 'dist', 'webview')) throw new Error('Diretório de build inválido.')
await rm(webviewDist, { recursive: true, force: true })
await cp(path.join(root, 'dist'), webviewDist, { recursive: true, force: true })
await copyFile(path.join(root, 'src-tauri/icons/128x128.png'), path.join(root, 'vscode/media/icon.png'))
const extensionBundle = await build({ entryPoints: [path.join(root, 'vscode/src/extension.ts')], outfile: path.join(root, 'vscode/dist/extension.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', external: ['vscode'], sourcemap: false, minify: false, metafile: true })
const mcpBundle = await build({ entryPoints: [path.join(root, 'vscode/src/mcp-client.ts')], outfile: path.join(root, 'vscode/dist/mcp.cjs'), bundle: true, platform: 'node', format: 'cjs', target: 'node20', sourcemap: false, minify: true, metafile: true })
const packages = new Set()
for (const input of [...Object.keys(extensionBundle.metafile.inputs), ...Object.keys(mcpBundle.metafile.inputs)]) {
  const pieces = input.replaceAll('\\', '/').split('/'); const index = pieces.lastIndexOf('node_modules')
  if (index >= 0) packages.add(path.resolve(root, ...pieces.slice(0, index + (pieces[index + 1].startsWith('@') ? 3 : 2))))
}
const notices = []
const metadataResult = spawnSync('cargo', ['metadata', '--locked', '--manifest-path', 'src-tauri/Cargo.toml', '--format-version', '1'], { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 })
if (metadataResult.error || metadataResult.status !== 0) throw metadataResult.error || new Error(metadataResult.stderr)
const rustPackages = JSON.parse(metadataResult.stdout).packages.filter(pkg => pkg.source)
for (const pkg of rustPackages.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))) {
  const directory = path.dirname(pkg.manifest_path)
  const files = (await readdir(directory)).filter(name => /^(license|licence|copying|notice)(?:[-_.].*)?$/i.test(name))
  if (pkg.license_file && !files.includes(pkg.license_file)) files.push(pkg.license_file)
  const texts = []
  for (const file of files) {
    try { texts.push(await readFile(path.join(directory, file), 'utf8')) }
    catch (error) { if (error.code !== 'EISDIR') throw error }
  }
  notices.push(`${pkg.name} ${pkg.version}\nLicense: ${pkg.license || 'See upstream license'}\nSource: ${pkg.repository || `https://crates.io/crates/${pkg.name}/${pkg.version}`}\n${texts.join('\n')}`)
}
for (const directory of [...packages].sort()) {
  const info = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'))
  const licenses = (await readdir(directory)).filter(file => /^(license|licence|copying)(\..*)?$/i.test(file))
  notices.push(`${info.name} ${info.version}\nLicense: ${info.license || 'See package license'}\n${(await Promise.all(licenses.map(file => readFile(path.join(directory, file), 'utf8')))).join('\n')}`)
}
await writeFile(path.join(root, 'vscode/dist/THIRD-PARTY-NOTICES.txt'), notices.join('\n\n----------------------------------------\n\n'))
console.log('Extensão compilada em vscode/.')
