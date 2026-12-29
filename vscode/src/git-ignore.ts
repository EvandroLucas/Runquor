import { spawn } from 'node:child_process'
import path from 'node:path'
import { relativeFile } from './project-files'

// Ask Git rather than approximating its rules: nested .gitignore files,
// negations, worktrees and tracked files must have the same meaning as in Git.
export async function gitIgnoredFiles(root: string, files: string[]): Promise<Set<string>> {
  const relative = [...new Set(files.map(file => relativeFile(root, file)).filter((file): file is string => !!file))]
  if (!relative.length) return new Set()
  return new Promise(resolve => {
    const child = spawn('git', ['check-ignore', '-z', '--stdin'], { cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const chunks: Buffer[] = []
    let size = 0
    const timer = setTimeout(() => child.kill(), 3000)
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 4 * 1024 * 1024) child.kill()
      else chunks.push(chunk)
    })
    child.stdin.on('error', () => {}) // Git can exit early outside a repository.
    child.once('error', () => { clearTimeout(timer); resolve(new Set()) })
    child.once('close', code => {
      clearTimeout(timer)
      if (code !== 0) { resolve(new Set()); return }
      resolve(new Set(Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean).map(file => path.resolve(root, file).toLowerCase())))
    })
    // NUL delimiters preserve spaces, non-ASCII names and newlines in paths.
    child.stdin.end(relative.map(file => file.replaceAll('\\', '/')).join('\0') + '\0')
  })
}
