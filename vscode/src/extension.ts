import * as vscode from 'vscode'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { EngineClient } from './engine-client'
import { ProjectChanges } from './project-changes'
import { AutoReload } from './auto-reload'
import { McpHost } from './mcp-host'

const engineCommands = new Set(['git_prepare', 'git_status', 'git_execute', 'git_diff', 'git_cancel', 'git_forget', 'set_error_filter', 'start_tests', 'stop_tests', 'set_notifications', 'move_projects', 'list_projects', 'list_groups', 'read_logs', 'save_project', 'remove_project', 'change_group', 'start_project', 'restart_project', 'stop_project', 'start_maintenance', 'stop_maintenance', 'reload_project', 'stop_reload'])
const executionCommands = new Set(['git_execute', 'start_tests', 'start_project', 'restart_project', 'start_maintenance', 'reload_project'])
let controller: Controller | undefined
class Controller implements vscode.WebviewViewProvider, vscode.Disposable {
  private groupSelectionUpdates: Promise<void> = Promise.resolve()
  private async selectedGroup(): Promise<string | null> {
    await this.groupSelectionUpdates
    const group = this.context.workspaceState.get<string | null>('runquor.selectedGroup', null)
    if (typeof group !== 'string') return null
    const groups = await this.engine.request<string[]>('list_groups')
    if (groups.includes(group)) return group
    await this.setSelectedGroup(null)
    return null
  }
  private setSelectedGroup(group: unknown): Promise<void> {
    const update = this.groupSelectionUpdates.then(async () => {
      if (group !== null && typeof group !== 'string') throw new Error('Grupo selecionado inválido.')
      if (typeof group === 'string' && !(await this.engine.request<string[]>('list_groups')).includes(group)) throw new Error('Grupo não encontrado.')
      if (this.context.workspaceState.get<string | null>('runquor.selectedGroup', null) === group) return
      await this.context.workspaceState.update('runquor.selectedGroup', group)
      for (const view of this.views) void view.postMessage({ type: 'runquor:group-selection', group })
    })
    this.groupSelectionUpdates = update.catch(() => {})
    return update
  }
  readonly engine: EngineClient
  private autoReload: AutoReload
  private changes: ProjectChanges
  private output = vscode.window.createOutputChannel('Runquor')
  private sidebar?: vscode.WebviewView
  private panel?: vscode.WebviewPanel
  private views = new Set<vscode.Webview>()
  private initializedViews = new Set<vscode.Webview>()
  private waitingProjects = new Map<vscode.Webview, unknown>()
  readonly requestsSeen = new Set<string>()
  private subscriptions: vscode.Disposable[] = []
  readonly mcp: McpHost
  constructor(private context: vscode.ExtensionContext) {
    this.engine = new EngineClient(path.join(context.extensionPath, 'bin', 'runquor-engine.exe'), path.join(context.globalStorageUri.fsPath, 'projects.json'), text => this.output.appendLine(text))
    const refreshViews = () => { for (const view of this.views) void view.postMessage({ type: 'runquor:refresh' }) }
    this.changes = new ProjectChanges(refreshViews, message => this.output.appendLine(message))
    this.autoReload = new AutoReload((command, args) => this.runEngine(command, args), () => vscode.workspace.isTrusted, message => this.output.appendLine(message), 800, {
      queued: id => this.changes.queued(id),
      starting: id => this.changes.beginCompile(id),
      finished: (id, ticket, success) => this.changes.finishCompile(id, ticket, success),
    })
    this.mcp = new McpHost(path.join(context.globalStorageUri.fsPath, 'mcp'), path.join(context.extensionPath, 'dist', 'mcp.cjs'), vscode.workspace.name || 'Janela sem pasta', context.extension.packageJSON.version,
      (command, args) => this.invoke(command, args), () => vscode.workspace.isTrusted,
      () => { for (const view of this.views) void view.postMessage({ type: 'runquor:refresh' }) })
    void this.mcp.ready.catch(error => this.output.appendLine(`MCP: ${String(error)}`))
    const changed = (uris: readonly vscode.Uri[]) => void (async () => {
      const detectedAt = Date.now()
      const files = uris.filter(uri => ['file', 'vscode-remote'].includes(uri.scheme)).map(uri => uri.fsPath)
      const projects = await this.invoke('list_projects')
      await this.changes.record(files, detectedAt)
      await this.autoReload.changed(files, projects)
    })().catch(error => this.output.appendLine(String(error)))
    this.subscriptions.push(
      vscode.workspace.onDidSaveTextDocument(doc => changed([doc.uri])),
      vscode.workspace.onDidCreateFiles(event => changed(event.files)),
      vscode.workspace.onDidDeleteFiles(event => changed(event.files)),
      vscode.workspace.onDidRenameFiles(event => changed(event.files.flatMap(file => [file.oldUri, file.newUri]))),
    )
    this.subscriptions.push(vscode.window.onDidChangeActiveColorTheme(theme => {
      for (const view of this.views) void view.postMessage({ type: 'runquor:theme', dark: isDark(theme) })
    }))
  }
  private async runEngine(command: string, args: Record<string, unknown> = {}): Promise<any> {
    const launching = ['start_project', 'restart_project'].includes(command)
    if (launching) {
      const projects = await this.engine.request<any[]>('list_projects')
      const project = projects.find(p => p.id === args.id)
      if (!project) throw new Error('Projeto não encontrado.')
      try { await this.changes.prepare(project) } catch (error) { this.output.appendLine(`Referência dos arquivos: ${String(error)}`) }
    }
    const result = await this.engine.request(command, args)
    if (launching) this.changes.sync(await this.engine.request<any[]>('list_projects'))
    return result
  }
  async invoke(command: string, args: Record<string, unknown> = {}): Promise<any> {
    if (command === 'get_selected_group') return this.selectedGroup()
    if (command === 'set_selected_group') return this.setSelectedGroup(args.group)
    if ((executionCommands.has(command) || command.startsWith('git_')) && !vscode.workspace.isTrusted) throw new Error('Confie nesta janela do VS Code antes de executar projetos ou manutenção.')
    if (executionCommands.has(command)) {
      const config = vscode.workspace.getConfiguration('window')
      if (config.get('confirmBeforeClose') !== 'always') await config.update('confirmBeforeClose', 'always', vscode.ConfigurationTarget.Global)
    }
    if (command === 'choose_folder') {
      const selected = await vscode.window.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: 'Adicionar projeto', title: 'Pasta do projeto' })
      return selected?.[0] ? this.engine.request('detect_project', { path: selected[0].fsPath }) : null
    }
    if (command === 'open_folder') {
      const projects = await this.engine.request<any[]>('list_projects')
      const project = projects.find(p => p.id === args.id)
      if (!project) throw new Error('Projeto não encontrado.')
      return vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(project.path))
    }
    if (command === 'open_project_url') {
      const project = (await this.engine.request<any[]>('list_projects')).find(p => p.id === args.id)
      if (!project?.running || typeof project.url !== 'string') throw new Error('Nenhuma URL detectada na execução atual.')
      const uri = vscode.Uri.parse(project.url)
      if (!['http', 'https'].includes(uri.scheme) || !uri.authority || uri.authority.includes('@')) throw new Error('URL do projeto inválida.')
      if (!await vscode.env.openExternal(uri)) throw new Error('Não foi possível abrir o navegador.')
      return
    }
    if (command === 'dock_right') return this.openRight()
    if (command === 'expand') return this.openPanel()
    if (command === 'import_desktop') return this.importDesktop()
    if (command === 'confirm_stop_all') return this.stopAll()
    if (!engineCommands.has(command)) throw new Error('Comando não permitido.')
    if (command === 'list_projects') {
      const projects = await this.engine.request<any[]>('list_projects')
      this.changes.sync(projects)
      return projects.map(project => ({ ...project, changes: this.changes.info(project.id) }))
    }

    if (['stop_project', 'restart_project', 'start_project', 'remove_project', 'stop_reload'].includes(command) && typeof args.id === 'string') this.autoReload.cancel(args.id)
    if (command === 'save_project' && args.project && typeof args.project === 'object' && 'id' in args.project && typeof args.project.id === 'string') this.autoReload.cancel(args.project.id)
    const ticket = command === 'reload_project' && typeof args.id === 'string' ? this.changes.beginCompile(args.id, true) : undefined
    try {
      const result = await this.runEngine(command, args)
      if (command === 'change_group' && typeof args.oldName === 'string' && this.context.workspaceState.get('runquor.selectedGroup') === args.oldName) await this.setSelectedGroup(args.name ?? null)
      if (ticket) this.changes.startedCompile(ticket)
      if (['stop_project', 'remove_project'].includes(command)) this.changes.sync(await this.engine.request<any[]>('list_projects'))
      return result
    } catch (error) {
      if (ticket) this.changes.finishCompile(ticket.id, ticket, false)
      throw error
    }
  }
  async resolveWebviewView(view: vscode.WebviewView) {
    this.sidebar = view
    await this.setup(view.webview, true)
    view.onDidDispose(() => { this.views.delete(view.webview); this.initializedViews.delete(view.webview); this.waitingProjects.delete(view.webview); if (this.sidebar === view) this.sidebar = undefined }, undefined, this.subscriptions)
  }
  async stopAll() {
    const projects = await this.engine.request<any[]>('list_projects')
    const active = projects.filter(p => p.running || p.maintenanceStatus === 'running' || p.reloadStatus === 'running' || p.testStatus === 'running')
    const gitActive = await this.engine.request<string[]>('git_active')
    if (!active.length && !gitActive.length) return
    const answer = await vscode.window.showWarningMessage('Encerrar todas as aplicações do Runquor nesta janela?', { modal: true, detail: [...active.map(p => p.name), ...gitActive.map(name => `Git: ${name}`)].join('\n') }, 'Encerrar todas')
    if (answer !== 'Encerrar todas') return
    for (const project of projects) this.autoReload.cancel(project.id)
    await this.engine.request('stop_all')
    this.changes.sync(await this.engine.request<any[]>('list_projects'))
    for (const view of this.views) void view.postMessage({ type: 'runquor:refresh' })
  }
  async openRight() {
    // Use the physically right container without changing the user's global layout.
    const primaryRight = vscode.workspace.getConfiguration('workbench.sideBar').get<string>('location') === 'right'
    const destinationId = `workbench.view.extension.${primaryRight ? 'runquor' : 'runquor-right'}`
    await vscode.commands.executeCommand('vscode.moveViews', { viewIds: ['runquor.projects'], destinationId })
    await vscode.commands.executeCommand('runquor.projects.focus')
    this.closePanel()
  }
  async openPanel() {
    if (this.panel) { try { this.panel.reveal(); return } catch { this.panel = undefined } }
    const panel = vscode.window.createWebviewPanel('runquor.dashboard', 'Runquor', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: false })
    this.panel = panel
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'activity.svg')
    panel.onDidDispose(() => { this.views.delete(panel.webview); this.initializedViews.delete(panel.webview); this.waitingProjects.delete(panel.webview); if (this.panel === panel) this.panel = undefined }, undefined, this.subscriptions)
    await this.setup(panel.webview, false)
  }
  async restorePanel(panel: vscode.WebviewPanel) {
    this.panel = panel
    panel.onDidDispose(() => { this.views.delete(panel.webview); if (this.panel === panel) this.panel = undefined }, undefined, this.subscriptions)
    await this.setup(panel.webview, false)
  }
  private async setup(webview: vscode.Webview, compact: boolean) {
    webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview')] }
    this.views.add(webview)
    webview.onDidReceiveMessage(async message => {
      if (message?.type !== 'runquor:request' || !Number.isSafeInteger(message.id) || typeof message.command !== 'string') return
      if (message.args != null && (typeof message.args !== 'object' || Array.isArray(message.args))) return
      this.requestsSeen.add(message.command)
      try {
        const result = await this.invoke(message.command, message.args || {})
        await webview.postMessage({ type: 'runquor:response', id: message.id, result })
        this.initializedViews.add(webview)
        if (message.command === 'list_projects' && this.waitingProjects.has(webview)) {
          await webview.postMessage({ type: 'runquor:edit-project', project: this.waitingProjects.get(webview) }); this.waitingProjects.delete(webview)
        }
      } catch (error) { await webview.postMessage({ type: 'runquor:response', id: message.id, error: String(error instanceof Error ? error.message : error) }) }
    }, undefined, this.subscriptions)
    const nonce = randomBytes(24).toString('base64')
    let html = await readFile(path.join(this.context.extensionPath, 'dist', 'webview', 'index.html'), 'utf8')
    html = html.replace(/(?:src|href)="\.\/(assets\/[^"<>]+)"/g, (match, resource: string) => match.slice(0, match.indexOf('=') + 1) + `"${webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', resource))}"`)
    html = html.replace(/<script /g, `<script nonce="${nonce}" `)
    const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource} data:; img-src ${webview.cspSource} data: blob:; connect-src 'none';`
    const environment = JSON.stringify({ platform: 'vscode', dark: isDark(vscode.window.activeColorTheme), compact, version: this.context.extension.packageJSON.version }).replace(/</g, '\\u003c')
    html = html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}"><script nonce="${nonce}">window.__RUNQUOR_ENV__=${environment};</script>`)
    webview.html = html
  }
  async addProject() {
    const project = await this.invoke('choose_folder')
    if (!project) return
    await this.openRight()
    if (this.sidebar) {
      if (this.initializedViews.has(this.sidebar.webview)) await this.sidebar.webview.postMessage({ type: 'runquor:edit-project', project })
      else this.waitingProjects.set(this.sidebar.webview, project)
    }
  }
  async importDesktop() {
    const defaultPath = path.join(process.env.APPDATA || '', 'com.runquor.desktop', 'projects.json')
    const files = await vscode.window.showOpenDialog({ canSelectFiles: true, canSelectFolders: false, canSelectMany: false, defaultUri: vscode.Uri.file(defaultPath), filters: { 'Cadastros Runquor': ['json'] }, openLabel: 'Importar cadastros' })
    if (!files?.[0]) return null
    const registry = JSON.parse(await readFile(files[0].fsPath, 'utf8'))
    const result = await this.engine.request<{ added: number }>('import_registry', { registry })
    for (const view of this.views) void view.postMessage({ type: 'runquor:refresh' })
    void vscode.window.showInformationMessage(`Runquor: ${result.added} projeto(s) importado(s).`)
    return result
  }
  async configureMcp() {
    try {
      await this.mcp.ready
      const quote = (value: string) => `'${value.replaceAll("'", "''")}'`
      const choice = await vscode.window.showQuickPick([
        { label: 'Codex: copiar comando de configuração', client: 'codex' },
        { label: 'Claude Code: copiar comando de configuração', client: 'claude' },
        { label: 'Copiar configuração JSON (outros clientes MCP)', client: 'json' },
      ], { title: 'Conectar ao Runquor por MCP', placeHolder: 'Configure uma vez; o MCP reencontra as janelas abertas automaticamente.' })
      if (!choice) return
      const text = choice.client === 'codex' ? `codex mcp add runquor -- node ${quote(this.mcp.clientPath)}`
        : choice.client === 'claude' ? `claude mcp add --transport stdio --scope user runquor -- node ${quote(this.mcp.clientPath)}`
        : JSON.stringify({ mcpServers: { runquor: { command: 'node', args: [this.mcp.clientPath] } } }, null, 2)
      await vscode.env.clipboard.writeText(text)
      void vscode.window.showInformationMessage(choice.client === 'json' ? 'Configuração MCP copiada.' : 'Comando copiado. Execute uma vez no PowerShell e reabra o Claude/Codex para carregar o MCP.')
    } catch (error) { void vscode.window.showErrorMessage(`Runquor MCP: ${String(error)}`) }
  }
  diagnostics() { return { views: this.views.size, panel: !!this.panel, sidebarVisible: !!this.sidebar?.visible, requests: [...this.requestsSeen], registry: path.join(this.context.globalStorageUri.fsPath, 'projects.json'), mcpClientPath: this.mcp.clientPath } }
  closePanel() {
    const panel = this.panel; this.panel = undefined
    if (panel) { this.views.delete(panel.webview); this.initializedViews.delete(panel.webview); this.waitingProjects.delete(panel.webview); panel.dispose() }
  }
  dispose() { this.changes.dispose(); this.autoReload.dispose(); this.closePanel(); this.subscriptions.forEach(s => s.dispose()); void Promise.all([this.mcp.close(), this.engine.close()]).finally(() => this.output.dispose()) }
}
function isDark(theme: vscode.ColorTheme) { return theme.kind === vscode.ColorThemeKind.Dark || theme.kind === vscode.ColorThemeKind.HighContrast }
export function activate(context: vscode.ExtensionContext) {
  controller = new Controller(context)
  const active = controller
  context.subscriptions.push(active,
    vscode.window.registerWebviewViewProvider('runquor.projects', active),
    vscode.window.registerWebviewPanelSerializer('runquor.dashboard', { deserializeWebviewPanel: panel => active.restorePanel(panel) }),
    vscode.commands.registerCommand('runquor.openRight', () => active.openRight()),
    vscode.commands.registerCommand('runquor.open', () => active.openRight()),
    vscode.commands.registerCommand('runquor.expand', () => active.openPanel()),
    vscode.commands.registerCommand('runquor.addProject', () => active.addProject()),
    vscode.commands.registerCommand('runquor.importDesktop', () => active.importDesktop()),
    vscode.commands.registerCommand('runquor.configureMcp', () => active.configureMcp()),
    vscode.commands.registerCommand('runquor.stopAll', () => active.stopAll()),
    vscode.commands.registerCommand('runquor.enableCloseConfirmation', () => vscode.workspace.getConfiguration('window').update('confirmBeforeClose', 'always', vscode.ConfigurationTarget.Global)),
  )
  // Also used by isolated Extension Host integration tests; this is not a webview API.
  return { invoke: (command: string, args?: Record<string, unknown>) => active.invoke(command, args), diagnostics: () => active.diagnostics(), closePanel: () => active.closePanel() }
}
export async function deactivate() { await Promise.all([controller?.mcp.close(), controller?.engine.close()]); controller = undefined }
