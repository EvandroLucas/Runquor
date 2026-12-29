import path from 'node:path'
import { relevantFile } from './project-files'
import { gitIgnoredFiles } from './git-ignore'

interface Project {
  id: string; name: string; path: string; running: boolean; status: string; maintenanceStatus: string; testStatus?: string;
  reloadStatus: string; reloadSupport: { mode: string; command: string; detail: string }
}
interface Pending { timer?: NodeJS.Timeout; dirty: boolean; busy: boolean; generation: number; savedAt: number }
export interface ReloadHooks { queued?(id: string): void; starting?(id: string): unknown; finished?(id: string, ticket: unknown, success: boolean): void }

export class AutoReload {
  private pending = new Map<string, Pending>()
  private disposed = false
  constructor(private request: <T = any>(command: string, args?: Record<string, unknown>) => Promise<T>, private trusted: () => boolean, private report: (message: string) => void, private debounceMs = 800, private hooks: ReloadHooks = {}) {}
  async changed(files: string[], knownProjects?: Project[]) {
    if (this.disposed || !this.trusted()) return
    const relevant = files
    if (!relevant.length) return
    const projects = knownProjects ?? await this.request<Project[]>('list_projects')
    if (this.disposed || !this.trusted()) return
    const ids = new Set<string>()
    const ignored = new Map<string, Promise<Set<string>>>()
    for (const file of relevant) {
      const candidates = projects.filter(p => {
        const relative = path.relative(p.path, file)
        return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
      }).sort((a, b) => b.path.length - a.path.length)
      const p = candidates[0]
      if (!p?.running || !['compile', 'restart'].includes(p.reloadSupport.mode)) continue
      if (!relevantFile(p.path, file)) continue
      let excluded = ignored.get(p.id)
      if (!excluded) { excluded = gitIgnoredFiles(p.path, relevant); ignored.set(p.id, excluded) }
      if ((await excluded).has(path.resolve(file).toLowerCase())) continue
      if (this.disposed || !this.trusted()) return
      ids.add(p.id)
    }
    for (const id of ids) {
      let state = this.pending.get(id)
      if (!state) { state = { dirty: false, busy: false, generation: 0, savedAt: 0 }; this.pending.set(id, state) }
      state.dirty = true; state.savedAt = Date.now()
      this.hooks.queued?.(id)
      if (!state.busy) this.arm(id, state)
    }
  }
  cancel(id: string) {
    const state = this.pending.get(id)
    if (state) { clearTimeout(state.timer); state.dirty = false; state.generation++ }
  }
  private arm(id: string, state: Pending) {
    clearTimeout(state.timer)
    state.timer = setTimeout(() => void this.flush(id, state), Math.max(0, this.debounceMs - (Date.now() - state.savedAt)))
  }
  private async flush(id: string, state: Pending) {
    if (this.disposed || !this.trusted() || state.busy || !state.dirty) return
    const generation = state.generation
    state.busy = true; state.dirty = false
    const valid = () => !this.disposed && this.trusted() && state.generation === generation
    try {
      let project = (await this.request<Project[]>('list_projects')).find(p => p.id === id)
      if (!valid() || !project?.running) return
      const deadline = Date.now() + 10 * 60_000
      // Build tools must not run over Spotless or another compilation.
      while (project.maintenanceStatus === 'running' || project.reloadStatus === 'running' || ['running', 'external'].includes(project.testStatus ?? '')) {
        if (!valid() || Date.now() > deadline) return
        await delay(250)
        if (!valid()) return
        project = (await this.request<Project[]>('list_projects')).find(p => p.id === id)
        if (!project?.running) return
      }
      if (!valid()) return
      if (project.reloadSupport.mode === 'restart') {
        await this.request('restart_project', { id })
        this.report(`${project.name}: reiniciado após salvar.`)
      } else if (project.reloadSupport.mode === 'compile') {
        const ticket = this.hooks.starting?.(id)
        let success = false
        try {
          await this.request('reload_project', { id })
          while (valid()) {
            await delay(250)
            if (!valid()) break
            const current = (await this.request<Project[]>('list_projects')).find(p => p.id === id)
            if (!current?.running || current.reloadStatus !== 'running') {
              success = current?.reloadStatus === 'success'
              if (current?.reloadStatus === 'error') this.report(`${project.name}: erro na compilação. Abra o console Recarga.`)
              break
            }
            if (Date.now() > deadline) { this.report(`${project.name}: compilação ainda em execução; consulte o console Recarga.`); break }
          }
        } finally { this.hooks.finished?.(id, ticket, success && valid()) }
      }
    } catch (error) { if (!this.disposed) this.report(`Recarga: ${error instanceof Error ? error.message : String(error)}`) }
    finally { state.busy = false; if (state.dirty && !this.disposed) this.arm(id, state) }
  }
  dispose() { this.disposed = true; for (const id of this.pending.keys()) this.cancel(id); this.pending.clear() }
}
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
