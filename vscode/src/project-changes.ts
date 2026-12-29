import { watch, realpathSync, type FSWatcher } from 'node:fs'
import path from 'node:path'
import { relativeFile, relevantFile, restartFile } from './project-files'
import { gitIgnoredFiles } from './git-ignore'
import { fingerprint, fileKey, snapshotProject, type Fingerprint } from './project-snapshot'

interface Project { id: string; path: string; running: boolean; status: string; pid?: number; startedAt?: number; consoleActivity?: { generation?: number }; reloadStatus: string; reloadSupport: { mode: string } }
interface FileChange { file: string; revision: number; critical: boolean; changedAt: number }
interface Run { key: string; startedAt: number; revision: number; queued: number; failed: boolean; files: Map<string, FileChange>; seen: Map<string, Fingerprint>; baseline?: Map<string, Fingerprint>; compiling?: CompileTicket }
export interface CompileTicket { id: string; key: string; revision: number; manual: boolean; started: boolean; acknowledged: Map<string, Fingerprint> }
export interface Changes { count: number; files: string[]; changedAt: number; status: 'restart' | 'native' | 'pending' | 'compile-error'; needsRestart: boolean; reason: string }

export class ProjectChanges {
  private projects: Project[] = []
  private runs = new Map<string, Run>()
  private prepared = new Map<string, { root: string; files: Map<string, Fingerprint> }>()
  private watchers = new Map<string, { root: string; key: string; watcher: FSWatcher }>()
  private pending = new Map<string, { at: number; id: string; key: string }>()
  private timer?: NodeJS.Timeout
  private disposed = false
  private processing: Promise<void> = Promise.resolve()
  constructor(private changed: () => void, private report: (message: string) => void, private debounceMs = 120) {}
  async prepare(project: { id: string; path: string }) {
    const files = await snapshotProject(project.path)
    if (!this.disposed) this.prepared.set(project.id, { root: project.path, files })
  }
  sync(projects: Project[]) {
    if (this.disposed) return
    this.projects = projects
    const active = projects.filter(p => p.running && p.status !== 'external')
    const ids = new Set(active.map(p => p.id))
    for (const id of this.runs.keys()) if (!ids.has(id)) { this.runs.delete(id); this.watchers.get(id)?.watcher.close(); this.watchers.delete(id) }
    for (const project of active) {
      const key = `${project.pid ?? ''}:${project.startedAt ?? ''}:${project.consoleActivity?.generation ?? ''}`
      let run = this.runs.get(project.id)
      if (!run || run.key !== key) {
        const prepared = this.prepared.get(project.id)
        const baseline = prepared?.root === project.path ? prepared.files : undefined
        this.prepared.delete(project.id)
        run = { key, startedAt: project.startedAt ?? Date.now(), revision: 0, queued: 0, failed: false, files: new Map(), seen: new Map(baseline), baseline }
        this.runs.set(project.id, run)
      }
      const ticket = run.compiling
      if (ticket?.manual && ticket.started && project.reloadStatus !== 'running') this.finishCompile(project.id, ticket, project.reloadStatus === 'success')
      const existing = this.watchers.get(project.id)
      if (existing && (existing.root !== project.path || existing.key !== key)) { existing.watcher.close(); this.watchers.delete(project.id) }
      if (!this.watchers.has(project.id)) {
        try {
          // Windows recursive watching can produce bad relative names with 8.3 roots.
          // Watch the canonical root, then map relative events back to the saved path.
          const watcher = watch(realpathSync.native(project.path), { recursive: true }, (_event, filename) => {
            if (!filename || this.disposed || this.runs.get(project.id)?.key !== key) return
            const file = path.join(project.path, String(filename))
            if (!relevantFile(project.path, file)) return
            const owner = this.projects.filter(p => relativeFile(p.path, file)).sort((a, b) => b.path.length - a.path.length)[0]
            if (owner?.id !== project.id) return
            this.pending.set(file, { at: Date.now(), id: project.id, key })
            if (!this.timer) this.timer = setTimeout(() => { this.timer = undefined; void this.flush() }, this.debounceMs)
          })
          watcher.on('error', error => { watcher.close(); this.watchers.delete(project.id); this.report(`${project.path}: não foi possível acompanhar arquivos (${error.message}).`) })
          this.watchers.set(project.id, { root: project.path, key, watcher })
        } catch (error) { this.report(`Alterações: ${String(error)}`) }
      }
    }
  }
  private async flush() {
    const files = new Map([...this.pending].filter(([, event]) => this.runs.get(event.id)?.key === event.key).map(([file, event]) => [file, event.at])); this.pending.clear()
    await this.record([...files.keys()], Date.now(), files)
  }
  record(files: string[], detectedAt = Date.now(), detectedTimes?: Map<string, number>): Promise<void> {
    const operation = this.processing.then(() => this.recordFiles(files, detectedAt, detectedTimes))
    this.processing = operation.catch(() => {})
    return operation
  }
  private async recordFiles(files: string[], detectedAt: number, detectedTimes?: Map<string, number>) {
    if (this.disposed) return
    let updated = false
    const ignored = new Map<string, Set<string>>()
    await Promise.all(this.projects.filter(p => p.running && p.status !== 'external').map(async project => {
      const run = this.runs.get(project.id)
      const candidates = files.filter(file => relevantFile(project.path, file))
      const excluded = await gitIgnoredFiles(project.path, [...candidates, ...(run ? [...run.files.values()].map(change => change.file) : [])])
      ignored.set(project.id, excluded)
      if (this.disposed || this.runs.get(project.id) !== run) return
      for (const file of excluded) if (run?.files.delete(file)) { run.seen.delete(file); updated = true }
    }))
    for (const file of new Set(files)) {
      const changedAt = detectedTimes?.get(file) ?? detectedAt
      const project = this.projects.filter(p => relativeFile(p.path, file)).sort((a, b) => b.path.length - a.path.length)[0]
      if (!project?.running || project.status === 'external' || !relevantFile(project.path, file)) continue
      if (ignored.get(project.id)?.has(path.resolve(file).toLowerCase())) continue
      const run = this.runs.get(project.id)
      if (!run || changedAt < run.startedAt) continue
      const key = fileKey(file)
      const previous = run.seen.get(key)
      const current = await fingerprint(file, previous)
      if (!current) continue
      if (this.disposed || this.runs.get(project.id) !== run) continue
      run.seen.set(key, current)
      if (previous?.content === current.content) continue
      // Late access/attribute events for files last written before launch are not edits.
      if (current.content !== 'deleted' && current.modifiedAt < run.startedAt && (!run.baseline || run.baseline.has(key))) { run.baseline?.set(key, current); continue }
      const baseline = run.baseline?.get(key)
      if (run.baseline && current.content === (baseline?.content ?? 'deleted')) {
        if (run.files.delete(key)) updated = true
        continue
      }
      run.files.set(key, { file, revision: ++run.revision, critical: restartFile(project.path, file), changedAt })
      updated = true
    }
    if (updated) this.changed()
  }
  queued(id: string) { const run = this.runs.get(id); if (run) { run.queued = run.revision; run.failed = false; if (run.files.size) this.changed() } }
  beginCompile(id: string, manual = false) {
    const run = this.runs.get(id)
    if (!run) return
    const acknowledged = new Map([...run.files].filter(([, change]) => !change.critical).flatMap(([key]) => { const current = run.seen.get(key); return current ? [[key, current] as const] : [] }))
    const ticket: CompileTicket = { id, key: run.key, revision: run.revision, manual, started: false, acknowledged }
    run.compiling = ticket; run.failed = false
    return ticket
  }
  startedCompile(ticket?: CompileTicket) { if (ticket) ticket.started = true }
  finishCompile(id: string, ticket: unknown, success: boolean) {
    const run = this.runs.get(id)
    if (!run || !ticket || run.compiling !== ticket) return
    const completed = run.compiling
    if (success) {
      for (const [key, content] of completed.acknowledged) run.baseline?.set(key, content)
      for (const [key, file] of run.files) if (!file.critical && (file.revision <= completed.revision || completed.acknowledged.get(key)?.content === run.seen.get(key)?.content)) run.files.delete(key)
    }
    if (run.queued <= completed.revision) run.queued = 0
    run.failed = !success; run.compiling = undefined
    this.changed()
  }
  info(id: string): Changes | null {
    const run = this.runs.get(id)
    const project = this.projects.find(p => p.id === id)
    if (!run || !project?.running || !run.files.size) return null
    const files = [...run.files.values()]
    const critical = files.some(file => file.critical)
    let status: Changes['status'] = 'restart'
    let reason = project.reloadSupport.mode === 'compile' ? 'Há alterações que ainda não passaram pela recarga configurada. Recompile ou reinicie para aplicá-las.' : 'Arquivos foram alterados desde a execução. Reinicie para aplicar as alterações.'
    if (critical) reason = 'Dependências, ambiente ou configuração do build mudaram. Reinício recomendado.'
    else if (run.failed) { status = 'compile-error'; reason = 'A recompilação falhou ou foi cancelada. As alterações ainda precisam ser aplicadas; confira o console de recarga.' }
    else if (run.compiling || run.queued) { status = 'pending'; reason = 'Alterações aguardando ou passando pela recarga configurada.' }
    else if (project.reloadSupport.mode === 'native') { status = 'native'; reason = 'Arquivos alterados com HMR/watcher ativo. Ele pode aplicar essas alterações sem reiniciar; confirme no console do projeto.' }
    return { count: files.length, files: files.slice(0, 20).map(file => relativeFile(project.path, file.file)!).filter(Boolean), changedAt: files.reduce((latest, file) => Math.max(latest, file.changedAt), 0), status, needsRestart: status === 'restart', reason }
  }
  dispose() { this.disposed = true; clearTimeout(this.timer); for (const { watcher } of this.watchers.values()) watcher.close(); this.watchers.clear(); this.pending.clear(); this.runs.clear(); this.prepared.clear() }
}
