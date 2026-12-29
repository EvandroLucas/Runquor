import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const root = await mkdtemp(path.join(tmpdir(), 'Runquor engine '))
const fixture = path.join(root, 'fixture')
await mkdir(fixture)
await writeFile(path.join(fixture, 'runner.cjs'), `const {spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true});console.log('CHILD='+c.pid);console.log('RUNQUOR_READY');setInterval(()=>{},1000)`)
await writeFile(path.join(fixture, 'tester.cjs'), `const fs=require('fs');const mode=fs.existsSync('test-mode.txt')?fs.readFileSync('test-mode.txt','utf8'):'success';console.log('TEST_OUTPUT='+mode);if(mode==='hang'){const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true});console.log('TEST_CHILD='+c.pid);setInterval(()=>{},1000)}else setTimeout(()=>process.exit(mode==='fail'?7:0),300)`)
function client(owner) {
  const child = spawn(path.resolve('vscode/bin/runquor-engine.exe'), [path.join(root, 'projects.json'), ...(owner ? [String(owner.pid)] : [])], { windowsHide: true, stdio: 'pipe' })
  let id = 0; const pending = new Map()
  createInterface({ input: child.stdout }).on('line', line => { const response = JSON.parse(line); const request = pending.get(response.id); if(request){clearTimeout(request.timer);pending.delete(response.id);response.error?request.reject(new Error(response.error)):request.resolve(response.result)} })
  child.stderr.on('data', data => process.stderr.write(data))
  const request = (command, args = {}) => new Promise((resolve,reject)=>{const next=++id;const timer=setTimeout(()=>reject(new Error('Engine timeout')),5000);pending.set(next,{resolve,reject,timer});child.stdin.write(JSON.stringify({id:next,command,args})+'\n')})
  const close = async()=>{child.stdin.end();await new Promise(resolve=>{if(child.exitCode!==null || child.signalCode!==null)resolve();else child.once('exit',resolve)})}
  return { child, request, close }
}
const a=client(), b=client()
const waitFor=async(test)=>{for(let i=0;i<100;i++){if(await test())return;await new Promise(r=>setTimeout(r,100))}throw new Error('Condition timed out')}
try {
  await Promise.all([a.request('change_group',{name:'A'}),b.request('change_group',{name:'B'})])
  assert.deepEqual((await a.request('list_groups')).sort(),['A','B'])
  const project={id:'fixture',name:'Fixture',path:fixture,command:'node runner.cjs',kind:'Outro',group:'A',photo:'',readyMarker:'',maintenanceCommand:'echo format',testCommand:'node tester.cjs'}
  await a.request('save_project',{project})
  const imported=await b.request('import_registry',{registry:[{...project,id:'duplicate'}]})
  assert.equal(imported.added,0)
  await a.request('start_project',{id:project.id})
  await assert.rejects(b.request('start_project',{id:project.id}),/outra janela/)
  assert.equal((await b.request('list_projects'))[0].status,'external')
  await assert.rejects(b.request('remove_project',{id:project.id}),/Encerre/)
  await assert.rejects(b.request('save_project',{project}),/Encerre/)
  await a.request('start_maintenance',{id:project.id})
  await waitFor(async()=> (await a.request('list_projects'))[0].maintenanceStatus==='success')
  await waitFor(async()=> (await a.request('list_projects'))[0].status==='ready')
  const beforeBell=(await a.request('list_projects'))[0].pid
  await a.request('set_notifications',{id:project.id,enabled:true})
  assert.equal((await b.request('list_projects'))[0].notificationsEnabled,true,'Bell preference was not persisted across engines')
  assert.equal((await a.request('list_projects'))[0].pid,beforeBell,'Bell stopped the application')
  await a.request('set_notifications',{id:project.id,enabled:false})
  await assert.rejects(a.request('set_notifications',{id:project.id,enabled:'true'}))
  await a.request('set_error_filter',{id:project.id,substring:'Fixture expected'})
  assert.equal((await b.request('list_projects'))[0].ignoredErrorSubstring,'Fixture expected')
  assert.equal((await a.request('list_projects'))[0].pid,beforeBell,'Advanced filter stopped the application')
  await a.request('set_error_filter',{id:project.id,substring:''})
  await assert.rejects(a.request('set_error_filter',{id:project.id,substring:'invalid\nfilter'}))
  await a.request('start_tests',{id:project.id})
  assert.equal((await a.request('list_projects'))[0].testStatus,'running')
  assert.equal((await b.request('list_projects'))[0].testStatus,'external')
  await assert.rejects(b.request('start_tests',{id:project.id}))
  await assert.rejects(a.request('start_maintenance',{id:project.id}))
  await waitFor(async()=> (await a.request('list_projects'))[0].testStatus==='success')
  assert.equal((await a.request('list_projects'))[0].testExitCode,0)
  assert.equal((await a.request('list_projects'))[0].pid,beforeBell,'Tests stopped the application')
  assert.ok((await a.request('read_logs',{id:project.id,after:0,channel:'tests'})).some(l=>l.text.includes('TEST_OUTPUT=success')))
  await writeFile(path.join(fixture,'test-mode.txt'),'fail')
  await a.request('start_tests',{id:project.id})
  await waitFor(async()=> (await a.request('list_projects'))[0].testStatus==='error')
  assert.equal((await a.request('list_projects'))[0].testExitCode,7)
  assert.ok(!(await a.request('read_logs',{id:project.id,after:0,channel:'tests'})).some(l=>l.text.includes('TEST_OUTPUT=success')),'Old test output leaked into a new run')
  await writeFile(path.join(fixture,'test-mode.txt'),'hang')
  await a.request('start_tests',{id:project.id})
  let testChild
  await waitFor(async()=> {testChild=Number((await a.request('read_logs',{id:project.id,after:0,channel:'tests'})).find(l=>l.text.startsWith('TEST_CHILD='))?.text.split('=')[1]);return testChild})
  await a.request('stop_tests',{id:project.id})
  assert.equal((await a.request('list_projects'))[0].testStatus,'cancelled')
  await waitFor(()=>{try{process.kill(testChild,0);return false}catch{return true}})
  assert.equal((await a.request('list_projects'))[0].pid,beforeBell)
  const logs=await a.request('read_logs',{id:project.id,after:0})
  const descendant=Number(logs.find(l=>l.text.startsWith('CHILD=')).text.split('=')[1])
  const oldPid=(await a.request('list_projects'))[0].pid
  await assert.rejects(b.request('restart_project',{id:project.id}),/outras janelas|Inicie/)
  await a.request('restart_project',{id:project.id})
  const restarted=(await a.request('list_projects'))[0]
  assert.notEqual(restarted.pid,oldPid)
  await waitFor(()=>{try{process.kill(descendant,0);return false}catch{return true}})
  await waitFor(async()=> (await a.request('list_projects'))[0].status==='ready')
  const nextLogs=await a.request('read_logs',{id:project.id,after:logs.at(-1).seq})
  const nextDescendant=Number(nextLogs.find(l=>l.text.startsWith('CHILD=')).text.split('=')[1])
  await a.request('start_tests',{id:project.id})
  await waitFor(async()=> {testChild=Number((await a.request('read_logs',{id:project.id,after:0,channel:'tests'})).find(l=>l.text.startsWith('TEST_CHILD='))?.text.split('=')[1]);return testChild})
  await a.close() // Parent connection EOF, with an active project and test process tree.
  await waitFor(()=>{try{process.kill(testChild,0);return false}catch{return true}})
  await waitFor(()=>{try{process.kill(nextDescendant,0);return false}catch{return true}})
  await b.request('start_tests',{id:project.id})
  await assert.rejects(b.request('remove_project',{id:project.id}))
  await assert.rejects(b.request('save_project',{project}))
  await b.request('stop_all')
  assert.equal((await b.request('list_projects'))[0].testStatus,'cancelled')
  await b.request('save_project',{project:{...project,command:'echo finished'}})
  await b.request('start_project',{id:project.id})
  // No UI polling: the helper monitor must still release naturally finished runs.
  await new Promise(r=>setTimeout(r,700))
  const c=client()
  try { await c.request('start_project',{id:project.id}); await c.request('shutdown') } finally { await c.close() }
  await b.request('save_project',{project})
  for (const mode of ['owner', 'crash', 'stop_all']) {
    const owner=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'})
    const guardian=client(owner)
    try {
      await guardian.request('start_project',{id:project.id})
      await waitFor(async()=> (await guardian.request('list_projects'))[0].status==='ready')
      const logs=await guardian.request('read_logs',{id:project.id,after:0})
      const descendant=Number(logs.find(l=>l.text.startsWith('CHILD=')).text.split('=')[1])
      if(mode==='owner') owner.kill() // Keep helper stdin OPEN: owner death alone must clean up.
      else if(mode==='crash') guardian.child.kill() // Windows Job Object cleanup without Rust shutdown.
      else await guardian.request('stop_all')
      await waitFor(()=>{try{process.kill(descendant,0);return false}catch{return true}})
      if(mode==='owner') await waitFor(()=>guardian.child.exitCode!==null)
      else if(mode==='stop_all') assert.equal((await guardian.request('list_projects'))[0].running,false)
    } finally { owner.kill(); await guardian.close() }
  }
  console.log('ENGINE PASS: concurrent registry writes, duplicate import, cross-window ownership, independent maintenance, EOF descendant cleanup and background reaping.')
} finally {
  await a.close(); await b.close()
  await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:200})
}
