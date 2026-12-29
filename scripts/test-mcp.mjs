import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
const root = await mkdtemp(path.join(tmpdir(), 'Runquor MCP '))
let host; let other; let client
try {
  await build({ entryPoints: ['vscode/src/mcp-host.ts'], outfile: path.join(root, 'host.cjs'), bundle: true, platform: 'node', format: 'cjs' })
  const { McpHost } = createRequire(import.meta.url)(path.join(root, 'host.cjs'))
  const directory = path.join(root, 'mcp')
  const bundle = path.resolve('vscode/dist/mcp.cjs')
  let trusted = true; let neverReady = false; let restarts = 0; let refreshes = 0; let stops = 0; let failStop = false
  const projects = [{ id: 'fixture', name: 'API fixture', path: 'C:\\Fixture', running: true, status: 'ready', pid: 100, group: '' }]
  const invoke = async (command, args) => {
    if (command === 'list_projects') return structuredClone(projects)
    if (command === 'read_logs') return [{ seq: 1, text: 'fixture-log', time: Date.now(), stream: 'stdout' }]
    if (command === 'stop_project') {
      assert.equal(args.id, 'fixture')
      if (failStop) throw new Error('fixture stop failed')
      stops++; projects[0].running = false; projects[0].status = 'stopped'; projects[0].pid = null
      return
    }
    assert.equal(command, 'restart_project'); assert.equal(args.id, 'fixture'); assert.equal(projects[0].running, true)
    restarts++; projects[0].pid++; projects[0].status = 'starting'
    if (!neverReady) setTimeout(() => { projects[0].status = 'ready' }, 30)
  }
  host = new McpHost(directory, bundle, 'Owner', '0.8.0', invoke, () => trusted, () => refreshes++)
  await host.ready
  const headers = { Authorization: `Bearer ${host.endpoint.token}`, 'Content-Type': 'application/json' }
  assert.equal((await fetch(host.endpoint.url)).status, 401)
  assert.equal((await fetch(host.endpoint.url, { headers: { ...headers, Origin: 'http://example.com' } })).status, 403)
  assert.equal((await fetch(host.endpoint.url, { headers })).status, 405)
  assert.equal((await fetch(host.endpoint.url, { method: 'POST', headers, body: '{bad' })).status, 400)
  other = new McpHost(directory, bundle, 'Observer', '0.8.0', async command => {
    assert.equal(command, 'list_projects')
    return [{ ...projects[0], running: false, status: 'external' }]
  }, () => true, () => {})
  await other.ready
  const stableClientPath = host.clientPath
  assert.equal(stableClientPath, other.clientPath)
  client = new Client({ name: 'test-agent', version: '1' })
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [stableClientPath], stderr: 'pipe' }))
  const listed = await client.listTools()
  assert.equal(listed.tools.length, 4)
  assert.equal(listed.tools.find(t => t.name === 'runquor_stop_project').annotations.idempotentHint, true)
  assert.equal(listed.tools.find(t => t.name === 'runquor_stop_project').annotations.destructiveHint, true)
  assert.equal(listed.tools.find(t => t.name === 'runquor_restart_project').annotations.destructiveHint, true)
  let listing = await client.callTool({ name: 'runquor_list_projects', arguments: {} })
  assert.equal(listing.structuredContent.windows.length, 2)
  let restarted = await client.callTool({ name: 'runquor_restart_project', arguments: { project: 'API fixture', timeoutSeconds: 2 } })
  assert.equal(restarted.isError, undefined)
  assert.equal(restarted.structuredContent.ready, true)
  assert.equal(restarts, 1); assert.equal(refreshes, 1)
  assert.equal(restarted.structuredContent.windowId, host.id, 'Bridge did not choose the owning window')
  const logs = await client.callTool({ name: 'runquor_read_logs', arguments: { project: 'fixture', limit: 1 } })
  assert.equal(logs.structuredContent.lines[0].text, 'fixture-log')
  trusted = false
  assert.equal((await client.callTool({ name: 'runquor_restart_project', arguments: { project: 'fixture' } })).isError, true)
  assert.equal(restarts, 1)
  trusted = true
  assert.equal((await client.callTool({ name: 'runquor_restart_project', arguments: { project: 'fixture', timeoutSeconds: 0 } })).isError, true)
  assert.equal((await client.callTool({ name: 'runquor_read_logs', arguments: { project: 'fixture', limit: 1000 } })).isError, true)
  assert.equal((await client.callTool({ name: 'execute_shell', arguments: {} })).isError, true)
  neverReady = true
  restarted = await client.callTool({ name: 'runquor_restart_project', arguments: { project: 'fixture', timeoutSeconds: 1 } })
  assert.equal(restarted.structuredContent.ready, false)
  assert.equal(restarted.structuredContent.timedOut, true)
  trusted = false
  assert.equal((await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'fixture' } })).isError, true)
  assert.equal(stops, 0)
  trusted = true
  assert.equal((await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'missing' } })).isError, true)
  const foreignStop = await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'fixture', windowId: other.id } })
  assert.equal(foreignStop.isError, true)
  assert.match(foreignStop.content[0].text, /outra janela/)
  assert.equal(stops, 0, 'Stopping through observer window must be refused')
  failStop = true
  const failed = await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'fixture' } })
  assert.equal(failed.isError, true)
  assert.match(failed.content[0].text, /fixture stop failed/)
  failStop = false
  const stopped = await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'C:/Fixture' } })
  assert.equal(stopped.isError, undefined)
  assert.equal(stopped.structuredContent.windowId, host.id, 'Stop was not routed to owner')
  assert.equal(stopped.structuredContent.stopped, true)
  assert.equal(stopped.structuredContent.alreadyStopped, false)
  assert.equal(stopped.structuredContent.project.running, false)
  assert.equal(stopped.structuredContent.project.pid, null)
  assert.equal(stops, 1)
  const repeated = await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'fixture', windowId: host.id } })
  assert.equal(repeated.structuredContent.stopped, true)
  assert.equal(repeated.structuredContent.alreadyStopped, true)
  assert.equal((await client.callTool({ name: 'runquor_read_logs', arguments: { project: 'fixture', windowId: host.id } })).structuredContent.lines[0].text, 'fixture-log')
  projects[0].running = true; projects[0].status = 'ready'; projects[0].pid = 200
  projects.push({ ...projects[0], id: 'duplicate', path: 'C:\\Other' })
  assert.equal((await client.callTool({ name: 'runquor_stop_project', arguments: { project: 'API fixture' } })).isError, true)
  assert.equal((await client.callTool({ name: 'runquor_restart_project', arguments: { project: 'API fixture' } })).isError, true)
  projects.pop()
  const oldId = host.id
  await host.close(); await other.close()
  assert.equal((await readdir(path.join(directory, 'windows'))).length, 0)
  assert.equal((await client.callTool({ name: 'runquor_list_projects', arguments: {} })).isError, true)
  host = new McpHost(directory, bundle, 'Reopened', '0.8.0', invoke, () => true, () => {})
  await host.ready
  await writeFile(path.join(directory, 'windows', 'stale.json'), JSON.stringify({ id: 'stale', url: 'http://127.0.0.1:1/mcp', token: 'test' }))
  listing = await client.callTool({ name: 'runquor_list_projects', arguments: {} })
  assert.equal(listing.structuredContent.windows.length, 1)
  assert.notEqual(listing.structuredContent.windows[0].windowId, oldId, 'Bridge did not rediscover after reopening')
  assert.ok((await readFile(stableClientPath)).length > 0)
  console.log('MCP PASS: SDK stdio + authenticated HTTP; stop/repeated stop/failure/ownership/trust/log preservation; restart/readiness timeout, validation, ambiguity and rediscovery.')
} finally {
  await client?.close(); await host?.close(); await other?.close()
  // Exact directory created by mkdtemp above, never a user profile.
  await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 300 })
}
