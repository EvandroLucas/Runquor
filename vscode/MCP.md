# Runquor MCP

Na extensão **0.16.0+**, Claude Code, Codex e outros clientes MCP locais podem iniciar/reiniciar/parar aplicações, executar/cancelar testes, executar/cancelar formatação e consultar os quatro consoles. Requer **Node.js 20+** no PATH e VS Code com Runquor instalado. O aplicativo desktop independente não expõe MCP.

## Instalar ou atualizar

1. Instale o novo VSIX por **Extensions: Install from VSIX…**.
2. Encerre suas execuções antes de recarregar o VS Code: a recarga encerra os processos da janela.
3. Se já configurou o MCP, **reconecte o Runquor no Claude/Codex ou reabra a sessão do agente** para atualizar a lista de ferramentas. Só instalar o VSIX não atualiza a lista que uma sessão antiga já carregou.
4. Na primeira configuração, execute **Runquor: Configurar MCP (Claude/Codex)**, escolha o cliente e execute uma vez o comando copiado no PowerShell. Depois reabra a sessão do agente.

O cadastro usa `codex mcp add runquor -- node '…\client.cjs'` ou `claude mcp add --transport stdio --scope user runquor -- node '…\client.cjs'`. A extensão copia o comando; não modifica configurações pessoais automaticamente. O adaptador fica num caminho estável no `globalStorage`, sem exigir novo cadastro a cada atualização. A janela do VS Code precisa continuar aberta; a seção visual do Runquor pode estar fechada.

## Ferramentas

| Ferramenta | Função |
| --- | --- |
| `runquor_list_projects` | Lista projetos, janelas, comandos e estados/resultados da aplicação, testes e formatação. |
| `runquor_start_project` | Inicia um projeto parado. Se já estiver ativo, acompanha a execução existente sem duplicar/reiniciar. |
| `runquor_restart_project` | Reinicia uma aplicação já em execução na janela proprietária. Para um projeto parado, use start. |
| `runquor_stop_project` | Encerra a aplicação e seus descendentes e cancela recarga pendente; não cancela testes/formatação independentes. |
| `runquor_run_tests` | Executa o comando de testes configurado/detectado, mesmo com a aplicação parada. |
| `runquor_stop_tests` | Cancela somente os testes e sua árvore de processos. |
| `runquor_format_project` | Executa o formatador configurado/detectado, mesmo com a aplicação parada. Pode alterar arquivos. |
| `runquor_stop_formatting` | Cancela somente a formatação e sua árvore de processos; não reverte alterações já feitas. |
| `runquor_read_logs` | Consulta `app`, `tests`, `maintenance` (formatação) ou `reload`. |

As ações usam **os mesmos comandos e processos dos botões**. Há detecção de Maven/Gradle para Java/Kotlin e scripts Vue/Node; as ferramentas precisam estar instaladas e configuradas no próprio projeto. O MCP não cria uma suíte de testes nem instala dependências. Um comando ausente ou um bloqueio de build retorna erro explícito.

### Identificar projeto e janela

Todas as ações recebem `project`: ID, nome exato ou caminho completo de um cadastro. Use `windowId` da listagem para resolver ambiguidades. Se o mesmo cadastro aparecer em várias janelas, a prioridade é a **proprietária da tarefa solicitada**: os testes podem estar em outra janela que a aplicação. Janelas que apenas observam uma tarefa não podem encerrá-la.

Quando um projeto parado existir em várias janelas e nenhuma for claramente proprietária, informe `windowId`. O Runquor não escolhe uma janela arbitrária. A listagem inclui `command`, `testCommand`, `maintenanceCommand`, `testStatus`, `testExitCode`, `maintenanceStatus`, `maintenanceExitCode` e capacidades de testes/formatação.

A propriedade `url` informa o endereço HTTP(S) da execução atual, detectado nos logs ou definido no editor. Ao parar, volta a `null`.

### Espera, resultado e cancelamento

