import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'

const projectProperties = {
  project: { type: 'string', description: 'ID, nome exato ou caminho completo de um projeto cadastrado no Runquor.' },
  windowId: { type: 'string', description: 'Janela retornada pela listagem; use para resolver nomes ambíguos.' },
}
const completionProperties = { waitForCompletion: { type: 'boolean', default: true, description: 'Aguarda a tarefa terminar. false inicia e retorna imediatamente; consulte a listagem e o console depois.' }, timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120, default: 30, description: 'Tempo máximo de espera; expirar não cancela a tarefa.' } }
export const tools: Tool[] = [
  { name: 'runquor_start_project', description: 'Inicia um projeto parado usando o comando cadastrado/detectado e opcionalmente aguarda a prontidão pelos logs. Se já estiver executando, apenas retorna seu estado, sem reiniciar ou duplicar o processo. Use a listagem para escolher projeto e janela.', inputSchema: { type: 'object', properties: { ...projectProperties, waitForReady: { type: 'boolean', default: true }, timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120, default: 30 } }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: 'runquor_run_tests', description: 'Executa os testes configurados/detectados do projeto (Maven/Gradle ou script Vue/Node), mesmo com a aplicação parada. Usa console tests e retorna resultado, código de saída ou timeout. Não instala dependências nem cria testes. Se a tarefa já estiver ativa, acompanha a execução existente sem duplicá-la.', inputSchema: { type: 'object', properties: { ...projectProperties, ...completionProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
  { name: 'runquor_stop_tests', description: 'Cancela somente os testes ativos deste projeto e sua árvore de processos, sem parar a aplicação ou o formatador. Preserva o console tests. Se já terminaram/pararam, retorna alreadyStopped.', inputSchema: { type: 'object', properties: { ...projectProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
  { name: 'runquor_format_project', description: 'Executa a formatação configurada/detectada (Spotless, ktlint/Detekt, Vue/Node), mesmo com a aplicação parada. Pode alterar arquivos. Usa console maintenance e retorna resultado, código de saída ou timeout. Se já estiver ativa, acompanha a formatação existente. Respeita o bloqueio entre tarefas de build.', inputSchema: { type: 'object', properties: { ...projectProperties, ...completionProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
  { name: 'runquor_stop_formatting', description: 'Cancela somente a formatação ativa e sua árvore de processos, sem parar a aplicação ou os testes. Arquivos já modificados pelo formatador não são revertidos. Preserva o console maintenance. Se já terminou/parou, retorna alreadyStopped.', inputSchema: { type: 'object', properties: { ...projectProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
  { name: 'runquor_list_projects', description: 'Lista projetos, comandos configurados, estados da aplicação/testes/formatação, resultados e janelas abertas. Use antes das ações para identificar o projeto, as capacidades disponíveis e sua janela.', inputSchema: { type: 'object' as const, properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'runquor_stop_project', description: 'Para a execução de um projeto controlado pelo Runquor, encerra sua árvore de processos e cancela a recarga pendente. Equivale ao botão Encerrar. O estado em memória da aplicação é perdido; arquivos e logs são preservados. Se já estiver parado, retorna esse estado. Não encerra processos externos ou de outra janela.', inputSchema: { type: 'object' as const, properties: { ...projectProperties }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } },
  { name: 'runquor_restart_project', description: 'Reinicia um projeto já em execução pelo Runquor e opcionalmente aguarda a prontidão real pelos logs. Encerra a árvore antiga; o estado em memória da aplicação é perdido. Não inicia processos externos.', inputSchema: { type: 'object' as const, properties: { ...projectProperties, waitForReady: { type: 'boolean', default: true }, timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120, default: 30 } }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } },
  { name: 'runquor_read_logs', description: 'Consulta as últimas linhas do console de aplicação (app), testes (tests), formatação (maintenance) ou recarga (reload).', inputSchema: { type: 'object' as const, properties: { ...projectProperties, channel: { type: 'string', enum: ['app', 'maintenance', 'reload', 'tests'], default: 'app' }, limit: { type: 'integer', minimum: 1, maximum: 200, default: 80 } }, required: ['project'], additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
]
export function result(value: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value }
}
export function createMcpServer(version: string, call: (name: string, args: Record<string, unknown>) => Promise<CallToolResult>) {
  const server = new Server({ name: 'runquor', version }, { capabilities: { tools: {} } })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }))
  server.setRequestHandler(CallToolRequestSchema, async request => {
    try {
      const tool = tools.find(tool => tool.name === request.params.name)
      if (!tool) throw new Error('Ferramenta não disponível.')
      const args = request.params.arguments || {}
      for (const key of tool.inputSchema.required || []) if (args[key] === undefined) throw new Error(`Informe ${key}.`)
      for (const [key, value] of Object.entries(args)) {
        const schema = tool.inputSchema.properties?.[key] as { type?: string; minimum?: number; maximum?: number; enum?: unknown[] } | undefined
        if (!schema) throw new Error(`Parâmetro não permitido: ${key}.`)
        if (schema.type === 'string' && (typeof value !== 'string' || !value.trim())) throw new Error(`${key} deve ser um texto não vazio.`)
        if (schema.type === 'boolean' && typeof value !== 'boolean') throw new Error(`${key} deve ser verdadeiro ou falso.`)
        if (schema.type === 'integer') integer(value, 0, schema.minimum ?? 0, schema.maximum ?? Number.MAX_SAFE_INTEGER)
        if (schema.enum && !schema.enum.includes(value)) throw new Error(`Valor inválido para ${key}.`)
      }
      return await call(request.params.name, args)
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
  return { id: p.id, name: p.name, path: p.path, group: p.group, command: p.command, url: p.url ?? null, status: p.status, running: p.running, pid: p.pid, readyAt: p.readyAt, startedAt: p.startedAt, branch: p.branch, exitCode: p.exitCode, changes: p.changes ?? null, testCommand: p.testCommand, testStatus: p.testStatus ?? 'idle', testExitCode: p.testExitCode ?? null, maintenanceCommand: p.maintenanceCommand, maintenanceTools: p.maintenanceTools, maintenanceStatus: p.maintenanceStatus ?? 'idle', maintenanceExitCode: p.maintenanceExitCode ?? null, reloadStatus: p.reloadStatus ?? 'idle', reloadExitCode: p.reloadExitCode ?? null, capabilities: { testsConfigured: !!p.testCommand, formattingConfigured: !!p.maintenanceCommand } }
}
