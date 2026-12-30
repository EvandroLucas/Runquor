import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'

const fixtures = [
  { id: 'vue-fixture', name: 'Painel administrativo', kind: 'Vue', path: 'C:\\Projetos\\painel-admin', command: 'npm run dev', running: false, pid: null, startedAt: null, exitCode: null },
  { id: 'java-fixture', name: 'API de pagamentos', kind: 'Java', path: 'C:\\Projetos\\payments-api', command: '.\\mvnw.cmd spring-boot:run', running: true, pid: 12340, startedAt: Date.now() - 184000, exitCode: null },
  { id: 'kotlin-fixture', name: 'Serviço de notificações', kind: 'Kotlin', path: 'C:\\Projetos\\notifications', command: '.\\gradlew.bat bootRun --no-daemon', running: true, pid: 12341, startedAt: Date.now() - 72000, exitCode: null },
]

test('grupo selecionado restaura por workspace, preserva Todos e sincroniza views sem eco', async ({ page }) => {
  await mockBridge(page,fixtures.map(p=>({...p,group:p.kind==='Vue'?'Web':'API'})))
  await page.addInitScript(()=>{
    const win=window as any
    const scope=new URL(location.href).searchParams.get('workspace') || 'A'
    const key=`workspace-group-${scope}`
    if(sessionStorage.getItem(key)===null) sessionStorage.setItem(key,JSON.stringify(scope==='A'?'API':null))
    win.__groups.push('API','Web')
    win.__selectionWrites=[]
    win.__RUNQUOR_ENV__={platform:'vscode',dark:true,compact:true}
    win.acquireVsCodeApi=()=>({postMessage:(request:any)=>{void(async()=>{
      let result
      if(request.command==='get_selected_group'){await new Promise(resolve=>setTimeout(resolve,80));result=JSON.parse(sessionStorage.getItem(key) || 'null')}
      else if(request.command==='set_selected_group'){win.__selectionWrites.push(request.args.group);sessionStorage.setItem(key,JSON.stringify(request.args.group))}
      else result=await win.__TAURI_INTERNALS__.invoke(request.command,request.args)
      win.postMessage({type:'runquor:response',id:request.id,result},'*')
    })()}})
  })
  await page.goto('/?workspace=A')
  await expect(page.getByRole('tab',{name:'API',exact:true})).toHaveAttribute('aria-selected','true')
  expect(await page.evaluate(()=>(window as any).__selectionWrites)).toEqual([])
  await expect(page.locator('.project-card')).toHaveCount(2)
  await page.getByRole('tab',{name:'Web',exact:true}).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.reload()
  await expect(page.getByRole('tab',{name:'Web',exact:true})).toHaveAttribute('aria-selected','true')
  await page.goto('/?workspace=B')
  await expect(page.getByRole('tab',{name:'Todos os projetos',exact:true})).toHaveAttribute('aria-selected','true')
  await page.getByRole('tab',{name:'API',exact:true}).click()
  await page.goto('/?workspace=A')
  await expect(page.getByRole('tab',{name:'Web',exact:true})).toHaveAttribute('aria-selected','true')
  await page.evaluate(()=>window.postMessage({type:'runquor:group-selection',group:'API'},'*'))
  await expect(page.getByRole('tab',{name:'API',exact:true})).toHaveAttribute('aria-selected','true')
  expect(await page.evaluate(()=>(window as any).__selectionWrites)).toEqual([])
  await page.getByRole('tab',{name:'Todos os projetos',exact:true}).click()
  await page.reload()
  await expect(page.getByRole('tab',{name:'Todos os projetos',exact:true})).toHaveAttribute('aria-selected','true')
  await page.goto('/?workspace=B')
  await expect(page.getByRole('tab',{name:'API',exact:true})).toHaveAttribute('aria-selected','true')
})

