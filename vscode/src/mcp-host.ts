import { createServer, type Server as HttpServer } from 'node:http'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdir, readFile, writeFile, rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createMcpServer, integer, publicProject, result } from './mcp-protocol'

export interface Endpoint { id: string; label: string; url: string; token: string }
export class McpHost {
  readonly id = randomUUID()
  private token = randomBytes(32).toString('hex')
  private http?: HttpServer
  private file: string
  private closed = false
  private active = new Set<ReturnType<typeof createMcpServer>>()
  endpoint?: Endpoint
  readonly ready: Promise<void>
  readonly clientPath: string
  constructor(private directory: string, private bundle: string, private label: string, private version: string, private invoke: (command: string, args?: Record<string, unknown>) => Promise<any>, private trusted: () => boolean, private changed: () => void) {
    this.file = path.join(directory, 'windows', `${this.id}.json`)
    this.clientPath = path.join(directory, 'client.cjs')
    this.ready = this.start()
  }
  private async start() {
    await mkdir(path.dirname(this.file), { recursive: true })
    const temporary = `${this.clientPath}.${this.id}.tmp`
    await writeFile(temporary, await readFile(this.bundle))
    await rename(temporary, this.clientPath)
    if (this.closed) return
    const http = createServer(async (req, res) => {
      const deny = (status: number, message: string) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: message })) }
      if (req.headers.host !== new URL(this.endpoint!.url).host || req.headers.origin !== undefined) { deny(403, 'Origem não permitida.'); return }
      const supplied = Buffer.from(req.headers.authorization || '')
      const expected = Buffer.from(`Bearer ${this.token}`)
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) { deny(401, 'Credencial inválida.'); return }
      if (req.url !== '/mcp') { deny(404, 'Endpoint não encontrado.'); return }
      if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); deny(405, 'Método não disponível.'); return }
      let server: ReturnType<typeof createMcpServer> | undefined
      try {
        let size = 0; const chunks: Buffer[] = []
        for await (const chunk of req) { size += chunk.length; if (size > 1024 * 1024) { deny(413, 'Requisição muito grande.'); return }; chunks.push(chunk) }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        server = createMcpServer(this.version, (name, args) => this.call(name, args))
        this.active.add(server)
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
        const current = server
        res.on('close', () => { this.active.delete(current); void current.close() })
        await server.connect(transport)
        await transport.handleRequest(req, res, body)
      } catch {
        if (!res.headersSent) deny(400, 'Requisição MCP inválida.')
        else res.end()
        if (server) { this.active.delete(server); await server.close() }
      }
    })
    this.http = http
    await new Promise<void>((resolve, reject) => { http.once('error', reject); http.listen(0, '127.0.0.1', () => { http.off('error', reject); resolve() }) })
    const address = http.address()
    if (!address || typeof address === 'string') throw new Error('Não foi possível abrir o MCP local.')
    this.endpoint = { id: this.id, label: this.label, url: `http://127.0.0.1:${address.port}/mcp`, token: this.token }
    if (this.closed) { http.close(); return }
    const descriptor = `${this.file}.tmp`
    await writeFile(descriptor, JSON.stringify(this.endpoint), { mode: 0o600 })
    await rename(descriptor, this.file)
  }
  private async select(args: Record<string, unknown>) {
    if (args.windowId !== undefined && args.windowId !== this.id) throw new Error('Janela não encontrada.')
    if (typeof args.project !== 'string' || !args.project.trim()) throw new Error('Informe o ID, nome ou caminho do projeto.')
    const query = args.project.trim().toLocaleLowerCase().replaceAll('/', '\\')
    const projects = await this.invoke('list_projects') as any[]
    const matches = projects.filter(p => [p.id, p.name, p.path].some(v => String(v).toLocaleLowerCase().replaceAll('/', '\\') === query))
    if (matches.length !== 1) throw new Error(matches.length ? 'Nome ambíguo. Use o ID ou caminho completo retornado pela listagem.' : 'Projeto não encontrado nesta janela.')
    return matches[0]
  }
  private async call(name: string, args: Record<string, unknown>) {
    if (name === 'runquor_list_projects') return result({ windowId: this.id, window: this.label, projects: (await this.invoke('list_projects') as any[]).map(publicProject) })
    const project = await this.select(args)
    if (name === 'runquor_read_logs') {
      const channel = args.channel ?? 'app'
      if (!['app', 'maintenance', 'reload', 'tests'].includes(String(channel))) throw new Error('Canal inválido.')
      const limit = integer(args.limit, 80, 1, 200)
      const logs = await this.invoke('read_logs', { id: project.id, after: 0, channel }) as any[]
      return result({ windowId: this.id, project: publicProject(project), channel, lines: logs.slice(-limit) })
    }
    if (!this.trusted()) throw new Error('Confie nesta janela do VS Code antes de executar ou cancelar aplicações, testes e formatação.')
    const task = name === 'runquor_run_tests' || name === 'runquor_stop_tests' ? 'tests' : name === 'runquor_format_project' || name === 'runquor_stop_formatting' ? 'maintenance' : undefined
    if (task) {
      const statusKey = task === 'tests' ? 'testStatus' : 'maintenanceStatus'
      const exitKey = task === 'tests' ? 'testExitCode' : 'maintenanceExitCode'
      if (project[statusKey] === 'external') throw new Error('Esta tarefa pertence a outra janela. Use a janela proprietária retornada pela listagem.')
      const stopping = name === 'runquor_stop_tests' || name === 'runquor_stop_formatting'
      const alreadyRunning = project[statusKey] === 'running'
      if (stopping) {
        await this.invoke(task === 'tests' ? 'stop_tests' : 'stop_maintenance', { id: project.id })
        this.changed()
        const current = await this.current(project.id)
        return result({ windowId: this.id, project: publicProject(current), channel: task, status: current[statusKey], exitCode: current[exitKey] ?? null, stopped: !['running', 'external'].includes(current[statusKey]), alreadyStopped: !alreadyRunning })
      }
      const timeout = integer(args.timeoutSeconds, 30, 1, 120)
      if (!alreadyRunning) await this.invoke(task === 'tests' ? 'start_tests' : 'start_maintenance', { id: project.id })
      this.changed()
      const waiting = args.waitForCompletion !== false
      const deadline = Date.now() + (waiting ? timeout * 1000 : 0)
      let current = await this.current(project.id)
      while (!this.closed && current[statusKey] === 'running' && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 200))
        current = await this.current(project.id)
      }
      return result({ windowId: this.id, project: publicProject(current), channel: task, started: !alreadyRunning, alreadyRunning, status: current[statusKey], exitCode: current[exitKey] ?? null, completed: !['running', 'external'].includes(current[statusKey]), succeeded: current[statusKey] === 'success', timedOut: waiting && current[statusKey] === 'running' && Date.now() >= deadline })
    }
    if (name === 'runquor_stop_project') {
      if (project.status === 'external') throw new Error('Esta execução pertence a outra janela. Use a janela proprietária retornada pela listagem.')
      await this.invoke('stop_project', { id: project.id })
      this.changed()
      const current = (await this.invoke('list_projects') as any[]).find(p => p.id === project.id)
      if (!current) throw new Error('Projeto removido durante a parada.')
      return result({ windowId: this.id, project: publicProject(current), stopped: !current.running && current.status !== 'external', alreadyStopped: !project.running })
    }
    if (args.waitForReady !== undefined && typeof args.waitForReady !== 'boolean') throw new Error('waitForReady deve ser verdadeiro ou falso.')
    const timeout = integer(args.timeoutSeconds, 30, 1, 120)
    if (project.status === 'external') throw new Error('Esta execução pertence a outra janela. Use a janela proprietária retornada pela listagem.')
    const starting = name === 'runquor_start_project'
    const alreadyRunning = starting && project.running
    if (!alreadyRunning) await this.invoke(starting ? 'start_project' : 'restart_project', { id: project.id })
    this.changed()
    const deadline = Date.now() + (args.waitForReady === false ? 0 : timeout * 1000)
    let current: any
    do {
      current = (await this.invoke('list_projects') as any[]).find(p => p.id === project.id)
      if (!current || !current.running || current.status === 'ready' || Date.now() >= deadline) break
      await new Promise(resolve => setTimeout(resolve, 300))
    } while (!this.closed)
    if (!current) throw new Error('Projeto removido durante o reinício.')
    return result({ windowId: this.id, project: publicProject(current), ...(starting ? { started: !alreadyRunning, alreadyRunning } : {}), ready: current.status === 'ready', timedOut: args.waitForReady !== false && current.running && current.status !== 'ready' && Date.now() >= deadline })
  }
  private async current(id: string) {
    const current = (await this.invoke('list_projects') as any[]).find(p => p.id === id)
    if (!current) throw new Error('Projeto removido durante a operação.')
    return current
  }
  async close() {
    this.closed = true
    await this.ready.catch(() => {})
    await Promise.all([...this.active].map(server => server.close()))
    this.http?.closeAllConnections(); this.http?.close()
    await unlink(this.file).catch(() => {})
  }
}
