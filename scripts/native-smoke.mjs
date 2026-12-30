import { chromium } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import net from 'node:net'

if (process.env.RUNQUOR_HIDDEN_TESTS !== '1') throw new Error('Run native tests through npm run test:native to keep windows isolated.')

// Only these temporary projects and their own process trees are modified.
const root = await mkdtemp(path.join(tmpdir(), 'Runquor smoke '))
const token = Date.now().toString()
const group = `Validação ${token}`
const ids = [`native-vue-${token}`, `native-spring-${token}`]
const executable = path.resolve('src-tauri/target/release/runquor.exe')
const errors = []
let app, browser, page
let registered = [], createdGroup = false
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const invoke = (command, args = {}) => page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), { command, args })
const probe = net.createServer()
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
const debugPort = probe.address().port
await new Promise(resolve => probe.close(resolve))

async function launch() {
  app = spawn(executable, [], { windowsHide: true, stdio: 'ignore', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${debugPort} --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling` } })
  browser = undefined; page = undefined
  for (let i = 0; i < 80; i++) {
    try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`); break } catch { await sleep(250) }
  }
  assert.ok(browser, 'WebView2 did not start')
  for (let i = 0; i < 40; i++) {
    page = browser.contexts()[0].pages().find(p => p.url().includes('tauri.localhost') || p.url().startsWith('tauri:'))
    if (page) break
    await sleep(250)
  }
  assert.ok(page, 'App page missing')
  page.on('pageerror', e => errors.push(e.message))
  await page.waitForSelector('h1')
  assert.equal(await invoke('plugin:app|identifier'), 'com.runquor.validation', 'Native smoke requires the isolated validation build')
}
async function closeNormally() {
  await requestClose()
  for (let i = 0; i < 80 && app.exitCode === null; i++) await sleep(100)
  assert.notEqual(app.exitCode, null, 'App did not close normally')
  await browser?.close().catch(() => {})
  page = undefined
  await sleep(300)
}
const windowHelpers = `
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public class RunquorDialog {
 public delegate bool Callback(IntPtr window,IntPtr data);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr OpenDesktop(string name,uint flags,bool inherit,uint access);
 [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr handle);
 [DllImport("user32.dll")] static extern bool EnumDesktopWindows(IntPtr desktop,Callback callback,IntPtr data);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr window,StringBuilder text,int length);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hwnd,out uint pid);
 [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd,uint msg,IntPtr w,IntPtr l);
 public static IntPtr FindOwned(uint owner,string title) {
  string name=Environment.GetEnvironmentVariable("RUNQUOR_TEST_DESKTOP");
  if(String.IsNullOrEmpty(name))throw new Exception("Private test desktop required");
  IntPtr desktop=OpenDesktop(name.Substring(name.LastIndexOf('\\\\')+1),0,false,0x41);
  if(desktop==IntPtr.Zero)throw new Exception("Private desktop not available");
  IntPtr found=IntPtr.Zero;
  try {EnumDesktopWindows(desktop,(window,data)=>{uint pid;GetWindowThreadProcessId(window,out pid);if(pid!=owner)return true;var text=new StringBuilder(512);GetWindowText(window,text,512);if(title==null?text.ToString().StartsWith("Runquor"):text.ToString()==title){found=window;return false;}return true;},IntPtr.Zero);}finally{CloseDesktop(desktop);}
  return found;
 }
}
'@
`
async function requestClose() {
  const title=JSON.parse(await readFile('src-tauri/tauri.validation.conf.json','utf8')).app.windows[0].title
  const result=spawnSync('powershell.exe',['-NoProfile','-Command',`${windowHelpers}\n$hwnd=[RunquorDialog]::FindOwned(${app.pid},'${title.replaceAll("'","''")}');if($hwnd -eq [IntPtr]::Zero){throw 'Test window not found'};[void][RunquorDialog]::SendMessage($hwnd,0x10,[IntPtr]::Zero,[IntPtr]::Zero)`],{windowsHide:true,encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
}
async function waitFor(test, message) {
  for (let i = 0; i < 100; i++) { const result = await test(); if (result) return result; await sleep(100) }
  throw new Error(message)
}
const fixtureSource = `
const { spawn } = require('node:child_process');
const http = require('node:http');
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true });
console.log('CHILD_PID=' + child.pid);
console.log('ARGUMENT=' + process.argv[2]);
console.log('Preparing fixture...');
console.error('fixture-stderr-ok');
setTimeout(() => http.createServer((req,res) => res.end('runquor-ok')).listen(0, '127.0.0.1', function () {
  console.log('READY_PORT=' + this.address().port);
  console.log(process.argv[2] === 'spring' ? 'Tomcat started on port '+this.address().port+' (http) with context path ""' : 'Local: http://127.0.0.1:'+this.address().port+'/');
  console.log(process.argv[2] === 'spring' ? 'Started FixtureApplicationKt in 2.5 seconds (process running for 3.1)' : 'VITE v7.0.0 ready in 2500 ms');
  console.log('FIXTURE_READY');
}), 2500);
`
try {
  assert.equal(spawnSync('git', ['init', '--initial-branch=feature/native-smoke', root], { windowsHide: true }).status, 0)
  for (const [key, value] of [['user.name','Runquor Test'],['user.email','test@example.invalid'],['commit.gpgsign','false'],['core.hooksPath','.no-hooks']]) assert.equal(spawnSync('git',['-C',root,'config',key,value],{windowsHide:true}).status,0)
  const photo = 'data:image/png;base64,' + (await readFile('src-tauri/icons/32x32.png')).toString('base64')
  const configs = []
  for (let i = 0; i < 2; i++) {
    const folder = path.join(root, i ? 'Spring fixture' : 'Vue fixture')
    await mkdir(folder)
    await writeFile(path.join(folder, 'package.json'), JSON.stringify({ name: 'runquor-fixture', private: true, scripts: { dev: 'node runner.cjs', format: 'node format.cjs', test: 'node tests.cjs' } }))
    await writeFile(path.join(folder, 'runner.cjs'), fixtureSource)
    await writeFile(path.join(folder, 'format.cjs'), "console.log('fixture-maintenance-output'); process.exit(process.argv.includes('--fail') ? 7 : 0)")
    await writeFile(path.join(folder, 'tests.cjs'), "console.log('fixture-tests-output'); process.exit(process.argv.includes('--fail') ? 7 : 0)")
    configs.push({ id: ids[i], name: i ? 'Spring temporário' : 'Vue temporário', path: folder, command: `npm run dev -- "${i ? 'spring' : 'argument with spaces'}"`, kind: i ? 'Kotlin' : 'Vue', group, photo: i ? '' : photo, readyMarker: '', testCommand: i ? 'node tests.cjs --fail' : '', maintenanceCommand: i ? 'node format.cjs --fail --spotless-fixture' : 'npm run format' })
  }
  await launch()
  await invoke('change_group', { oldName: null, name: group }); createdGroup = true
  for (const config of configs) { await invoke('save_project', { project: config }); registered.push(config.id) }
  await page.reload()
  await page.getByRole('tab', { name: group, exact: true }).waitFor()
  await page.getByRole('tab', { name: group, exact: true }).click()
  await page.getByRole('button', { name: 'Selecionar projetos', exact: true }).click()
  for (const config of configs) await page.getByRole('checkbox', { name: `Selecionar ${config.name}`, exact: true }).check()
  await page.locator('.git-selection-bar').getByRole('button', { name: 'Commit', exact: true }).click()
  await page.getByRole('textbox', { name: 'Mensagem do commit' }).fill('Native Git integration')
  assert.equal(await page.locator('.git-repo').count(),1,'Shared repository was not grouped')
  await page.getByRole('button', { name: 'Marcar todos', exact: true }).click()
  await page.getByRole('button', { name: 'Commitar · 1', exact: true }).click()
  await page.locator('.git-repo').getByText(/criado/).waitFor()
  assert.equal(spawnSync('git',['-C',root,'log','-1','--format=%s'],{windowsHide:true}).stdout.toString().trim(),'Native Git integration')
  await page.getByRole('button', { name: 'Fechar Git', exact: true }).click()
  await page.getByRole('button', { name: 'Cancelar seleção', exact: true }).click()
  for (const config of configs) {
    const card = page.locator('.project-card').filter({ hasText: config.name })
    await card.getByRole('button', { name: 'Executar', exact: true }).click()
    assert.equal((await invoke('list_projects')).find(p => p.id === config.id).status, 'starting')
  }
  const runtime = []
  for (const config of configs) {
    await waitFor(async () => (await invoke('list_projects')).find(p => p.id === config.id).status === 'ready', 'Readiness was not detected')
    const logs = await invoke('read_logs', { id: config.id, after: 0 })
    const port = Number(logs.find(l => l.text.startsWith('READY_PORT='))?.text.split('=')[1])
    const child = Number(logs.find(l => l.text.startsWith('CHILD_PID='))?.text.split('=')[1])
    assert.ok(port && child); runtime.push({ port, child })
    const current=(await invoke('list_projects')).find(p=>p.id===config.id)
    assert.equal(current.url,`http://${config.kind==='Kotlin'?'localhost':'127.0.0.1'}:${port}/`)
    await page.locator('.project-card').filter({hasText:config.name}).getByRole('link',{name:`Abrir ${config.name} no navegador`}).waitFor()
    assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(), 'runquor-ok')
    assert.ok(logs.some(l => l.stream === 'stderr' && l.text.includes('fixture-stderr-ok')))
  }
  await page.screenshot({ path: 'artifacts/runquor-native-projects.png' })
  const filteredCard = page.locator('.project-card').filter({ hasText: configs[0].name })
  const filterPid = (await invoke('list_projects')).find(p => p.id === configs[0].id).pid
  await filteredCard.getByRole('button', { name: `Opções de ${configs[0].name}`, exact: true }).click()
  await page.getByText('Avançado', { exact: true }).click()
  await page.getByLabel('Ignorar erros que contenham', { exact: true }).fill('STDERR-OK')
  await page.getByRole('button', { name: 'Salvar filtro', exact: true }).click()
  await waitFor(async () => (await invoke('list_projects')).find(p => p.id === configs[0].id).ignoredErrorSubstring === 'STDERR-OK', 'Advanced filter was not saved')
  configs[0].ignoredErrorSubstring = 'STDERR-OK'
  const filtered = (await invoke('read_logs', { id: configs[0].id, after: 0 })).find(line => line.text === 'fixture-stderr-ok')
  assert.equal(filtered.isIgnoredError, true)
  assert.equal(filtered.isError, false)
  assert.equal((await invoke('list_projects')).find(p => p.id === configs[0].id).pid, filterPid)
  await filteredCard.getByRole('button', { name: 'Console', exact: true }).click()
  await page.locator('.log-line.log-ignored-error').getByText('fixture-stderr-ok', { exact: true }).waitFor()
  await page.screenshot({ path: 'artifacts/runquor-native-error-filter.png' })
  await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  assert.equal(spawnSync('git', ['-C', root, 'symbolic-ref', 'HEAD', 'refs/heads/feature/switched'], { windowsHide: true }).status, 0)
  assert.equal((await invoke('list_projects')).find(p => p.id === ids[0]).branch, 'feature/switched')
  for (let i = 0; i < 2; i++) {
    const card = page.locator('.project-card').filter({ hasText: configs[i].name })
    await card.getByRole('button', { name: i ? 'Formatar' : 'Formatar', exact: true }).click()
    await page.getByRole('log').getByText('fixture-maintenance-output', { exact: true }).waitFor()
    await waitFor(async () => (await invoke('list_projects')).find(p => p.id === ids[i]).maintenanceStatus === (i ? 'error' : 'success'), 'Maintenance result missing')
    const view = (await invoke('list_projects')).find(p => p.id === ids[i])
    assert.equal(view.maintenanceExitCode, i ? 7 : 0); assert.equal(view.status, 'ready')
    await page.waitForTimeout(350)
    await page.screenshot({ path: `artifacts/runquor-native-maintenance-${i}.png` })
    await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  }
  for (let i = 0; i < configs.length; i++) {
    const config = configs[i]
    const card = page.locator('.project-card').filter({ hasText: config.name })
    const before = (await invoke('list_projects')).find(p => p.id === config.id)
    await card.getByRole('button', { name: 'Testar', exact: true }).click()
    await page.getByRole('log').getByText('fixture-tests-output', { exact: true }).waitFor()
    await waitFor(async () => (await invoke('list_projects')).find(p => p.id === config.id).testStatus === (i ? 'error' : 'success'), 'Test result missing')
    const after = (await invoke('list_projects')).find(p => p.id === config.id)
    assert.equal(after.testExitCode, i ? 7 : 0)
    assert.equal(after.pid, before.pid)
    assert.equal(after.status, 'ready')
    await page.getByRole('button', { name: 'Fechar console', exact: true }).click()
  }
  // Do not invoke modal confirmation dialogs on the user's input desktop.
  // Stop only the registered fixtures, verify their descendants, then close without a dialog.
  for (const config of configs) await invoke('stop_project',{id:config.id})
  await closeNormally()
  await browser?.close().catch(() => {})
  page = undefined
  for (const { port, child } of runtime) {
    await waitFor(() => { try { process.kill(child, 0); return false } catch { return true } }, 'Child survived window close')
    await assert.rejects(fetch(`http://127.0.0.1:${port}`), 'Server survived window close')
  }
  await launch()
  const restored = await invoke('list_projects')
  assert.equal(restored.find(p => p.id === configs[0].id).ignoredErrorSubstring, 'STDERR-OK')
  assert.ok((await invoke('list_groups')).includes(group))
  for (const config of configs) { const p = restored.find(p => p.id === config.id); assert.equal(p.group, group); assert.equal(p.photo, config.photo); assert.equal(p.status, 'stopped') }
  configs[0].readyMarker = 'FIXTURE_READY'
  await invoke('save_project', { project: configs[0] })
  await invoke('start_project', { id: ids[0] })
  assert.equal((await invoke('list_projects')).find(p => p.id === ids[0]).status, 'starting')
  await waitFor(async () => (await invoke('list_projects')).find(p => p.id === ids[0]).status === 'ready', 'Custom marker did not mark readiness')
  await invoke('stop_project', { id: ids[0] })
  assert.deepEqual(errors, [])
  console.log('Native smoke passed on isolated desktop: readiness, URLs, simultaneous servers, maintenance/tests, branch, photos/groups persistence, fixture descendant cleanup and window close without modal dialogs.')
} finally {
  if (!page && registered.length) { try { await launch() } catch {} }
  if (page) {
    for (const id of registered) {
      await invoke('stop_project', { id }).catch(() => {})
      await invoke('stop_maintenance', { id }).catch(() => {})
      await invoke('stop_tests', { id }).catch(() => {})
      await invoke('remove_project', { id }).catch(() => {})
    }
    if (createdGroup) await invoke('change_group', { oldName: group, name: null }).catch(() => {})
    await closeNormally().catch(() => {})
  }
  await browser?.close().catch(() => {})
  if (app && app.exitCode === null) { app.kill(); await sleep(500) }
  await rm(root, { recursive: true, force: true })
}