- Start/restart: `waitForReady` (padrão `true`) e `timeoutSeconds` (1–120; padrão 30). Retornam `ready`, `timedOut` e o projeto atualizado. Start também retorna `started`/`alreadyRunning`.
- Testes/formatação: `waitForCompletion` (padrão `true`) e o mesmo intervalo de timeout. Retornam `channel`, `started`, `alreadyRunning`, `status`, `completed`, `succeeded`, `exitCode` e `timedOut`.
- `waitForReady: false` / `waitForCompletion: false` inicia e retorna sem esperar. Consulte a listagem e os logs para acompanhar tarefas longas.
- **Timeout de espera não cancela a execução.** Use a ferramenta de parada correspondente. Um resultado `timedOut: true` não é uma aprovação do teste nem uma confirmação de prontidão.
- Uma tarefa concluída com erro retorna `succeeded: false`, `status: error` e o código de saída; falhas ao executar a ferramenta retornam `isError`.
- Repetir start em uma aplicação ativa ou executar a mesma tarefa enquanto ela está ativa acompanha o processo existente. Não duplica nem reinicia silenciosamente.
- Stop retorna `stopped` e `alreadyStopped`. Parar uma tarefa concluída não a executa novamente. Cancelamento aparece como `cancelled`, sem fingir sucesso.
- Testes, formatação e recompilação respeitam o bloqueio de build do projeto. A aplicação pode continuar rodando durante testes/formatação.

`runquor_read_logs` recebe `channel` (padrão `app`) e `limit` (1–200; padrão 80). Cancelar preserva o console. Cada nova execução de testes limpa o canal `tests`; a formatação mantém seu histórico.

## Exemplos de pedidos ao agente

> Inicie minha API pelo Runquor e aguarde ficar pronta. Se ela já estiver rodando, não reinicie.

> Rode os testes do projeto web pelo Runquor. Se falharem, leia o console de testes e informe o código de saída.

> Execute o formatador da API pelo Runquor e aguarde o resultado.

> Cancele os testes da API, mas mantenha a aplicação rodando.

> Pare a formatação do projeto web, sem encerrar a aplicação.

Para tarefas longas, peça início sem espera e acompanhamento posterior. O cliente MCP deve permitir chamadas de até 130 segundos se você usar o timeout máximo de espera.

## Operação local e permissões

O agente usa stdio; o adaptador conversa com cada extensão por HTTP autenticado em `127.0.0.1`, numa porta aleatória por janela. Os descritores contêm credenciais por sessão e são removidos no encerramento normal. Requisições de navegador com `Origin` são recusadas.

Todas as ações de execução/cancelamento exigem uma janela confiável do VS Code. Os argumentos MCP não aceitam comandos de shell próprios: executam apenas os comandos já cadastrados/detectados no Runquor. Esses comandos, testes, formatadores e seus hooks podem modificar arquivos e acessar serviços conforme o código do projeto. Ações e permissões adicionais do agente continuam sob controle do cliente MCP.

Desconectar o agente mantém as execuções. Fechar/recarregar a janela proprietária encerra suas aplicações e tarefas. Não há adoção de servidores iniciados em outros terminais.

## Problemas comuns

- **Só aparecem quatro ferramentas:** instale 0.16.0+, recarregue o VS Code e reconecte/reabra a sessão MCP. A listagem nova contém nove ferramentas.
- **Nenhuma janela disponível:** abra VS Code com Runquor no mesmo perfil da configuração MCP.
- **`node` não encontrado:** instale Node.js 20+ ou ajuste o caminho do cliente.
- **Projeto/tarefa em outra janela:** consulte `windowId` e o estado do canal correspondente.
- **Nome ambíguo:** use ID/caminho completo e `windowId`.
- **Comando não configurado:** ajuste Comando de testes ou Comando de manutenção no editor do projeto.
- **Outra tarefa de build ativa:** aguarde ou cancele a tarefa correta; o MCP não atropela o bloqueio.

O desenvolvimento usa clientes do SDK MCP e um Extension Host com perfil e projetos temporários. Nenhum cadastro MCP pessoal é alterado automaticamente.
