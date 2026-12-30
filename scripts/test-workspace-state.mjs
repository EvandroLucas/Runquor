import { downloadAndUnzipVSCode } from '@vscode/test-electron'
import { mkdtemp, mkdir, rm, access, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

if (process.env.RUNQUOR_HIDDEN_TESTS !== '1') throw new Error('Use npm run test:workspace-state so test windows stay on an isolated desktop.')

const root = await mkdtemp(path.join(tmpdir(), 'Runquor workspace state '))
await mkdir(path.join(root, 'profile', 'User'), { recursive: true })
await writeFile(path.join(root, 'profile', 'User', 'settings.json'), JSON.stringify({ 'window.confirmBeforeClose': 'never' }))
for (const name of ['A','B']) await mkdir(path.join(root, name))
const extensions=path.join(root,'extensions')
const driver=path.join(extensions,'runquor-test.workspace-state-1.0.0')
await mkdir(driver,{recursive:true})
await writeFile(path.join(driver,'package.json'),JSON.stringify({name:'workspace-state',publisher:'runquor-test',version:'1.0.0',engines:{vscode:'^1.106.0'},main:'driver.cjs',activationEvents:['onStartupFinished'],extensionDependencies:['runquor-local.runquor']}))
await writeFile(path.join(driver,'driver.cjs'),`const vscode=require('vscode');const fs=require('node:fs/promises');exports.activate=async()=>{let result;try{await require(${JSON.stringify(path.resolve('vscode/tests/workspace-state.cjs'))}).run();result={ok:true}}catch(error){result={ok:false,error:String(error.stack||error)}}await fs.writeFile(process.env.RUNQUOR_STATE_RESULT,JSON.stringify(result));setTimeout(()=>vscode.commands.executeCommand('workbench.action.quit'),100)}`)
let executable = process.env.RUNQUOR_VSCODE_EXECUTABLE || path.join(process.env.LOCALAPPDATA || '', 'Programs/Microsoft VS Code/Code.exe')
try { await access(executable) } catch(error) { if (process.env.RUNQUOR_VSCODE_EXECUTABLE || !process.env.CI) throw error; executable = await downloadAndUnzipVSCode('stable') }
delete process.env.ELECTRON_RUN_AS_NODE
delete process.env.VSCODE_IPC_HOOK_CLI
try {
  for (const phase of ['A-initial','B-initial','A-restored','B-restored','B-all-restored']) {
    // Normal editor + test driver: extensionTestsPath deliberately disables VS Code persistence.
    const resultPath=path.join(root,`${phase}.json`)
    const child=spawn(executable,[path.join(root,phase[0]),'--extensionDevelopmentPath',path.resolve('vscode'),'--user-data-dir',path.join(root,'profile'),'--extensions-dir',extensions,'--disable-workspace-trust','--skip-welcome','--skip-release-notes','--disable-gpu','--no-sandbox','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-background-timer-throttling'],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,RUNQUOR_STATE_PHASE:phase,RUNQUOR_STATE_RESULT:resultPath}})
    let output=''
    const capture=chunk=>{output=(output+chunk.toString()).slice(-16000)}
    child.stdout.on('data',capture);child.stderr.on('data',capture)
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(new Error(`Editor did not exit: ${phase}\n${output}`)),45000)
      child.once('error',error=>{clearTimeout(timeout);reject(error)})
      child.once('exit',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error(`Editor exited ${code}: ${phase}\n${output}`))})
    })
    const result=JSON.parse(await readFile(resultPath,'utf8'))
    if(!result.ok)throw new Error(`${phase}: ${result.error}\n${output}`)
    console.log(`WORKSPACE STATE PASS: ${phase}`)
  }
  console.log('WORKSPACE STATE PASS: two separate folders, five real VS Code sessions, view recreation, rename/removal, invalid values and All projects persistence.')
} finally {
  // Only the exact temporary profile/workspaces created by mkdtemp above.
  await new Promise(resolve => setTimeout(resolve, 1200))
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
}
