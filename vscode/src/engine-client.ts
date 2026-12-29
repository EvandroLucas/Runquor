import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

export class EngineClient {
  private child?: ChildProcessWithoutNullStreams
  private sequence = 0
  private stopping = false
  private closing?: Promise<void>
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>()
  constructor(private executable: string, private registry: string, private log: (text: string) => void) {}
  private async ensureStarted() {
    if (this.stopping) throw new Error('O Runquor está encerrando.')
    if (this.child) return
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Esta versão do Runquor requer Windows x64 no host da extensão.')
    await mkdir(path.dirname(this.registry), { recursive: true })
    // Another request may have completed the same asynchronous directory creation.
    if (this.child) return
    const child = spawn(this.executable, [this.registry, String(process.pid), process.execPath], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    const fail = (error: Error) => {
      if (this.child === child) this.child = undefined
      for (const request of this.pending.values()) { clearTimeout(request.timer); request.reject(error) }
      this.pending.clear()
    }
    child.once('error', fail)
    child.once('exit', code => fail(new Error(`O motor do Runquor foi encerrado (${code ?? 'sinal'}).`)))
    child.stderr.on('data', chunk => this.log(chunk.toString()))
    createInterface({ input: child.stdout }).on('line', line => {
      try {
        const message = JSON.parse(line)
        const request = this.pending.get(message.id)
        if (!request) return
        this.pending.delete(message.id); clearTimeout(request.timer)
        if (message.error) request.reject(new Error(message.error))
        else request.resolve(message.result)
      } catch (error) { this.log(`Resposta inválida do motor: ${String(error)}`) }
    })
  }
  async request<T = any>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.ensureStarted()
    return new Promise<T>((resolve, reject) => {
      const id = ++this.sequence
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error('O motor do Runquor não respondeu.')); }, 30_000)
      this.pending.set(id, { resolve, reject, timer })
      this.child!.stdin.write(JSON.stringify({ id, command, args }) + '\n', error => {
        if (error) { this.pending.delete(id); clearTimeout(timer); reject(error) }
      })
    })
  }
  close(): Promise<void> {
    if (!this.closing) this.closing = this.shutdown()
    return this.closing
  }
  private async shutdown() {
    const child = this.child
    if (child) {
      const timeout = setTimeout(() => child.kill(), 3000)
      try { await this.request('shutdown') } catch (error) { this.log(String(error)) }
      finally { this.stopping = true; child.stdin.end(); clearTimeout(timeout); if (child.exitCode === null) child.kill() }
    } else this.stopping = true
  }
}
