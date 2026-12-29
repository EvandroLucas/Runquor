# Runquor MCP

Disponível para Claude Code, Codex e clientes MCP locais; a ferramenta de parar uma execução exige a extensão **0.10.2+**. Requer **Node.js 20+** no PATH e uma janela do VS Code com Runquor instalado. O aplicativo Tauri independente não expõe esse MCP.

## Configurar uma vez

1. Atualize o Runquor pelo VSIX e recarregue o VS Code.
2. Na paleta (`Ctrl+Shift+P`), execute **Runquor: Configurar MCP (Claude/Codex)**.
3. Escolha Codex ou Claude Code. O comando correto para seu perfil será copiado.
4. Cole no PowerShell e execute uma vez. Reabra a sessão do agente para carregar o servidor MCP.

O comando usa `codex mcp add runquor -- node '…\client.cjs'` ou `claude mcp add --transport stdio --scope user runquor -- node '…\client.cjs'`. Ele registra somente o Runquor no cliente selecionado. A extensão não altera a configuração de Claude/Codex por conta própria. Os comandos seguem as interfaces oficiais do [Codex](https://developers.openai.com/codex/mcp) e do [Claude Code](https://code.claude.com/docs/en/mcp).

O adaptador é copiado para um caminho estável dentro do `globalStorage` da extensão. Ele descobre as janelas abertas a cada chamada, usando o mesmo perfil do VS Code que gerou a configuração. Atualizar a versão da extensão ou reabrir uma janela não exige cadastrar uma nova porta ou token.

Se você não usa as CLIs, a opção **Copiar configuração JSON** fornece o bloco `mcpServers` para clientes compatíveis, como Claude Desktop. Para configurar Codex manualmente, use o caminho `args[0]` desse bloco no seu `~/.codex/config.toml`:

```toml
[mcp_servers.runquor]
command = "node"
args = ['C:\caminho-gerado-pelo-Runquor\client.cjs']
```

Preserve os outros servidores já existentes no arquivo. O nome `runquor` deve aparecer uma única vez.

## Usar

Peça ao agente:

> Pelo MCP do Runquor, reinicie o api-kanbion e confira se ficou Pronto. Se falhar, consulte o console.

As ferramentas disponíveis são:

| Ferramenta | Função |
| --- | --- |
| `runquor_list_projects` | Lista projetos e estados por janela, com ID, nome, caminho, PID, branch e prontidão. |
| `runquor_restart_project` | Reinicia um projeto que já pertence àquela janela, com o mesmo mecanismo do botão Reiniciar. |
| `runquor_stop_project` | Encerra a execução e seus processos filhos, cancela recarga pendente e retorna o estado após a parada. |
| `runquor_read_logs` | Consulta as últimas 80 linhas de um canal; aceita entre 1 e 200 linhas. |

A listagem também inclui `changes`: arquivos alterados, motivo, estado da recarga e `needsRestart`, para que o agente consulte quais aplicações precisam de atenção.

Para parar, peça: **“Pare o api-kanbion pelo MCP do Runquor.”** A ferramenta aceita `project` (ID, nome exato ou caminho completo) e `windowId` opcional. Usa o mesmo mecanismo do botão Encerrar e preserva os arquivos e o histórico do console. O resultado informa `stopped`, `alreadyStopped` e o projeto atualizado. Repetir a chamada em um projeto parado não o inicia. Ela encerra apenas a execução e a recarga desse projeto; tarefas independentes de formatação não são afetadas. Para executar a nova ferramenta após atualizar o VSIX, recarregue o VS Code e reconecte o MCP ou reabra a sessão do Claude/Codex; a configuração existente continua válida.

O reinício aceita `project` como ID, nome exato ou caminho completo. Se o cadastro aparecer em várias janelas, o adaptador prioriza a janela que controla o processo. Nomes realmente ambíguos exigem ID/caminho e, se necessário, `windowId` retornado na listagem.

Por padrão, o reinício aguarda até **30 segundos** pela prontidão real. `timeoutSeconds` aceita 1–120 segundos. `waitForReady: false` retorna após iniciar o novo processo, ainda podendo estar em `starting`. Ao expirar a espera, o resultado informa `ready: false`, `timedOut: true` e o estado atual; isso não transforma o projeto em Pronto. O agente pode consultar novamente a listagem ou os logs. A verificação usa o detector Spring/Vite/marcador já configurado no Runquor.

O gráfico de atividade reinicia junto com a execução. Fechar o agente ou sua conexão MCP mantém a aplicação em execução. Fechar/recarregar a janela do VS Code encerra os processos iniciados por ela, como no uso normal do Runquor.

## Operação local

O agente usa MCP por stdio. O adaptador conversa com a extensão por HTTP autenticado em `127.0.0.1`, em porta aleatória por janela. Os descritores locais têm credenciais por sessão e são removidos no encerramento normal. Requisições de navegador com `Origin` são recusadas. O serviço inicia com a extensão; ele não cria outro motor ou tenta adotar processos externos.

As ferramentas de parada e reinício exigem uma janela confiável do VS Code e controlam somente os processos do Runquor. Não há ferramenta MCP para executar comandos de shell arbitrários, editar cadastros ou modificar arquivos. Ações e permissões adicionais do próprio agente continuam sendo controladas pelo cliente MCP.

## Quando não conectar

- **Nenhuma janela disponível:** abra o VS Code com Runquor no mesmo perfil usado para configurar o MCP.
- **`node` não encontrado:** instale Node.js 20+ ou ajuste o comando do servidor para o caminho do seu `node.exe`.
- **Projeto em outra janela:** use a listagem para obter a janela proprietária. O adaptador faz essa seleção automaticamente quando há um único proprietário.
- **Nome ambíguo:** use o ID/caminho e `windowId` da listagem.
- **MCP não aparece no agente:** confirme o cadastro (`codex mcp list` / `claude mcp list`) e reabra a sessão. A configuração se aplica ao cliente local; não fornece acesso a execuções em nuvem ou a outra máquina.

O MCP não foi cadastrado automaticamente no seu perfil pessoal durante o desenvolvimento. A validação usa clientes MCP do SDK oficial e um Extension Host com perfil e projetos temporários.
