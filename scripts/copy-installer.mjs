import { readFile, mkdir, copyFile } from 'node:fs/promises'
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const name = `Runquor_${version}_x64-setup.exe`
await mkdir(new URL('../artifacts/', import.meta.url), { recursive: true })
await copyFile(new URL(`../src-tauri/target/release/bundle/nsis/${name}`, import.meta.url), new URL(`../artifacts/${name}`, import.meta.url))
console.log(`artifacts/${name}`)