test('URL clicável abre no navegador, atualiza no reinício e permite endereço manual', async ({ page }) => {
  await page.setViewportSize({width:360,height:850})
  await mockBridge(page,fixtures.map(p=>({...p,url:p.id==='java-fixture'?'http://localhost:8080/api/':null,__nextUrl:p.id==='java-fixture'?'https://localhost:8443/new-api/':'http://localhost:5173/base/'})))
  await page.goto('/')
  const api=page.locator('.project-card').filter({hasText:'API de pagamentos'})
  let link=api.getByRole('link',{name:'Abrir API de pagamentos no navegador'})
  await expect(link).toHaveAttribute('href','http://localhost:8080/api/')
  await link.click()
  expect(await page.evaluate(()=>(window as any).__openedUrls)).toEqual(['http://localhost:8080/api/'])
  await api.getByRole('button',{name:'Reiniciar projeto',exact:true}).click()
  await expect(link).toHaveAttribute('href','https://localhost:8443/new-api/')
  await expect(api.locator('a[href="http://localhost:8080/api/"]')).toHaveCount(0)
  await api.getByRole('button',{name:'Encerrar',exact:true}).click()
  await expect(link).toHaveCount(0)
  const vue=page.locator('.project-card').filter({hasText:'Painel administrativo'})
  await expect(vue.locator('.project-url')).toHaveCount(0)
  await vue.getByRole('button',{name:'Opções de Painel administrativo'}).click()
  await page.getByText('Editar projeto',{exact:true}).click()
  await page.getByRole('textbox',{name:'URL do projeto (opcional)'}).fill('http://localhost:5173/custom/')
  await page.getByRole('button',{name:'Salvar projeto',exact:true}).click()
  expect(await page.evaluate(()=>(window as any).__projects.find((p:any)=>p.id==='vue-fixture').urlOverride)).toBe('http://localhost:5173/custom/')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('Git individual revisa arquivos e commit em lote envia apenas os selecionados', async ({ page }) => {
  await mockBridge(page)
  await page.goto('/')
  if (process.env.RUNQUOR_CAPTURE_DOCS) {
    await expect(page.locator('.project-card')).toHaveCount(3)
    await page.screenshot({ path: 'docs/images/runquor.png', fullPage: true })
  }
  await page.getByRole('button', { name: 'Commit de Painel administrativo', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Incluir src/main.ts', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Incluir new.txt', exact: true })).not.toBeChecked()
  await page.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  await expect(page.locator('.git-diff')).toContainText('+new')
  await page.getByRole('button', { name: 'Fechar diferenças', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar Git', exact: true }).click()
  await page.getByRole('button', { name: 'Selecionar projetos', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Selecionar Painel administrativo', exact: true }).check()
  await page.getByRole('checkbox', { name: 'Selecionar API de pagamentos', exact: true }).check()
  await page.locator('.git-selection-bar').getByRole('button', { name: 'Commit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Mensagem do commit' }).fill('Atualiza projetos')
  await page.getByRole('checkbox', { name: 'Fazer push após o commit', exact: true }).check()
  await page.getByRole('button', { name: 'Commit e push · 2', exact: true }).click()
  await expect(page.locator('.git-repo').first()).toContainText('Push concluído')
  const request = await page.evaluate(() => (window as any).__gitRequest)
  expect(request.requests.map((r: any) => r.repoId)).toEqual(['vue-fixture', 'java-fixture'])
  expect(request.requests.every((r: any) => r.files.length === 1 && r.files[0] === 'src/main.ts')).toBe(true)
  expect(request.message).toBe('Atualiza projetos')
})

test('Push individual apresenta remote e branch sem exigir mensagem de commit', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 850 })
  await mockBridge(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Push de Painel administrativo', exact: true }).click()
  await expect(page.locator('.git-remote')).toContainText('main')
  await expect(page.getByRole('textbox', { name: 'Mensagem do commit' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Fazer push · 1', exact: true }).click()
  await expect(page.locator('.git-repo')).toContainText('Push concluído')
  expect(await page.evaluate(() => (window as any).__gitRequest.action)).toBe('push')
})

async function mockBridge(page: Page, initial = fixtures) {
  await page.addInitScript(({ projects }) => {
    const win = window as any
    win.isTauri = true
    const data: any[] = structuredClone(projects).map(p => ({ group: '', photo: '', readyMarker: '', reloadMode: 'auto', reloadCommand: '', reloadSupport: { mode: p.kind === 'Vue' ? 'native' : 'off', command: '', detail: '' }, reloadStatus: 'idle', maintenanceCommand: p.kind === 'Vue' ? 'npm run format' : '.\\mvnw.cmd spotless:apply', status: p.running ? 'ready' : 'stopped', readyAt: p.running ? Date.now() : null, branch: 'feature/workspace', maintenanceStatus: 'idle', maintenanceExitCode: null, ...p }))
    win.__projects = data
    win.__emitLine = (id: string, isError: boolean, channel = 'app') => {
      const p = data.find(p => p.id === id)
      const activity = p.consoleActivity ||= { generation: 0, totalLines: 0, errorCount: 0, points: [] }
      activity.totalLines++; if (isError) activity.errorCount++
      activity.points.push({ time: 1800000000000, order: activity.totalLines, seq: activity.totalLines, characters: 70, channel, isError })
      activity.points = activity.points.slice(-48)
    }
    data.forEach(p => { p.consoleActivity ||= { generation: 0, totalLines: 0, errorCount: 0, points: [] } })
    const groups: string[] = win.__groups = []
    const tasks: Record<string, number> = {}
    const logs: Record<string, any[]> = {}
    win.__logs = logs
    win.__TAURI_INTERNALS__ = {
      invoke: async (command: string, args: any) => {
        switch (command) {
          case 'git_prepare': {
            win.__gitIds = args.ids
            win.__gitView = { id: 'git-test', phase: 'ready', results: [], current: null, reviews: args.ids.map((id: string) => ({ id, projects: [data.find(p => p.id === id).name], root: data.find(p => p.id === id).path, branch: 'main', remote: 'origin', remotes: ['origin'], destinations: { origin: 'https://example.invalid/repo.git' }, targetBranch: 'main', ahead: 1, behind: 0, error: null, files: [{ id: 'src/main.ts', path: 'src/main.ts', status: ' M', untracked: false, blocked: false }, { id: 'new.txt', path: 'new.txt', status: '??', untracked: true, blocked: false }] })) }
            return 'git-test'
          }
          case 'git_status': return structuredClone(win.__gitView)
          case 'git_diff': return '-old\n+new'
          case 'git_execute': win.__gitRequest = JSON.parse(JSON.stringify(args)); win.__gitView.phase = 'done'; win.__gitView.results = args.requests.map((r: any) => ({ repoId: r.repoId, commit: args.action === 'commit' ? 'abc12345deadbeef' : null, pushed: args.action === 'push' || args.push, error: null, output: 'Success' })); return
          case 'git_cancel': case 'git_forget': return
          case 'list_projects': return structuredClone(data)
          case 'get_selected_group': return win.__selectedGroup ?? null
          case 'set_selected_group': win.__selectedGroup = args.group; return
          case 'open_project_url': (win.__openedUrls ||= []).push(data.find(p => p.id === args.id)?.url); return
          case 'set_notifications': data.find(p => p.id === args.id).notificationsEnabled = args.enabled; return
          case 'set_error_filter': {
            const project = data.find(p => p.id === args.id)!
            project.ignoredErrorSubstring = args.substring.trim()
            for (const channel of ['app', 'maintenance', 'reload', 'tests']) {
              const key = args.id + (channel === 'app' ? '' : '-' + channel)
              for (const line of logs[key] || []) {
                line.rawError ??= line.isError ?? line.stream === 'stderr'
                line.isIgnoredError = !!project.ignoredErrorSubstring && line.rawError && line.text.toLowerCase().includes(project.ignoredErrorSubstring.toLowerCase())
                line.isError = line.rawError && !line.isIgnoredError
              }
              const revisions = project.logRevisions ||= {}
              revisions[channel] = (revisions[channel] || 0) + 1
            }
            for (const point of project.consoleActivity.points) {
              point.rawError ??= point.isError
              point.isIgnoredError = !!project.ignoredErrorSubstring && point.seq === 1
              point.isError = point.rawError && !point.isIgnoredError
            }
            project.consoleActivity.errorCount = project.consoleActivity.points.filter((point: any) => point.isError).length
            project.consoleActivity.ignoredErrorCount = project.consoleActivity.points.filter((point: any) => point.isIgnoredError).length
            return
          }
          case 'move_projects': data.forEach(p => { if (args.ids.includes(p.id)) p.group = args.group }); return
          case 'list_groups': return [...groups]
          case 'change_group': {
            if (args.oldName) {
              const index = groups.indexOf(args.oldName)
              if (args.name) groups[index] = args.name
              else groups.splice(index, 1)
              data.forEach(p => { if (p.group === args.oldName) p.group = args.name || '' })
            } else groups.push(args.name)
            return
          }
          case 'choose_folder': return { id: 'new-fixture', name: 'Meu projeto', path: 'C:\\Projetos\\novo', command: 'npm run dev', kind: 'Vue' }
          case 'save_project': {
            const index = data.findIndex((p: any) => p.id === args.project.id)
            const value = { ...args.project, running: false, status: 'stopped', maintenanceStatus: 'idle', pid: null, startedAt: null, exitCode: null }
            if (index >= 0) data[index] = value
            else data.push(value)
            return
          }
          case 'start_project':
          case 'restart_project': {
            const p = data.find((p: any) => p.id === args.id)!
            p.url = null
            p.changes = null
            p.consoleActivity = { generation: (p.consoleActivity?.generation || 0) + 1, totalLines: 0, errorCount: 0, points: [] };
            p.running = true; p.status = 'starting'; p.pid = (p.pid || 4320) + 1; p.startedAt = Date.now()
            setTimeout(() => { if (p.running) { p.status = 'ready'; if (p.__nextUrl) p.url = p.__nextUrl } }, 450)
            logs[args.id] = [{ seq: 1, stream: 'stdout', time: Date.now(), text: command === 'restart_project' ? 'Reinício solicitado' : 'Servidor disponível em http://localhost:5173' }, { seq: 2, stream: 'stderr', time: Date.now(), text: '<script>texto seguro</script>' }]
            return
          }
          case 'stop_project': { const p = data.find((p: any) => p.id === args.id)!; p.running = false; p.status = 'stopped'; return }
          case 'start_maintenance': {
            const p = data.find(p => p.id === args.id)!
            p.maintenanceStatus = 'running'
            tasks[args.id] = (tasks[args.id] || 0) + 1
            const fail = tasks[args.id] > 1
            logs[args.id + '-maintenance'] = [{ seq: tasks[args.id], time: Date.now(), stream: fail ? 'stderr' : 'stdout', text: fail ? 'fixture-maintenance-error' : 'fixture-maintenance-success' }]
            setTimeout(() => { p.maintenanceStatus = fail ? 'error' : 'success'; p.maintenanceExitCode = fail ? 7 : 0 }, 200)
            return
          }
          case 'start_tests': {
            const p = data.find(p => p.id === args.id)!
            p.testStatus = 'running'
            tasks[args.id + '-test'] = (tasks[args.id + '-test'] || 0) + 1
            const count = tasks[args.id + '-test']; const fail = count === 2
            logs[args.id + '-tests'] = [{ seq: 1, time: Date.now(), stream: fail ? 'stderr' : 'stdout', text: fail ? 'fixture-test-failure' : 'fixture-test-output' }]
            if (count < 3) setTimeout(() => { p.testStatus = fail ? 'error' : 'success'; p.testExitCode = fail ? 5 : 0 }, 200)
            return
          }
          case 'stop_tests': data.find(p => p.id === args.id)!.testStatus = 'cancelled'; return
          case 'stop_maintenance': data.find(p => p.id === args.id)!.maintenanceStatus = 'idle'; return
          case 'read_logs': return (logs[args.id + (args.channel === 'tests' ? '-tests' : args.channel === 'maintenance' ? '-maintenance' : '')] || []).filter(l => l.seq > args.after)
          case 'remove_project': data.splice(data.findIndex((p: any) => p.id === args.id), 1); return
          case 'open_folder': return
          default: throw new Error(`Comando inesperado: ${command}`)
        }
      },
    }
  }, { projects: initial })
}

test('filtro avançado deixa só erros correspondentes laranjas e reclassifica o console aberto', async ({ page }) => {
  await mockBridge(page)
  await page.goto('/')
  await page.evaluate(() => {
    const win = window as any
    win.__logs['java-fixture'] = [
      { seq: 1, time: Date.now(), stream: 'stderr', isError: true, text: '2026-12-29T12:00:00 ERROR Expected timeout' },
      { seq: 2, time: Date.now(), stream: 'stderr', isError: true, text: '2026-12-29T12:00:01 ERROR Genuine failure' },
    ]
    win.__emitLine('java-fixture', true)
    win.__emitLine('java-fixture', true)
  })
  const card = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  await expect(page.getByLabel('Ignorar erros que contenham', { exact: true })).toHaveCount(0)
  await card.getByRole('button', { name: 'Opções de API de pagamentos', exact: true }).click()
  await page.getByText('Avançado', { exact: true }).click()
  await page.getByLabel('Ignorar erros que contenham', { exact: true }).fill('EXPECTED TIMEOUT')
  await page.getByRole('button', { name: 'Salvar filtro', exact: true }).click()
  await expect(card.getByRole('button', { name: 'Encerrar', exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).__projects.find((p: any) => p.id === 'java-fixture').pid)).toBe(12340)
  await expect(card.locator('.activity-bar.ignored-error')).toHaveCount(1)
  await expect(card.locator('.activity-bar.error')).toHaveCount(1)
  await card.getByRole('button', { name: 'Console', exact: true }).click()
  await expect(page.locator('.log-line.log-ignored-error')).toContainText('Expected timeout')
  await expect(page.locator('.log-line.log-error')).toContainText('Genuine failure')
  const ignoredColor = await page.locator('.log-line.log-ignored-error .log-text').evaluate(el => getComputedStyle(el).color)
  await expect(card.locator('.activity-bar.ignored-error')).toHaveCSS('background-color', ignoredColor)
  await page.evaluate(() => (window as any).__TAURI_INTERNALS__.invoke('set_error_filter', { id: 'java-fixture', substring: '' }))
  await expect(page.locator('.log-line.log-ignored-error')).toHaveCount(0)
  await expect(page.locator('.log-line.log-error')).toHaveCount(2)
  await page.getByRole('button', { name: 'Limpar', exact: true }).click()
  await page.evaluate(() => (window as any).__TAURI_INTERNALS__.invoke('set_error_filter', { id: 'java-fixture', substring: 'expected timeout' }))
  await page.waitForTimeout(1100)
  await expect(page.locator('.log-line')).toHaveCount(0)
})

test('testes têm resultado e console próprios, cancelamento e configuração', async ({ page }) => {
  await mockBridge(page, fixtures.map(p => ({ ...p, testCommand: p.kind === 'Vue' ? '' : '.\\gradlew.bat test --no-daemon', testStatus: 'idle', testExitCode: null })))
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  const api = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  const vue = page.locator('.project-card').filter({ hasText: 'Painel administrativo' })
  await expect(vue.getByRole('button', { name: 'Testar', exact: true })).toBeDisabled()
  await expect(api.getByRole('button', { name: 'Testar', exact: true })).not.toHaveClass(/text-primary/)
  const neutralColor = await api.getByRole('button', { name: 'Formatar', exact: true }).evaluate(el => getComputedStyle(el).color)
  await expect(api.getByRole('button', { name: 'Testar', exact: true })).toHaveCSS('color', neutralColor)
  await api.getByRole('button', { name: 'Testar', exact: true }).click()
  await expect(page.locator('.console-header')).toContainText('Console de testes')
  await expect(page.locator('.console-toolbar code')).toContainText('gradlew.bat test')
  await expect(page.getByRole('log')).toContainText('fixture-test-output')
  await expect(page.locator('.console-state')).toContainText('Passou')
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await expect(api.getByRole('button', { name: 'Encerrar', exact: true })).toBeVisible()
  await api.getByRole('button', { name: 'Testar', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('fixture-test-failure')
  await expect(page.locator('.console-state')).toContainText('Falhou')
  await page.getByRole('button', { name: 'Executar testes', exact: true }).click()
  await expect(page.locator('.console-footer').getByRole('button', { name: 'Cancelar testes', exact: true })).toBeVisible()
  await expect(page.locator('.console-footer').getByRole('button', { name: 'Cancelar testes', exact: true })).toHaveClass(/bg-primary/)
  await expect(api.getByRole('button', { name: 'Cancelar testes', exact: true })).toHaveClass(/text-primary/)
  await page.locator('.console-footer').getByRole('button', { name: 'Cancelar testes', exact: true }).click()
  await expect(page.locator('.console-state')).toContainText('Cancelado')
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await expect(api.getByRole('button', { name: 'Testar', exact: true })).not.toHaveClass(/text-primary/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await vue.getByRole('button', { name: 'Opções de Painel administrativo' }).click()
  await page.getByText('Editar projeto', { exact: true }).click()
  await page.getByLabel('Comando de testes (opcional)', { exact: true }).fill('npm run test -- --run')
  await page.getByRole('button', { name: 'Salvar projeto', exact: true }).click()
  await expect(vue.getByRole('button', { name: 'Testar', exact: true })).toBeEnabled()
})

test('sino alterna notificações sem parar o projeto e mantém layout compacto', async ({ page }) => {
  await mockBridge(page)
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  const card = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  const activate = card.getByRole('button', { name: 'Ativar notificações de API de pagamentos', exact: true })
  await expect(activate).toHaveAttribute('aria-pressed', 'false')
  await activate.click()
  const deactivate = card.getByRole('button', { name: 'Desativar notificações de API de pagamentos', exact: true })
  await expect(deactivate).toHaveAttribute('aria-pressed', 'true')
  await expect(card.getByRole('button', { name: 'Encerrar', exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).__projects.find((p: any) => p.id === 'java-fixture').pid)).toBe(12340)
  await deactivate.click()
  await expect(activate).toHaveAttribute('aria-pressed', 'false')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

test('cadastro, edição e remoção de pasta com estado vazio', async ({ page }) => {
  await mockBridge(page, [])
  await page.goto('/')
  await expect(page.getByText('Nenhum projeto cadastrado')).toBeVisible()
  await page.getByRole('button', { name: 'Adicionar projeto', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Comando de execução')).toHaveValue('npm run dev')
  await dialog.getByLabel('Nome do projeto').fill('Meu frontend')
  await dialog.getByRole('button', { name: 'Salvar projeto' }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Opções de Meu frontend' }).click()
  await page.getByText('Editar projeto', { exact: true }).click()
  await page.getByLabel('Nome do projeto').fill('Frontend atualizado')
  await page.getByRole('button', { name: 'Salvar projeto' }).click()
  await expect(page.getByRole('heading', { name: 'Frontend atualizado' })).toBeVisible()
  await page.getByRole('button', { name: 'Opções de Frontend atualizado' }).click()
  await page.getByText('Remover da lista', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remover da lista' }).click()
  await expect(page.locator('.project-card')).toHaveCount(0)
})

test('execuções independentes, console, busca e temas persistentes', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ colorScheme: 'dark' })
  await mockBridge(page)
  await page.goto('/')
  await expect(page.locator('.project-card')).toHaveCount(3)
  await page.screenshot({ path: 'artifacts/runquor-dark.png', fullPage: true })
  const vue = page.locator('.project-card').filter({ hasText: 'Painel administrativo' })
  await vue.getByRole('button', { name: 'Executar' }).click()
  await expect(vue.locator('.state-pill')).toContainText('Iniciando')
  await expect(page.locator('.state-pill.active')).toHaveCount(3)
  await vue.getByRole('button', { name: 'Console' }).click()
  await expect(page.getByRole('log')).toContainText('Servidor disponível')
  await expect(page.getByRole('log')).toContainText('<script>texto seguro</script>')
  await expect(page.getByRole('log').locator('script')).toHaveCount(0)
  await page.getByRole('dialog').getByRole('button', { name: 'Encerrar', exact: true }).click()
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await expect(page.locator('.state-pill.active')).toHaveCount(2)
  await page.getByRole('button', { name: 'Parados', exact: true }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await page.getByRole('textbox', { name: 'Buscar projeto', exact: true }).fill('Kotlin')
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('textbox', { name: 'Buscar projeto', exact: true }).fill('')
  await page.getByRole('button', { name: 'Ativar tema claro' }).click()
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'artifacts/runquor-light.png', fullPage: true })
  await page.reload()
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/)
  expect(errors).toEqual([])
})

test('abas, fotos, branch e fonte Lexend', async ({ page }) => {
  await mockBridge(page, [])
  await page.goto('/')
  await page.getByRole('button', { name: 'Criar grupo' }).click()
  await page.getByLabel('Nome do grupo', { exact: true }).fill('Produto A')
  await page.getByRole('button', { name: 'Salvar grupo' }).click()
  await expect(page.getByRole('tab', { name: 'Produto A', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Adicionar projeto', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles(path.resolve('src-tauri/icons/32x32.png'))
  await expect(page.getByRole('img', { name: 'Foto do projeto', exact: true })).toBeVisible()
  await page.getByLabel('Marcador de prontidão (opcional)', { exact: true }).fill('SERVICE_READY')
  await page.getByRole('button', { name: 'Salvar projeto' }).click()
  await expect(page.locator('.project-card img')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Todos os projetos', exact: true }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Produto A', exact: true }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('button', { name: 'Renomear grupo' }).click()
  await page.getByLabel('Nome do grupo', { exact: true }).fill('Produto B')
  await page.getByRole('button', { name: 'Salvar grupo' }).click()
  await expect(page.getByRole('tab', { name: 'Produto B', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remover grupo', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remover grupo', exact: true }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  const font = await page.locator('h1').evaluate(el => getComputedStyle(el).fontFamily)
  expect(font).toContain('Lexend Variable')
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.fonts.check('12px "Lexend Variable"'))).toBe(true)
})

test('Spotless mostra sucesso e erro sem interromper a aplicação', async ({ page }) => {
  await mockBridge(page)
  await page.goto('/')
  const java = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  await expect(java.locator('.branch-line')).toContainText('feature/workspace')
  await java.getByRole('button', { name: 'Formatar', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('fixture-maintenance-success')
  await expect(page.getByRole('dialog')).toContainText('Concluído com sucesso')
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await expect(java.locator('.state-pill')).toContainText('Pronto')
  await java.getByRole('button', { name: 'Formatar', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('fixture-maintenance-error')
  await expect(page.getByRole('dialog')).toContainText('Falhou · código 7')
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await expect(java.locator('.state-pill')).toContainText('Pronto')
})

test('janela mínima sem overflow horizontal', async ({ page }) => {
  await mockBridge(page)
  await page.setViewportSize({ width: 850, height: 620 })
  await page.goto('/')
  await expect(page.locator('.project-card')).toHaveCount(3)
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }))
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.width)
  await page.screenshot({ path: 'artifacts/runquor-compact.png', fullPage: true })
})

test('layout compacto, header fixo e verde apenas com prontidão confirmada', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  const initial = Array.from({ length: 16 }, (_, i) => ({ ...fixtures[i % fixtures.length]!, id: `compact-${i}`, name: `Projeto ${i + 1}`, running: i === 1 || i === 2, status: i === 1 ? 'starting' : i === 2 ? 'ready' : 'stopped' }))
  await mockBridge(page, initial)
  await page.goto('/')
  await expect(page.locator('.project-card')).toHaveCount(16)
  await expect(page.locator('aside')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Console do primeiro projeto em execução' })).toHaveCount(0)
  for (const phrase of ['Seu workspace, sob controle.', 'Seus projetos organizados. Suas aplicações em movimento.', 'SEU CENTRO DE COMANDO', 'Menos terminais. Mais foco.', 'Um lugar para dar']) {
    await expect(page.getByText(phrase, { exact: false })).toHaveCount(0)
  }
  const stopped = page.locator('.project-card').filter({ has: page.getByRole('heading', { name: 'Projeto 1', exact: true }) })
  const starting = page.locator('.project-card.is-starting')
  const ready = page.locator('.project-card.is-ready')
  await expect(starting).toHaveCount(1)
  await expect(ready).toHaveCount(1)
  expect(await ready.evaluate(el => getComputedStyle(el).borderTopColor)).toBe('rgb(53, 213, 117)')
  expect(await ready.evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('2px')
  for (const card of [stopped, starting]) {
    expect(await card.evaluate(el => getComputedStyle(el).borderTopColor)).not.toBe('rgb(53, 213, 117)')
    await expect(card.locator('.text-success')).toHaveCount(0)
  }
  const bounds = await stopped.boundingBox()
  expect(bounds!.height).toBeLessThan(260)
  expect(bounds!.y).toBeLessThan(180)
  await page.evaluate(() => window.scrollTo(0, 550))
  expect((await page.locator('.topbar').boundingBox())!.y).toBe(0)
  await page.screenshot({ path: 'artifacts/runquor-dense-scroll.png' })
  await page.getByRole('button', { name: 'Ativar tema claro' }).click()
  await expect(ready).toHaveCSS('border-top-color', 'rgb(22, 163, 74)')
  await page.getByRole('button', { name: 'Sobre o Runquor' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('ponte VS Code, seção estreita, expansão e tema do editor', async ({ page }) => {
  await mockBridge(page)
  await page.addInitScript(() => {
    const win = window as any
    win.__RUNQUOR_ENV__ = { platform: 'vscode', dark: true, compact: true, version: '0.4.0' }
    win.__runquorRequests = []
    win.acquireVsCodeApi = () => ({ postMessage: (message: any) => {
      const request = structuredClone(message)
      void (async () => {
      win.__runquorRequests.push(request.command)
      let result
      if (!['expand', 'dock_right'].includes(request.command)) result = await win.__TAURI_INTERNALS__.invoke(request.command, request.args)
      win.postMessage({ type: 'runquor:response', id: request.id, result }, '*')
      })()
    } })
  })
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  await expect(page.locator('.project-card')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Ativar tema claro' })).toHaveCount(0)
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, width: innerWidth }))
  expect(sizes.scroll).toBeLessThanOrEqual(sizes.width)
  await page.getByRole('button', { name: 'Expandir painel' }).click()
  expect(await page.evaluate(() => (window as any).__runquorRequests)).toContain('expand')
  await expect(page.getByRole('button', { name: 'Fixar à direita' })).toHaveCount(0)
  const vue = page.locator('.project-card').filter({ hasText: 'Painel administrativo' })
  await expect(vue.locator('.reload-row')).toHaveCount(0)
  await vue.getByRole('button', { name: 'Executar', exact: true }).click()
  await expect(vue.locator('.state-pill')).toContainText('Iniciando')
  await expect(vue.locator('.reload-row')).toHaveCount(0)
  await expect(vue.locator('.state-pill')).toContainText('Pronto')
  await expect(vue.locator('.card-status')).toContainText('HMR nativo')
  await expect(vue.locator('.native-badge')).toHaveAttribute('title', 'Hot Module Replacement/ Hot Reload ativo')
  await expect(vue.locator('.reload-row')).toHaveCount(0)
  const aligned = await vue.evaluate(card => {
    const badge = card.querySelector('.native-badge')!.getBoundingClientRect()
    const ready = card.querySelector('.state-pill')!.getBoundingClientRect()
    return Math.abs((badge.top + badge.height / 2) - (ready.top + ready.height / 2)) < 2
  })
  expect(aligned, 'HMR e Pronto devem ocupar a mesma linha no painel estreito').toBe(true)
  await page.evaluate(() => { (window as any).__projects.find((p: any) => p.id === 'vue-fixture').reloadStatus = 'error' })
  await expect(vue.locator('.native-badge')).toBeVisible()
  await expect(vue.locator('.reload-row')).toHaveCount(0)
  await page.screenshot({ path: 'artifacts/runquor-vscode-sidebar.png', fullPage: true })
  await page.evaluate(() => window.postMessage({ type: 'runquor:theme', dark: false }, '*'))
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--light/)
  await vue.getByRole('button', { name: 'Encerrar', exact: true }).click()
  await vue.getByRole('button', { name: 'Opções de Painel administrativo' }).click()
  await page.getByText('Editar projeto', { exact: true }).click()
  await page.locator('.v-select').filter({ has: page.getByLabel('Recarga ao salvar no VS Code', { exact: true }) }).locator('.v-field').click()
  await page.getByRole('option', { name: 'Compilar / executar comando de recarga' }).click()
  await page.getByLabel('Comando de recarga / compilação (opcional)', { exact: true }).fill('npm run compile')
  await page.getByRole('button', { name: 'Salvar projeto' }).click()
  await vue.getByRole('button', { name: 'Opções de Painel administrativo' }).click()
  await page.getByText('Editar projeto', { exact: true }).click()
  await expect(page.getByLabel('Comando de recarga / compilação (opcional)', { exact: true })).toHaveValue('npm run compile')
})

test('reiniciar pelo card volta a iniciando antes de ficar verde', async ({ page }) => {
  await mockBridge(page)
  await page.goto('/')
  const java = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  const vue = page.locator('.project-card').filter({ hasText: 'Painel administrativo' })
  await expect(vue.getByRole('button', { name: 'Reiniciar projeto', exact: true })).toBeDisabled()
  await page.evaluate(() => { for (let i = 0; i < 60; i++) (window as any).__emitLine('java-fixture', true) })
  await expect(java.locator('.activity-bar')).toHaveCount(48)
  await expect(java.locator('.console-pulse')).toHaveClass(/error/)
  await java.getByRole('button', { name: 'Reiniciar projeto', exact: true }).click()
  await expect(java.locator('.state-pill')).toContainText('Iniciando')
  await expect(java).not.toHaveClass(/is-ready/)
  await expect(java.locator('.activity-bar')).toHaveCount(0)
  await expect(java.locator('.console-pulse')).toHaveCount(0)
  await page.evaluate(() => (window as any).__emitLine('java-fixture', false))
  await expect(java.locator('.activity-bar')).toHaveCount(1)
  await expect(java.locator('.activity-bar.error')).toHaveCount(0)
  await expect(java.locator('.console-pulse')).not.toHaveClass(/error/)
  await expect(java.locator('.state-pill')).toContainText('Pronto')
  await java.getByRole('button', { name: 'Console', exact: true }).click()
  await expect(page.getByRole('log')).toContainText('Reinício solicitado')
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Reiniciar projeto', exact: true })).toBeEnabled()
})

test('gráfico avança por linhas e pisca por erros com console fechado', async ({ page }) => {
  await mockBridge(page)
  await page.goto('/')
  const card = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  await expect(card).toBeVisible()
  await expect(card.locator('.console-pulse')).toHaveCount(0)
  await page.evaluate(() => (window as any).__emitLine('java-fixture', false))
  await expect(card.locator('.activity-bar')).toHaveCount(1)
  await expect(card.locator('.activity-bar')).toHaveCSS('background-color', 'rgb(77, 170, 252)')
  const expectedTime = await page.evaluate(() => new Date(1800000000000).toLocaleTimeString('pt-BR'))
  await expect(card.locator('.activity-bar')).toHaveAttribute('title', new RegExp(expectedTime))
  await expect(card.locator('.activity-caption, .activity-count')).toHaveCount(0)
  await expect(card.locator('.console-pulse')).not.toHaveClass(/error/)
  await page.evaluate(() => (window as any).__emitLine('java-fixture', true, 'reload'))
  await expect(card.locator('.activity-bar.error')).toHaveCount(1)
  await expect(card.locator('.console-pulse')).toHaveClass(/error/)
  await expect(card).toHaveClass(/is-ready/)
  await page.waitForTimeout(1300)
  await expect(card.locator('.activity-bar')).toHaveCount(2)
  await page.evaluate(() => { for (let i = 0; i < 60; i++) (window as any).__emitLine('java-fixture', false) })
  await expect(card.locator('.activity-bar')).toHaveCount(48)
  await expect(card.locator('.console-activity')).toHaveAttribute('aria-label', /62 linhas, 1 erros/)
  await expect(card.locator('.console-pulse')).not.toHaveClass(/error/)
  await page.screenshot({ path: 'artifacts/runquor-console-activity.png', fullPage: true })
})

test('novo grupo e mover projeto em execução sem parar', async ({ page }) => {
  await mockBridge(page)
  await page.addInitScript(() => {
    const win = window as any
    win.__RUNQUOR_ENV__ = { platform: 'vscode', dark: true, compact: true, version: '0.4.0' }
    win.__runquorRequests = []
    win.acquireVsCodeApi = () => ({ postMessage: (message: any) => {
      const request = structuredClone(message)
      void (async () => {
      win.__runquorRequests.push(request.command)
      let result
      if (!['expand', 'dock_right'].includes(request.command)) result = await win.__TAURI_INTERNALS__.invoke(request.command, request.args)
      win.postMessage({ type: 'runquor:response', id: request.id, result }, '*')
      })()
    } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'Criar grupo' }).click()
  await page.getByLabel('Nome do grupo', { exact: true }).fill('APIs')
  await page.getByRole('button', { name: 'Salvar grupo' }).click()
  await expect(page.getByRole('tab', { name: 'Sem grupo', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Adicionar pasta', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Adicionar existentes', exact: true }).click()
  await page.locator('.v-select').filter({ has: page.getByLabel('Projetos existentes', { exact: true }) }).locator('.v-field').click()
  await page.getByRole('option', { name: /API de pagamentos/ }).click()
  await page.getByRole('option', { name: /Painel administrativo/ }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Adicionar ao grupo', exact: true }).click()
  const card = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  await expect(page.locator('.project-card')).toHaveCount(2)
  await expect(card).toBeVisible()
  await expect(card.locator('.runtime')).toContainText('PID 12340')
  await card.getByRole('button', { name: 'Grupo de API de pagamentos: APIs' }).click()
  await page.locator('.v-select').filter({ has: page.getByLabel('Grupo de destino', { exact: true }) }).locator('.v-field').click()
  await page.getByRole('option', { name: 'Sem grupo', exact: true }).click()
  await page.getByRole('button', { name: 'Mover projeto', exact: true }).click()
  await expect(page.locator('.project-card')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Todos os projetos', exact: true }).click()
  await expect(card.locator('.runtime')).toContainText('PID 12340')
})

test('fontes, tokens nativos, customizações e alto contraste do VS Code', async ({ page }) => {
  await mockBridge(page)
  await page.addInitScript(() => {
    const win = window as any
    win.__RUNQUOR_ENV__ = { platform: 'vscode', dark: true, compact: true, version: '0.7.0' }
    win.acquireVsCodeApi = () => ({ postMessage: (message: any) => {
      const request = structuredClone(message)
      void win.__TAURI_INTERNALS__.invoke(request.command, request.args).then((result: unknown) => win.postMessage({ type: 'runquor:response', id: request.id, result }, '*'))
    } })
  })
  await page.setViewportSize({ width: 540, height: 850 })
  await page.goto('/')
  await page.evaluate(() => {
    const style = document.createElement('style'); style.id = 'test-host-theme'
    style.textContent = `:root {
      --vscode-font-family: Arial; --vscode-font-size: 14px; --vscode-font-weight: 400;
      --vscode-editor-font-family: "Courier New"; --vscode-editor-font-size: 17px; --vscode-editor-font-weight: 500;
      --vscode-sideBar-background: #181a20; --vscode-editor-background: #121418; --vscode-foreground: #e1e5ea;
      --vscode-button-background: #283952; --vscode-button-foreground: #ffffff; --vscode-button-hoverBackground: #344b6d;
      --vscode-textLink-foreground: #8ecbff; --vscode-focusBorder: #91bdff; --vscode-panel-border: #536172;
      --vscode-input-background: #252c36; --vscode-input-foreground: #f1f2f3; --vscode-input-border: #536172;
      --vscode-testing-iconPassed: #40dc80; --vscode-editorWarning-foreground: #eab940; --vscode-errorForeground: #ff7c85;
      --vscode-terminal-background: #10151a; --vscode-terminal-foreground: #ddeeff; --vscode-terminal-ansiRed: #ff8899;
      --vscode-descriptionForeground: #b0b7bf; --vscode-menu-background: #202934; --vscode-menu-foreground: #eeeeff;
    }`
    document.head.append(style)
    document.body.className = 'vscode-dark'; document.body.dataset.vscodeThemeId = 'Test Dark'
  })
  const app = page.locator('.v-application')
  const add = page.getByRole('button', { name: 'Adicionar projeto', exact: true })
  const card = page.locator('.project-card').first()
  await expect(card).toHaveCSS('background-color', 'rgb(24, 26, 32)')
  await expect(app).toHaveCSS('font-family', 'Arial')
  await expect(card.locator('h3')).toHaveCSS('font-size', '14px')
  await expect(add).toHaveCSS('background-color', 'rgb(40, 57, 82)')
  await expect(add).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(page.locator('.group-tabs .v-tab').first()).toHaveCSS('color', 'rgb(142, 203, 255)')
  await expect(card.locator('.command-line code')).toHaveCSS('font-family', '"Courier New"')
  await expect(card.locator('.command-line code')).toHaveCSS('font-size', '11px')
  await expect(page.locator('.search .v-field')).toHaveCSS('background-color', 'rgb(37, 44, 54)')
  await card.getByRole('button', { name: 'Executar', exact: true }).click()
  await card.getByRole('button', { name: 'Console', exact: true }).click()
  await expect(page.getByRole('log')).toHaveCSS('background-color', 'rgb(16, 21, 26)')
  await expect(page.getByRole('log')).toHaveCSS('font-size', '11px')
  await expect(page.locator('.log-error>span:last-child')).toHaveCSS('color', 'rgb(255, 136, 153)')
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  await page.screenshot({ path: 'artifacts/runquor-native-dark.png', fullPage: true, animations: 'disabled' })
  // Same theme family: a settings/customization update must apply without a bridge message.
  await page.evaluate(() => {
    const style = document.getElementById('test-host-theme')!
    style.textContent = style.textContent!.replace('#181a20', '#252933').replace('14px', '16px')
  })
  await expect(card).toHaveCSS('background-color', 'rgb(37, 41, 51)')
  await expect(card.locator('h3')).toHaveCSS('font-size', '16px')
  await page.evaluate(() => {
    const style = document.getElementById('test-host-theme')!
    style.textContent = style.textContent!.replace('#252933', '#ffffff').replace('#e1e5ea', '#101010')
      .replace('#283952', '#0f3f7b').replace('#8ecbff', '#004488') + ':root { --vscode-contrastBorder: #000000; }'
    document.body.className = 'vscode-high-contrast-light'; document.body.dataset.vscodeThemeId = 'Test HC Light'
    window.postMessage({ type: 'runquor:theme', dark: false }, '*')
  })
  await expect(app).toHaveClass(/v-theme--light/)
  await expect(card).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await expect(add).toHaveCSS('background-color', 'rgb(15, 63, 123)')
  await expect(page.locator('.project-card').last()).toHaveCSS('border-top-color', 'rgb(64, 220, 128)')
  await card.getByRole('button', { name: 'Encerrar', exact: true }).click()
  await page.mouse.move(0, 0)
  await expect(card).toHaveCSS('border-top-color', 'rgb(0, 0, 0)')
  await page.screenshot({ path: 'artifacts/runquor-native-high-contrast.png', fullPage: true })
})

test('console lateral compacto, metadados opcionais e colapso sem perder o texto', async ({ page }) => {
  await mockBridge(page)
  await page.addInitScript(() => {
    const win = window as any
    win.__RUNQUOR_ENV__ = { platform: 'vscode', dark: true, compact: true, version: '0.8.1' }
    win.acquireVsCodeApi = () => ({ postMessage: (message: any) => {
      const request = structuredClone(message)
      void win.__TAURI_INTERNALS__.invoke(request.command, request.args).then((result: unknown) => win.postMessage({ type: 'runquor:response', id: request.id, result }, '*'))
    } })
  })
  await page.setViewportSize({ width: 540, height: 950 })
  await page.goto('/')
  await page.evaluate(() => {
    const win = window as any
    const details = ['org.hibernate.exception.JDBCConnectionException: Cannot acquire JDBC connection', '    at org.hibernate.engine.jdbc.spi.SqlExceptionHelper.veryLongStackTraceMethod(SqlExceptionHelper.java:123)', 'Caused by: java.sql.SQLException: Connection is not available, request timed out after 30020ms', '    ... 14 common frames omitted']
    const texts = ['2026-12-21T11:57:53.000-03:00 INFO Started application', '2026-12-21T11:57:54.000-03:00 ERROR HikariPool-1: Connection is not available', ...details, '2026-12-21T11:57:55.000-03:00 ERROR HikariPool-1: Connection is not available', ...details]
    win.__logs['java-fixture'] = texts.map((text, index) => ({ seq: index + 1, time: 1800000000000 + index * 1000, stream: 'stdout', text, isError: index > 0 }))
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (text: string) => { win.__copiedConsole = text } })
  })
  await page.locator('.project-card').filter({ hasText: 'API de pagamentos' }).getByRole('button', { name: 'Console', exact: true }).click()
  const log = page.getByRole('log')
  await expect(log).toHaveCSS('font-size', '11px')
  await expect(log.locator('time')).toHaveCount(0)
  await expect(log.locator('.log-entry')).toHaveCount(2)
  await expect(log.getByRole('button', { name: 'Expandir mensagem: 10 linhas' })).toContainText('×2')
  await expect(log.locator('.log-details')).toHaveCount(0)
  await expect.poll(async () => log.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(520)
  const bounds = await log.evaluate(el => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, viewportWidth: innerWidth, viewportHeight: innerHeight, indent: el.querySelector('.log-text')!.getBoundingClientRect().left - el.getBoundingClientRect().left }))
  expect(bounds.width).toBeGreaterThan(bounds.viewportWidth - 20)
  expect(bounds.height).toBeGreaterThan(bounds.viewportHeight * .7)
  expect(bounds.indent).toBeLessThan(20)
  await log.getByRole('button', { name: 'Expandir mensagem: 10 linhas' }).click()
  await expect(log.locator('.log-details')).toContainText('Caused by: java.sql.SQLException')
  await page.getByRole('button', { name: 'Recolher', exact: true }).click()
  await expect(log.locator('.log-details')).toHaveCount(0)
  await page.getByRole('button', { name: 'Copiar', exact: true }).click()
  expect(await page.evaluate(() => (window as any).__copiedConsole)).toContain('veryLongStackTraceMethod')
  await page.getByRole('button', { name: 'Expandir', exact: true }).click()
  await expect(log.locator('.log-details')).toBeVisible()
  await page.getByRole('button', { name: 'Horários', exact: true }).click()
  await expect(log.locator('time')).toHaveCount(11)
  await page.getByRole('button', { name: 'Horários', exact: true }).click()
  await page.getByRole('button', { name: 'Diminuir fonte do console' }).click()
  await expect(log).toHaveCSS('font-size', '10px')
  await page.getByRole('button', { name: 'Aumentar fonte do console' }).click()
  await expect(log).toHaveCSS('font-size', '11px')
  await page.getByRole('button', { name: 'Quebrar linhas', exact: true }).click()
  await expect(log).toHaveClass(/no-wrap/)
  expect(await log.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)
  await page.getByRole('button', { name: 'Quebrar linhas', exact: true }).click()
  await page.getByRole('button', { name: 'Ir para o final do console' }).click()
  await page.screenshot({ path: 'artifacts/runquor-console-compact-expanded.png', fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: 'Recolher', exact: true }).click()
  await page.screenshot({ path: 'artifacts/runquor-console-compact-collapsed.png', fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await log.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(300)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: 'artifacts/runquor-console-compact-narrow.png', animations: 'disabled' })
  await page.getByRole('button', { name: 'Limpar', exact: true }).click()
  await expect(log.locator('.console-empty')).toBeVisible()
})

test('aviso compacto diferencia reinício recomendado de HMR e some após reiniciar', async ({ page }) => {
  await mockBridge(page, fixtures.map(p => ({ ...p, running: p.kind !== 'Kotlin', pid: p.kind === 'Vue' ? 4321 : p.pid, startedAt: p.kind === 'Vue' ? Date.now() - 20000 : p.startedAt, changes: { count: 1, files: [p.kind === 'Java' ? 'src/Main.java' : 'src/App.vue'], changedAt: Date.now(), status: p.kind === 'Vue' ? 'native' : 'restart', needsRestart: p.kind !== 'Vue', reason: p.kind === 'Vue' ? 'HMR ativo; confirme no console.' : 'Arquivos alterados. Reinício recomendado.' } })))
  await page.addInitScript(() => {
    const win = window as any
    win.__RUNQUOR_ENV__ = { platform: 'vscode', dark: true, compact: true, version: '0.9.0' }
    win.acquireVsCodeApi = () => ({ postMessage: (message: any) => {
      const request = structuredClone(message)
      void win.__TAURI_INTERNALS__.invoke(request.command, request.args).then((result: unknown) => win.postMessage({ type: 'runquor:response', id: request.id, result }, '*'))
    } })
  })
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  const java = page.locator('.project-card').filter({ hasText: 'API de pagamentos' })
  const vue = page.locator('.project-card').filter({ hasText: 'Painel administrativo' })
  const kotlin = page.locator('.project-card').filter({ hasText: 'Serviço de notificações' })
  const alert = java.getByRole('button', { name: 'Projeto alterado: reinício recomendado' })
  await expect(alert).toBeVisible()
  await expect(alert).not.toHaveAttribute('title')
  await expect(vue.getByRole('button', { name: 'Projeto alterado: HMR ativo' })).toBeVisible()
  await expect(kotlin.locator('.change-indicator')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.screenshot({ path: 'artifacts/runquor-project-changes.png', fullPage: true, animations: 'disabled' })
  await alert.hover()
  await expect(page.locator('.v-tooltip.v-overlay--active')).toHaveCount(1)
  await expect(page.getByRole('tooltip', { name: /Arquivos alterados/ })).toContainText('Reinício recomendado')
  await expect(page.getByRole('tooltip', { name: /Arquivos alterados/ })).toContainText('src/Main.java')
  await page.evaluate(() => { const p = (window as any).__projects.find((p: any) => p.id === 'java-fixture'); p.changes = { ...p.changes, status: 'compile-error', needsRestart: false, reason: 'A recompilação falhou.' } })
  await expect(java.getByRole('button', { name: 'Projeto alterado: erro na recarga' })).toHaveClass(/reload-error/)
  await page.evaluate(() => { const p = (window as any).__projects.find((p: any) => p.id === 'java-fixture'); p.changes = { ...p.changes, status: 'pending', needsRestart: false, reason: 'Recarga pendente.' } })
  await expect(java.getByRole('button', { name: 'Projeto alterado: recarga pendente' })).toBeVisible()
  await java.getByRole('button', { name: 'Reiniciar projeto', exact: true }).click()
  await expect(java.locator('.change-indicator')).toHaveCount(0)
})
