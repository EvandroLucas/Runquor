import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { createMcpServer, result } from './mcp-protocol'
import type { Endpoint } from './mcp-host'
import { version } from '../package.json'

const argument = process.argv.indexOf('--directory')
const directory = argument >= 0 ? process.argv[argument + 1] : path.join(path.dirname(process.argv[1]), 'windows')
async function remote(endpoint: Endpoint, name: string, args: Record<string, unknown>) {
  // Discovery files are local, but still validate the destination before sending its credential.
  const url = new URL(endpoint.url)
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/mcp' || url.username || url.password) throw new Error('Endpoint local inválido.')
  const client = new Client({ name: 'runquor-bridge', version: '1.0.0' })
  try {
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { Authorization: `Bearer ${endpoint.token}` }, redirect: 'error' } }), { timeout: 3000 })
    return await client.callTool({ name, arguments: args }, undefined, { timeout: 130_000 })
  } finally { await client.close() }
}
const server = createMcpServer(version, async (name, args) => {
  const files = await readdir(directory).catch(() => [] as string[])
  const windows = (await Promise.all(files.filter(file => file.endsWith('.json')).map(async file => {
    try {
      const endpoint = JSON.parse(await readFile(path.join(directory, file), 'utf8')) as Endpoint
      const listing = await remote(endpoint, 'runquor_list_projects', {})
      if (listing.isError || !listing.structuredContent) return null
      return { endpoint, data: listing.structuredContent as { projects: any[]; window: string; windowId: string } }
    } catch { return null }
  }))).filter(window => window !== null)
  if (!windows.length) throw new Error('Nenhuma janela do Runquor disponível. Abra o VS Code com a extensão Runquor instalada.')
  if (name === 'runquor_list_projects') return result({ windows: windows.map(window => window.data) })
  if (typeof args.project !== 'string' || !args.project.trim()) throw new Error('Informe o ID, nome ou caminho do projeto.')
  const query = args.project.trim().toLocaleLowerCase().replaceAll('/', '\\')
  let candidates = windows.flatMap(window => window.data.projects.filter(p => [p.id, p.name, p.path].some(v => String(v).toLocaleLowerCase().replaceAll('/', '\\') === query)).map(project => ({ window, project })))
  if (args.windowId !== undefined) candidates = candidates.filter(c => c.window.endpoint.id === args.windowId)
  const channel = ['runquor_run_tests', 'runquor_stop_tests'].includes(name) ? 'tests' : ['runquor_format_project', 'runquor_stop_formatting'].includes(name) ? 'maintenance' : name === 'runquor_read_logs' ? (args.channel || 'app') : 'app'
  const state = (project: any) => channel === 'tests' ? project.testStatus : channel === 'maintenance' ? project.maintenanceStatus : channel === 'reload' ? project.reloadStatus : project.status
  const owners = candidates.filter(c => channel === 'app' ? c.project.running && c.project.status !== 'external' : state(c.project) === 'running')
  if (owners.length) candidates = owners
  else {
    const available = candidates.filter(c => state(c.project) !== 'external')
    if (available.length) candidates = available
    const history = name === 'runquor_read_logs' && channel !== 'app' ? candidates.filter(c => ['success', 'error', 'stopped', 'cancelled'].includes(state(c.project))) : []
    const appOwners = candidates.filter(c => c.project.running && c.project.status !== 'external')
    if (history.length) candidates = history
    else if (appOwners.length) candidates = appOwners
  }
  if (candidates.length !== 1) throw new Error(candidates.length ? 'Projeto ambíguo entre janelas. Use o ID/caminho e windowId da listagem.' : 'Projeto não encontrado nas janelas abertas do Runquor.')
  return await remote(candidates[0].window.endpoint, name, { ...args, project: candidates[0].project.id }) as Awaited<ReturnType<typeof result>>
})
server.connect(new StdioServerTransport()).catch(error => { console.error(String(error)); process.exitCode = 1 })
