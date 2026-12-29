# Avisos de alterações na extensão VS Code 0.9.0

- Monitoramento recursivo das pastas dos projetos ativos, incluindo arquivos fora do workspace e edições externas. A referência usa PID/início/geração da execução; notificações atrasadas da execução anterior são descartadas.
- Regras de exclusão compartilhadas com a recarga para caches e arquivos gerados. Mudanças de código, recursos, dependências e ambiente são distinguidas; cadastros sobrepostos usam o caminho mais específico.
- Avisos compactos com tooltip no card: reinício recomendado, recarga pendente e HMR informativo. Listagem MCP inclui o mesmo estado de alterações. Recompilação bem-sucedida reconhece somente revisões cobertas, preservando mudanças durante o build e dependências/configurações críticas.
- Teste específico com arquivos temporários valida alterações externas, deduplicação, pastas ignoradas, projetos aninhados, stop/restart, HMR/dependências, compilação manual/automática, falhas, alterações durante build, renomeação e remoção.
- Quinze cenários UI/modelo aprovados, incluindo ícones/tooltip, remoção do aviso após reinício e largura de 320 px. Build Vue/TypeScript e extensão aprovados.
- Extension Host usa fixtures Node e arquivos temporários; valida detecção externa, avisos via MCP, limpeza no reinício, sucesso/falha da compilação e exclusão de arquivos gerados. Nenhum projeto real do usuário foi executado ou alterado.
- Regressões do monitor, MCP, protocolo e Extension Host aprovadas. Monitor normaliza a raiz de observação para corrigir nomes relativos em caminhos Windows com alias 8.3; testes verificam o caminho real do arquivo alterado. Erros de recompilação recebem aviso próprio em vermelho, sem tratá-los como um pedido automático de reinício.

# Console compacto na extensão VS Code 0.8.1

- Console lateral em toda a área disponível, com fonte inicial de 11 px, ajustes A−/A+ persistidos e barra de ações compacta. Fontes e cores do host preservadas; tamanho do console independente do editor.
- Eliminadas as colunas fixas de 60+25 px. Horário/canal opcionais e metadados no tooltip; controles de quebra de linha e rolagem horizontal.
- Agrupamento de stack traces com causas e repetições consecutivas. Recolhimento individual ou global, contagem de ocorrências, preservação das linhas e do conteúdo completo ao copiar.
- Testes de agrupamento validam stack trace/repetição, separação de mensagens diferentes e eventos de sistema, sem descarte de linhas. Fluxo de console com erro JDBC valida fonte, ocupação da lateral, pouca margem à esquerda, expansão/recolhimento, cópia de conteúdo oculto, metadados e quebra de linha.
- 14 cenários de interface/modelo aprovados, incluindo laterais de 540 e 320 px; build Vue/TypeScript e extensão aprovados. Regressões MCP, protocolo do motor e Extension Host real aprovadas. VSIX verificado com recursos completos e motor correspondente ao build.
- Evidências visuais em artifacts/runquor-console-compact-expanded.png, artifacts/runquor-console-compact-collapsed.png e artifacts/runquor-console-compact-narrow.png.

# MCP na extensão VS Code 0.8.0

- SDK oficial MCP 1.32.3, adaptador stdio e servidor HTTP autenticado em loopback. Três ferramentas: projetos, reinício e logs. Configuração estável no globalStorage, sem edição automática de perfis Claude/Codex.
- Teste MCP com cliente SDK: roteamento para proprietário entre duas janelas, espera de prontidão, timeout sem prontidão falsa, leitura de logs, rejeição por trust/argumentos/ferramenta desconhecida, ambiguidade, autenticação/origem e redescoberta após reabrir sem reconfigurar.
- Extension Host real em perfil temporário: cliente MCP stdio viu o PID do servidor iniciado pela UI e reiniciou esse mesmo projeto, liberando/reutilizando a porta e encerrando o descendente antigo. Logs consultados pelo MCP. Desconectar o cliente preservou a aplicação; demais regressões de recarga, grupos, formatação e atividade aprovadas.
- Onze cenários de interface aprovados. TypeScript e build da extensão aprovados. Dependências npm auditadas sem vulnerabilidades conhecidas na instalação. Licenças dos pacotes incluídos nos bundles acompanham o VSIX.
- Nenhum projeto real do usuário reiniciado; nenhum cadastro MCP alterado em perfis pessoais. Claude/Codex reais não receberam um cadastro durante os testes; transporte MCP validado com o cliente oficial do SDK e configurações documentadas nas CLIs oficiais.

