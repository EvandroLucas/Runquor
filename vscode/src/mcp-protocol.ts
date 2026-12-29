import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'

const projectProperties = {
  project: { type: 'string', description: 'ID, nome exato ou caminho completo de um projeto cadastrado no Runquor.' },
  windowId: { type: 'string', description: 'Janela retornada pela listagem; use para resolver nomes ambíguos.' },
}
export const tools = [
  { name: 'runquor_list_projects', description: 'Lista projetos e estados das janelas abertas do Runquor. Use antes de reiniciar ou parar para identificar o projeto e sua janela.', inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'runquor_stop_project', description: 'Para a execução de um projeto controlado pelo Runquor, encerra sua árvore de processos e cancela a recarga pendente. Equivale ao botão Encerrar. O estado em memória da aplicação é perdido; arquivos e logs são preservados. Se já estiver parado, retorna esse estado. Não encerra processos externos ou de outra janela.', inputSchema: { type: 'object' as const, properties: { ...projectProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
  { name: 'runquor_restart_project', description: 'Reinicia um projeto já em execução pelo Runquor e opcionalmente aguarda a prontidão real pelos logs. Encerra a árvore antiga; o estado em memória da aplicação é perdido. Não inicia processos externos.', inputSchema: { type: 'object' as const, properties: { ...projectProperties, waitForReady: { type: 'boolean', default: true }, timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120, default: 30 } }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } },
  { name: 'runquor_read_logs', description: 'Consulta as últimas linhas do console de execução, manutenção ou recarga de um projeto.', inputSchema: { type: 'object' as const, properties: { ...projectProperties, channel: { type: 'string', enum: ['app', 'maintenance', 'reload', 'tests'], default: 'app' }, limit: { type: 'integer', minimum: 1, maximum: 200, default: 80 } }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
]
export function result(value: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value }
}
export function createMcpServer(version: string, call: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>) {
  const server = new Server({ name: 'runquor', version }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    try {
      if (!tools.some(tool => tool.name === request.params.name)) throw new Error('Ferramenta não disponível.')
      return await call(request.params.name, request.params.arguments || {})
    } catch (error) { return { content: [{ type: 'text', text: String(error instanceof Error ? error.message : error) }], isError: true } }
  })
  return server
}
export function integer(value: unknown, fallback: number, min: number, max: number) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`Informe um número inteiro entre ${min} e ${max}.`)
  return value
}
export function publicProject(p: any) {
  return { id: p.id, name: p.name, path: p.path, group: p.group, status: p.status, running: p.running, pid: p.pid, readyAt: p.readyAt, startedAt: p.startedAt, branch: p.branch, exitCode: p.exitCode, changes: p.changes ?? null, testStatus: p.testStatus, testExitCode: p.testExitCode }
}
