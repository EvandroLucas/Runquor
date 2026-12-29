import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { ignoredProjectDirectory, relevantFile } from './project-files'

export interface Fingerprint { content: string; version: string; modifiedAt: number }
export const fileKey = (file: string) => path.resolve(file).toLowerCase()
const version = (info: { mtimeMs: number; ctimeMs: number; size: number }) => `${info.mtimeMs}:${info.ctimeMs}:${info.size}`

export async function fingerprint(file: string, previous?: Fingerprint): Promise<Fingerprint | undefined> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const before = await stat(file)
      if (!before.isFile()) return
      if (previous?.version === version(before)) return previous
      const hash = createHash('sha256')
      // Stream assets too: snapshotting a large file must not load it all into RAM.
      for await (const chunk of createReadStream(file)) hash.update(chunk)
      const after = await stat(file)
      if (version(before) !== version(after)) continue
      return { content: hash.digest('hex'), version: version(after), modifiedAt: Math.max(after.mtimeMs, after.ctimeMs) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { content: 'deleted', version: 'deleted', modifiedAt: 0 }
      return
    }
  }
}

async function gitFiles(root: string): Promise<string[] | undefined> {
  return new Promise(resolve => {
    const child = spawn('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let size = 0
    const timer = setTimeout(() => child.kill(), 5000)
    child.stdout.on('data', (chunk: Buffer) => { size += chunk.length; if (size > 32 * 1024 * 1024) child.kill(); else chunks.push(chunk) })
    child.once('error', () => { clearTimeout(timer); resolve(undefined) })
    child.once('close', code => { clearTimeout(timer); resolve(code === 0 ? Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean).map(file => path.resolve(root, file)) : undefined) })
  })
}

async function walk(root: string, directory = root): Promise<string[]> {
  const files: string[] = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) { if (!ignoredProjectDirectory(entry.name)) files.push(...await walk(root, file)) }
    else if ((entry.isFile() || entry.isSymbolicLink()) && relevantFile(root, file)) files.push(file)
  }
  return files
}

export async function snapshotProject(root: string): Promise<Map<string, Fingerprint>> {
  const files = [...new Set((await gitFiles(root) ?? await walk(root)).filter(file => relevantFile(root, file)))]
  const snapshot = new Map<string, Fingerprint>()
  let next = 0
  await Promise.all(Array.from({ length: Math.min(8, files.length) }, async () => {
    while (next < files.length) {
      const file = files[next++]!
      const current = await fingerprint(file)
      if (current) snapshot.set(fileKey(file), current)
    }
  }))
  return snapshot
}