# Reinício do gráfico na extensão VS Code 0.7.1

- Cada execução possui uma geração de atividade. Executar após parada ou reiniciar pelo Runquor redefine a janela do gráfico nos canais de aplicação, manutenção e recarga.
- Barras, contagem de erros e pulso anteriores são descartados; novas linhas geram atividade própria mesmo quando a contagem é menor que a da execução anterior. Histórico textual e sequência incremental de logs preservados.
- 17 testes Rust aprovados em ambos os binários; Clippy aprovado. Onze cenários de interface aprovados, incluindo reinício com 48 barras de erro, gráfico vazio após reinício e nova barra normal sem reaproveitar o pulso vermelho.
- Teste do Extension Host cobre nova geração no reinício e na sequência parar/executar, exclusão de barras antigas de manutenção e preservação dos logs textuais.

# Integração visual da extensão VS Code 0.7.0

- Fonte da interface e escala de tamanhos derivadas do host; comandos e console usam família, tamanho e peso da fonte do editor. Desktop mantém Lexend e seu tema próprio.
- Tokens do VS Code aplicados a fundos, texto, links, botões primários/secundários, hover, campos, menus, foco, seleção, status e console. Texto de destaque separado do preenchimento de botões.
- Atualização por mudança de tema, atributos e estilos injetados pelo host, incluindo customizações dentro de um mesmo tema. Alto contraste usa bordas próprias; prontidão continua controlando a borda de sucesso.
- Dez cenários anteriores da interface aprovados. Novo cenário aprovado com fontes UI/editor diferentes, escala 14→16 px, campos, console, cores escuras personalizadas e alto contraste claro. Teste verifica atualização sem mensagem da ponte para mudanças dos tokens no mesmo tema.
- Build Vue/TypeScript e extensão aprovados; protocolo e Extension Host real aprovados em perfil temporário.
- Evidências visuais: artifacts/runquor-native-dark.png e artifacts/runquor-native-high-contrast.png.

# Refinamento dos cards na extensão VS Code 0.6.5

- Gráfico sem rótulo e contador visíveis; tooltip usa o horário armazenado na linha capturada, com canal e número da linha. Erros e pulso local preservados.
- HMR nativo no cabeçalho junto de Pronto; a linha inferior de recarga é preservada para compilação, reinício, erros e outros estados.
- Detecção de ktlint/Detekt em Kotlin, incluindo catálogo de versões, wrapper Windows e preferência por Spotless. Comando customizado preservado. Detecção aplicada também aos cadastros existentes sem comando de manutenção.
- 16 testes Rust aprovados em ambos os binários; Clippy aprovado. Dez cenários de interface aprovados, incluindo horário no tooltip e HMR junto do estado.
- Integração da formatação Kotlin usa um wrapper simulado em projeto temporário, validando os argumentos e o sucesso no console de manutenção. Não executa Gradle, ktlint ou detekt reais nem modifica projetos do usuário.

# Correção da extensão VS Code 0.6.4

- Corrigido DataCloneError na atribuição de projetos a grupos: a ponte normaliza os argumentos para JSON antes de chamar postMessage, removendo proxies reativos do Vue. Falhas síncronas de envio também liberam a requisição e seu timeout.
- O mock da ponte VS Code agora usa structuredClone, reproduzindo a restrição real de MessagePort. Testado adicionar dois projetos a um grupo e mover um projeto ativo para fora dele preservando o PID.
- Removida a aba Sem grupo. Remover um grupo volta para Todos os projetos; a opção de deixar um projeto sem vínculo continua disponível no editor e na seleção de destino.
- Novo grupo usa fundo sólido e borda no header e nos diálogos.
- Dez cenários Playwright aprovados; regressão com dois projetos selecionados aprovada. Build Vue/TypeScript e extensão aprovados.

