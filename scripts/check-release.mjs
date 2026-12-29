import { readFile, access } from 'node:fs/promises'
import path from 'node:path'

const read = file => readFile(file, 'utf8')
const json = async file => JSON.parse(await read(file))
const version = (await json('package.json')).version
const license = (await json('package.json')).license
if (license !== 'MIT' || (await json('vscode/package.json')).license !== license || !(await read('src-tauri/Cargo.toml')).includes('license = "MIT"')) throw new Error('MIT license metadata is inconsistent')
const licenseText = (await read('LICENSE')).replaceAll('\r\n', '\n')
if (!licenseText.startsWith('MIT License\n') || (await read('vscode/LICENSE')).replaceAll('\r\n', '\n') !== licenseText) throw new Error('License files are inconsistent')
const same = (actual, file) => { if (actual !== version) throw new Error(`Version mismatch: ${file} (${actual} vs ${version})`) }
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable semver version')
same((await json('vscode/package.json')).version, 'vscode/package.json')
same((await json('src-tauri/tauri.conf.json')).version, 'tauri.conf.json')
const lock = await json('package-lock.json')
same(lock.version, 'package-lock.json'); same(lock.packages[''].version, 'package-lock packages root')
same((await read('src-tauri/Cargo.toml')).match(/^version = "([^"]+)"/m)?.[1], 'Cargo.toml')
same((await read('src-tauri/Cargo.lock')).match(/name = "runquor"\r?\nversion = "([^"]+)"/)?.[1], 'Cargo.lock')
const platform = await read('src/platform.ts')
if (!platform.includes(`|| '${version}' : '${version}'`)) throw new Error('Platform version display is stale')
if (process.env.RELEASE_TAG && process.env.RELEASE_TAG !== `v${version}`) throw new Error('Release tag does not match package versions')
const docs = ['README.md', 'docs/pt-BR/README.md', 'docs/es/README.md', 'docs/fr/README.md', 'docs/de/README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'CHANGELOG.md', 'docs/RELEASING.md', `docs/releases/v${version}.md`]
for (const file of docs) {
  const source = await read(file)
  for (const match of source.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const target = match[1].split('#')[0]
    if (!target || /^[a-z]+:/i.test(target)) continue
    await access(path.resolve(path.dirname(file), decodeURIComponent(target)))
  }
  if (file.endsWith('README.md') && (!source.includes(`runquor-${version}-win32-x64.vsix`) || !source.includes(`Runquor_${version}_x64-setup.exe`))) throw new Error(`Outdated download names: ${file}`)
}
console.log(`Release ${version}: package versions, tag and multilingual documentation links verified.`)