# Ajuste da extensão VS Code 0.6.3

- Removida a ação redundante Fixar à direita do header da seção lateral e da barra de título dessa view. Ela permanece no painel central; o atalho superior do editor continua abrindo a lateral.
- Cenário Playwright da seção lateral aprovado, incluindo ausência do botão redundante e funcionamento da expansão.

## Ajuste visual da extensão VS Code 0.6.2

- Piscar limitado à seção de linhas, com gradiente mais intenso e borda de destaque à direita. Sem alteração visual no restante do card.
- Mantidos o vermelho para novas linhas de erro e o respeito à preferência de movimento reduzido.
- Cenário Playwright de atividade por linhas e erros aprovado; build Vue/TypeScript e extensão aprovados.

## Correção da extensão VS Code 0.6.1

- Ícone Runquor contribuído em `editor/title`, no grupo `navigation`, como os atalhos de extensões na barra superior do editor.
- `runquor.open` abre a lateral; a aba central fica restrita a `runquor.expand` e ao botão Expandir painel.
- A view real `runquor.projects` passa a ser registrada diretamente em `runquor-right`, preservando o ID e os cadastros existentes.
- Build e teste do Extension Host com instalação limpa: comando do atalho abre sem aba central; expandir continua funcionando; reabrir pela mesma ação volta à lateral secundária, sem encerrar a API.

# Validação da extensão VS Code 0.6.0

- Build Vue/TypeScript e extensão aprovados; Clippy com warnings como erros aprovado.
- 15 testes Rust compartilhados aprovados em ambos os binários. Cobrem classificação de severidade, limite de 48 pontos por canal, contagem cumulativa de erros após descarte de logs e ordem de linhas entre canais.
- 10 cenários de interface aprovados, incluindo gráfico por linhas com console fechado, pulso normal/erro, ausência de avanço sem novas linhas, limite de barras, criação de grupos e transferência de projeto em execução preservando o PID. Layouts de 320 e 850 px sem overflow horizontal.
- Extension Host real em perfil temporário: mover o Runquor para a lateral secundária, ocultar/reabrir essa lateral e fechar o painel central preservando a API na mesma porta. Transferência entre grupos preservando PID e rejeição de grupo inválido. Regressões de reinício, recarga ao salvar, manutenção e protocolo também aprovadas.
- Classificação dos logs é heurística: níveis explícitos INFO/WARN em stderr não acionam erro; ERROR/FATAL, exceções, falhas de build e stderr sem nível reconhecido acionam. Código de saída diferente de zero gera uma linha de erro.
- Nenhuma extensão foi instalada no perfil pessoal; nenhum projeto real foi iniciado ou encerrado.

## Validação anterior da extensão VS Code 0.5.0

- 13 testes Rust compartilhados aprovados em ambos os binários; Clippy com warnings como erros aprovado. Cobrem detecção de HMR/DevTools, exclusão de comandos de produção e novo ciclo de prontidão do Spring.
- 8 cenários de interface aprovados, incluindo botão Reiniciar no card/console, transição Iniciando → Pronto e configuração de recarga no painel estreito.
- Teste real do Extension Host aprovado com perfil e projetos temporários: reinício liberando e reutilizando a mesma porta, salvamento real disparando compilação, debounce de salvamentos, nova compilação para alterações durante um build, erro de compilação no canal próprio, reinício ao salvar, exclusão da pasta build e cancelamento de recarga pendente após parada manual.
- Protocolo do motor aprovado para reinício com encerramento dos descendentes antigos e bloqueio do reinício por outra janela, além das verificações de concorrência anteriores.
- O teste de compilação usa script Node controlado, não Gradle/JDK reais. Detecção Spring é validada por fixtures de manifests; a execução efetiva de DevTools depende da configuração e do classpath de cada projeto.
- Não foram instaladas dependências ou alterados arquivos dos projetos reais do usuário.

## Validação anterior da extensão 0.4.0

- TypeScript da extensão e Vue: aprovados. VSIX Windows x64 com motor Rust incluído, sem Tauri instalado como requisito.
- 7 cenários Playwright aprovados: fluxos existentes e ponte VS Code, largura de 320 px, expansão e sincronização do tema do editor.
- Extension Host real do VS Code, em perfil temporário: seção Vue carregada pela ponte real, abertura/fechamento/reabertura do painel, prontidão, logs, manutenção com códigos 0/7, Git e persistência. Ocultar as views preservou o servidor; encerramento eliminou seus descendentes.
- Protocolo do motor testado com vários processos: alterações concorrentes de cadastro, importação sem duplicar pastas, bloqueio entre janelas, manutenção independente, encerramento ao perder stdin e liberação de execuções concluídas sem polling da interface.
- 12 testes Rust compartilhados aprovados em ambos os binários. Clippy com warnings como erros aprovado.
- Regressão do aplicativo Tauri em perfil isolado aprovada após extrair o motor compartilhado: Spring/Vite, marcador próprio, manutenção, Git, fotos/abas e fechamento normal.
- Nenhum projeto real do usuário foi executado. A extensão não foi instalada no perfil pessoal do usuário nem publicada no Marketplace.

## Validação da versão desktop 0.3.0

- Build Vue/TypeScript: aprovado.
- Playwright / Chrome: 6 cenários aprovados. Além dos fluxos anteriores, verificados header fixo em scroll, ausência da barra lateral e slogans, cards menores que 260 px de altura, primeiro card antes de 180 px do topo e verde reservado à prontidão confirmada em light/dark.
- Os testes de cadastro, edição, remoção, temas, fotos, abas, console, manutenção e janela mínima passaram com o novo layout.
- Backend sem alterações funcionais nesta versão. A validação do motor na versão 0.2 está registrada abaixo.

## Validação anterior do motor (0.2.0)

- Build de produção do Vue e verificação TypeScript: aprovado.
- Rust: 12 testes aprovados para detecção de Vue/Kotlin e manutenção, marcos de prontidão Spring/Vite/Vue CLI/Nuxt, marcador próprio, reinício da detecção, migração de cadastros 0.1, persistência com backup, Git em worktrees/HEAD destacado, captura de stdout/stderr e código de saída, comandos com aspas, limite de logs e parada de execução.
- Clippy com `--all-targets -- -D warnings`: aprovado.
- Playwright / Chrome: 5 cenários aprovados, cobrindo cadastro/edição/remoção, estados Iniciando/Pronto, execuções independentes, console com texto escapado, busca, filtros, persistência de tema, criação/renomeação/remoção de abas, upload de foto, fonte Lexend carregada, branch no card, manutenção com sucesso/erro sem parar a aplicação e janela mínima de 850 × 620.
- Executável Windows / WebView2 real, com identidade isolada `com.runquor.validation`: dois servidores Node temporários iniciados pela interface em pastas com espaços, emitindo os padrões Spring e Vite. Confirmadas as transições Iniciando → Pronto e conexão HTTP; manutenção com códigos 0 e 7 sem encerrar os servidores; troca de branch Git refletida em tempo real; foto e abas preservadas após reabrir; encerramento dos servidores e seus descendentes ao fechar normalmente a janela; marcador próprio e parada após nova execução. Cadastros temporários removidos ao terminar.
- Instalador NSIS x64 `.exe` gerado.

Os testes não executam os projetos reais do usuário. As sugestões de Java/Kotlin dependem da configuração de cada projeto e de JDK/Maven/Gradle instalados. O teste nativo simula logs do Spring e tarefas de manutenção com scripts controlados; não executa Spring Boot ou Spotless reais. Os testes de interface usam dados de exemplo, sem pré-cadastrar projetos no aplicativo entregue. A instância instalada do usuário permaneceu aberta, com dados separados dos testes. O assistente de instalação não foi executado.
