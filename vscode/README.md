# Runquor

Gerenciador de projetos locais para **VS Code no Windows x64**. Interface Vue compacta e motor Rust incluído: não exige instalar o aplicativo Tauri.

Requer VS Code **1.106+**. Versão **0.16.1**.

O grupo selecionado é salvo por pasta/workspace do VS Code. A seleção é restaurada ao reabrir a pasta e compartilhada entre a lateral e o painel da mesma janela. “Todos os projetos” também é lembrado; remover o grupo selecionado faz a visualização voltar para Todos os projetos.

Projetos em execução mostram uma URL clicável para abrir no navegador. A detecção reconhece os endereços dos logs Vue/Vite e a porta, HTTPS e contexto de Spring Boot. Use **URL do projeto (opcional)** no editor para definir um endereço próprio, como Swagger. O link acompanha a execução e desaparece ao parar.

Em **⋮ → Avançado**, configure **Ignorar erros que contenham** por projeto, inclusive durante a execução. A comparação usa texto literal, sem diferenciar maiúsculas/minúsculas. Os blocos de log correspondentes ficam laranjas no console e no gráfico, preservando o texto e sem gerar toast de erro; linhas de stack trace do mesmo bloco seguem a regra, inclusive quando a substring aparece numa causa. Outros erros continuam vermelhos e notificam normalmente se o sino estiver ativo. Limpar o campo desativa o filtro. A regra também vale para manutenção, testes e recarga, sem alterar códigos de saída ou estados dos processos.

O monitor compara o conteúdo dos arquivos com uma referência capturada antes de iniciar ou reiniciar o projeto. Ler arquivos, atualizar datas ou regravar conteúdo idêntico durante a inicialização não gera alerta. Edições reais, criação, exclusão e renomeação continuam sendo acompanhadas, respeitando o `.gitignore`. Reverter um arquivo ao conteúdo aplicado limpa seu aviso; uma recompilação bem-sucedida atualiza a referência dos arquivos que tratou.

O botão **Testar**, ao lado de **Formatar**, executa os testes sem encerrar a aplicação. Detecta Maven/Gradle para Java e Kotlin e os scripts `test:unit`, `test:run` ou `test` para Vue/Node. Respeita os wrappers e o gerenciador de pacotes do projeto; Vitest/Jest são executados sem modo watch. É necessário ter testes e dependências configurados no projeto. Você pode alterar **Comando de testes** em Editar projeto.

O canal **Testes** tem console próprio e resultado **Passou**, **Falhou** (com código de saída) ou **Cancelado**. Cada nova execução limpa a saída desse canal. **Cancelar testes** encerra também os processos filhos. Testes, formatação e recompilação não executam simultaneamente no mesmo projeto; a recarga ao salvar aguarda os testes. Fechar a janela proprietária ou usar Encerrar todas também encerra os testes.

O **sino** de cada projeto ativa notificações nativas do Windows com o som padrão de notificação quando a aplicação fica pronta (ícone de confirmação verde) ou surge erro (ícone vermelho). Funciona com a seção do Runquor fechada. A preferência é salva por projeto; ativar o sino durante uma execução não reenvia erros nem prontidão antigos. Erros consecutivos são agrupados por 15 segundos; avisos WARN não geram toast de erro. O Windows pode silenciar banners e sons conforme as configurações de notificações, volume e Não Perturbe.

## Claude / Codex por MCP

Use **Runquor: Configurar MCP (Claude/Codex)** pela paleta, escolha o cliente e execute uma vez o comando copiado. Depois peça: “Pelo MCP do Runquor, reinicie o api-kanbion e confira se ficou Pronto”. Requer Node.js 20+ e VS Code aberto; a configuração usa um caminho estável e reencontra as janelas após atualizar/reabrir.

Inclui nove ferramentas: listar projetos; iniciar, reiniciar e parar aplicações; executar e cancelar testes; executar e cancelar formatação; consultar os quatro consoles. Após atualizar, recarregue o VS Code e reconecte/reabra a sessão MCP do Claude/Codex para carregar a lista nova. O MCP controla a mesma execução exibida nos cards, sem iniciar outro motor. O guia detalhado acompanha a extensão no arquivo `MCP.md`.

## Usar

1. Instale o `.vsix` em **Extensions: Install from VSIX…** pela paleta de comandos.
2. Clique no ícone **Runquor** no canto superior direito do editor, ao lado dos atalhos de outras extensões.
3. Adicione uma pasta e confira o comando de execução.
4. Use Executar, Encerrar, Console e as ações de manutenção no card.

O botão **Reiniciar projeto** (seta circular) encerra a árvore de processos, aguarda a liberação dos filhos e inicia novamente. O card volta a **Iniciando** e só fica verde quando a prontidão for confirmada de novo.

## Recarga ao salvar

No editor do projeto, configure **Recarga ao salvar no VS Code**:

| Modo | Comportamento |
| --- | --- |
| Automática | Detecta HMR/watchers no comando de desenvolvimento e Spring DevTools declarado com `bootRun` ou `spring-boot:run`. Sem suporte reconhecido, não executa ações ao salvar. |
| Nativa do projeto | O servidor já iniciado cuida da recarga, como Vite, Vue CLI, Nuxt, nodemon, `tsx watch`, `node --watch`, `dotnet watch` e uvicorn com `--reload`. Não reinicia o processo pelo Runquor. |
| Compilar / executar comando de recarga | Executa um comando após salvar, mantendo o processo principal. Sugere `gradlew.bat classes --no-daemon` ou `mvnw.cmd compile`; aceita um comando personalizado. |
| Reiniciar processo ao salvar | Alternativa para qualquer projeto sem mecanismo de recarga: encerra e executa novamente. O estado em memória é perdido. |
| Desativada | Somente execução e reinício manuais. |

Para **Vue com Vite**, o HMR já é oferecido pelo servidor de desenvolvimento; basta iniciar pelo Runquor. Comandos de produção como `vite build` ou `vite preview` não são tratados como HMR.

Para **Spring Boot**, `spring-boot-devtools` deve estar declarado e ativo no classpath de desenvolvimento. O Runquor recompila classes e recursos ao salvar; o DevTools detecta essa mudança e recarrega o contexto. Apenas salvar o `.java`/`.kt` não atualiza o classpath. O modo automático não recomenda esse mecanismo para `java -jar` ou quando a linha de comando desabilita o restart do DevTools. Projetos com módulos ou configurações próprias podem precisar de comando como `.\gradlew.bat :api:classes --no-daemon`. [Documentação do Spring](https://docs.spring.io/spring-boot/reference/using/devtools.html), [HMR do Vite](https://vite.dev/guide/features).

O Runquor não instala DevTools nem modifica `build.gradle`/`pom.xml`. Se não houver suporte nativo, escolha **Reiniciar processo ao salvar** ou configure um comando de recarga próprio. Mudanças de dependências ou da estrutura de execução podem exigir o botão Reiniciar mesmo com DevTools.

A integração observa salvamentos, criação, remoção e renomeação pelo VS Code, inclusive de arquivos fora do workspace que estejam dentro de uma pasta cadastrada. Só atua em projetos já iniciados nesta janela e em janelas confiáveis. Agrupa alterações por 800 ms, serializa tarefas e recompila novamente quando há alterações durante uma compilação. `build`, `target`, `dist`, `node_modules`, `.git` e outras pastas geradas são ignoradas. A automação aguarda a manutenção terminar e não atua em processos de outras janelas.

Os resultados aparecem no **Console de recarga**, separado da aplicação e da manutenção. Falha de compilação não força um reinício da API. O detector de prontidão reconhece um novo ciclo `Starting ... using Java ...` do Spring e aguarda novamente `Started ...` ou o marcador configurado. Parar ou reiniciar manualmente cancela a recarga pendente; salvar um projeto parado nunca o inicia automaticamente.

O ícone Runquor na barra superior do editor abre diretamente a lateral direita. Use também **Runquor: Abrir fixo à direita** (`Ctrl+Shift+P`) ou **Fixar à direita** no header do painel central para mover a seção Runquor à lateral direita. A posição fica salva pelo VS Code; a seção acompanha a altura da janela, sem criar uma aba de editor. Essa ação não altera o layout das outras extensões nem encerra os projetos. Se a barra principal já estiver à direita, ela será usada.

O botão **Expandir painel** abre os cards na área central do editor. A seção lateral e o painel controlam as mesmas execuções. Ocultar ou fechar a interface não encerra os projetos.

**Ao fechar ou recarregar a janela do VS Code, as execuções iniciadas por ela são encerradas, incluindo processos filhos.** Elas não são reiniciadas automaticamente. Outras janelas podem consultar os cadastros; tentativas de executar o mesmo projeto simultaneamente são bloqueadas pelo motor.

## Aparência do VS Code

A extensão usa as fontes e os tamanhos fornecidos pelo VS Code: a fonte da interface nos controles e `editor.fontFamily`, `editor.fontSize` e `editor.fontWeight` nos comandos. O console usa a família e o peso do editor, com tamanho ajustável separadamente para facilitar a leitura na lateral. A escala compacta da interface acompanha o tamanho de fonte do host. Lexend continua sendo a fonte do aplicativo desktop independente.

Cores de fundo, texto, links, botões, campos, menus, foco, seleção, logs e indicadores seguem os tokens do tema ativo. As cores de destaque de texto e de preenchimento dos botões são tratadas separadamente para preservar a legibilidade. A prontidão continua determinando quando a borda de execução aparece, usando a cor de sucesso do tema.

Alterações de tema, personalizações de cores e fontes são aplicadas com a interface aberta. Claro, escuro e alto contraste são suportados. Os controles continuam sendo renderizados pela interface Vue, com aparência adaptada ao host. [Temas em webviews](https://code.visualstudio.com/api/extension-guides/webview#theming-webview-content), [cores do VS Code](https://code.visualstudio.com/api/references/theme-color).

## Formatação Kotlin

Projetos Kotlin com o plugin Gradle ktlint recebem **Formatar Kotlin**. Quando detekt também está declarado, o botão **Formatar Kotlin / Detekt** executa `ktlintFormat detekt --auto-correct --no-daemon`, usando `gradlew.bat` quando presente. Detekt sem ktlint oferece **Detekt / corrigir**. Spotless continua tendo prioridade quando configurado; um comando de manutenção personalizado é preservado.

A detecção considera `build.gradle`, `build.gradle.kts` e `gradle/libs.versions.toml`. Cadastros existentes sem comando de manutenção também recebem a sugestão, sem precisar remover o projeto. O comando roda na pasta cadastrada e tem console e resultado próprios. Projetos com módulos ou tasks personalizadas podem ajustar o comando no editor.

O detekt corrige somente regras com suporte a autocorreção, incluindo regras de formatação ou regras customizadas que ofereçam essa capacidade. O botão não instala plugins ou altera a configuração do build. [Gradle/Detekt](https://detekt.dev/docs/gettingstarted/gradle/), [ktlint Gradle](https://github.com/JLLeitschuh/ktlint-gradle).

## Aviso de alterações no projeto

Os cards de projetos em execução mostram um ícone quando arquivos relevantes mudam desde o início daquela execução. Passe o mouse ou foque o ícone para consultar o motivo, o horário e os arquivos alterados.

- **Aviso amarelo:** reinício recomendado; inclui projetos sem recarga, mudanças de dependências/ambiente/build.
- **Aviso vermelho:** a recompilação falhou ou foi cancelada; consulte o console de recarga para corrigir e recompilar.
- **Ícone de sincronização:** recarga pendente ou alterações com HMR/watcher ativo. Com HMR, o aviso é informativo: confirme no console se a aplicação aplicou a mudança.

O acompanhamento observa as pastas cadastradas, inclusive fora do workspace e quando alterações são feitas por Claude, Codex, Git ou outro programa. Ignora pastas geradas e caches como `.git`, `.gradle`, `build`, `target`, `dist`, `node_modules` e logs. Documentação como README não pede reinício. Projetos sobrepostos seguem o cadastro mais específico.

Reiniciar ou encerrar/executar limpa o aviso, estabelecendo uma nova execução como referência. Mudanças que já existiam antes de iniciar não deixam o card permanentemente marcado. Recompilar com sucesso limpa as mudanças de código cobertas por aquela compilação; arquivos alterados durante o build continuam pendentes, assim como mudanças em dependências e ambiente. O comando de recarga precisa estar configurado para aplicar o código ao processo, como no uso de Spring DevTools.

O acompanhamento não acrescenta novas ações automáticas a edições externas. A recarga ao salvar no VS Code continua obedecendo ao modo configurado. Os avisos pertencem à janela que controla a execução e são consultáveis também na listagem MCP, no campo `changes` (`needsRestart`, `status`, `files`).

## Console compacto

Na lateral, o console ocupa toda a área disponível e começa com fonte de **11 px**, independentemente do tamanho usado para editar código. **A− / A+** ajustam entre 9 e 18 px e salvam a preferência. A fonte e as cores continuam acompanhando o VS Code.

Horário e canal ficam ocultos inicialmente para dar mais espaço à mensagem. Passe o mouse no texto para consultar os metadados ou ative **Horários**. **Quebrar linhas** alterna entre quebra de texto e rolagem horizontal.

Stack traces e mensagens consecutivas iguais são agrupados e começam recolhidos na lateral. A seta de cada mensagem expande/recolhe o grupo; o número indica a quantidade de linhas e `×N` indica ocorrências repetidas. **Recolher / Expandir** afetam todos os grupos e definem o comportamento de novos grupos. Textos diferentes ou separados por outras mensagens não são fundidos.

**Copiar** sempre inclui todas as linhas carregadas, inclusive as recolhidas e repetidas. Recolher mensagens não modifica o console armazenado, o gráfico de atividade nem os logs lidos pelo MCP.

## Console e grupos

A seção de linhas pisca na cor de destaque quando chegam linhas e em vermelho quando chegam erros, com destaque mais intenso à direita, mesmo com o console fechado. O gráfico conserva as últimas **48 linhas**, reunindo execução, manutenção e recarga: cada barra é uma linha, sua altura representa o tamanho do texto e vermelho indica erro. O gráfico não mostra rótulos ou contadores nas pontas. Sem novas linhas, fica parado. Ao executar novamente ou reiniciar pelo Runquor, o gráfico começa uma nova execução: barras e contagens anteriores dos três canais são descartadas da visualização. O histórico textual do console é preservado dentro do limite de 2.000 linhas por canal. “HMR nativo” aparece junto de “Pronto”, sem ocupar uma linha adicional. Passe o mouse para ver horário de recebimento, canal e número da linha; clique para abrir o console correspondente. A preferência de movimento reduzido desativa o piscar.

A classificação usa níveis ERROR/FATAL, exceções, falhas de build e stderr sem nível reconhecido. Mensagens INFO/WARN em stderr não são tratadas como erro. Logs sem estrutura podem exigir interpretação; o código de saída continua sendo o resultado definitivo de uma tarefa. O verde do card permanece reservado à prontidão da aplicação.

Clique em **Novo grupo**, ao lado das abas. O botão tem fundo sólido e borda para manter a ação visível. As abas mostram “Todos os projetos” e os grupos cadastrados; projetos sem grupo aparecem em “Todos os projetos”. Na aba do grupo, **Adicionar pasta** cadastra um projeto diretamente nele; **Adicionar existentes** move projetos já cadastrados. No card, clique no nome do grupo (ou “Sem grupo”) para movê-lo. Isso funciona durante a execução, preservando o processo. O editor de projeto também permite criar um grupo sem perder o formulário.

## Atualizar

1. No VS Code, pressione `Ctrl+Shift+P` e procure **Extensions: Install from VSIX…** (Instalar do VSIX).
2. Selecione `artifacts/runquor-0.16.1-win32-x64.vsix` na pasta do Runquor.
3. Confirme a atualização e recarregue a janela quando solicitado.

Os cadastros são preservados. Recarregar a janela encerra as execuções iniciadas por ela; depois use Executar novamente. Para abrir à direita, execute **Runquor: Abrir fixo à direita**.

## Recursos

- Projetos Java, Kotlin, Vue e comandos personalizados.
- Iniciando e Pronto, com marcos Spring/Vite/Vue CLI/Nuxt e marcador configurável.
- Verde somente após prontidão confirmada.
- Console de aplicação e manutenção separados, com até 2.000 linhas por canal.
- Spotless Apply e scripts de formatação/correção Vue.
- Fotos, abas de grupos e branch Git atual.
- Tema, fonte e tamanho da interface acompanham o VS Code. Comandos seguem a fonte do editor; o console mantém a mesma família e oferece ajuste próprio de tamanho.

Execução exige uma janela confiável (Workspace Trust). Java/JDK, Node, Maven/Gradle e demais ferramentas dos projetos continuam sendo necessários. Não há instalação automática de dependências dos projetos.

## Cadastros do aplicativo desktop

Use **Runquor: Importar cadastros do aplicativo** na paleta ou **Importar do aplicativo** na tela vazia. Selecione `%APPDATA%\com.runquor.desktop\projects.json`.

A importação copia os cadastros, fotos e abas sem iniciar aplicações. Pastas já cadastradas não são duplicadas. A extensão mantém seus dados em `globalStorage/runquor-local.runquor`, separados do aplicativo desktop. Não adota nem encerra processos iniciados por outro programa. Encerre uma execução no aplicativo anterior antes de iniciá-la pela extensão.

Esta versão suporta o VS Code desktop e hosts de extensão **Windows x64**. VS Code Web, WSL e hosts Linux/macOS não são suportados pelo motor Windows incluído.

## Comandos

- Runquor: Configurar MCP (Claude/Codex)
- Runquor: Abrir fixo à direita
- Runquor: Abrir à direita
- Runquor: Expandir painel no editor
- Runquor: Adicionar projeto
- Runquor: Importar cadastros do aplicativo

Distribuição local em VSIX; sem publicação no Marketplace.

## Encerramento

O aviso de arquivos alterados e a recarga automática respeitam as regras do Git (`.gitignore`, regras em subpastas e exceções). Arquivos já versionados continuam sendo acompanhados, conforme o comportamento do Git.

A extensão ativa `window.confirmBeforeClose: always` nas preferências do usuário ao iniciar uma aplicação ou tarefa, para usar a confirmação nativa ao fechar a janela do VS Code. Essa preferência afeta todas as janelas e permanece ativa após parar as aplicações. O comando **Runquor: Ativar confirmação ao fechar o VS Code** também permite ativá-la manualmente. A confirmação é da janela inteira: a API pública do VS Code não permite que uma extensão cancele o fechamento com um diálogo próprio.

**Runquor: Encerrar todas as aplicações** mostra os projetos ativos desta janela e pede confirmação. Ocultar a seção ou fechar o painel do Runquor mantém as aplicações funcionando. Fechar a janela dona, recarregar o Extension Host ou encerrar seu processo encerra os processos gerenciados; processos iniciados fora do Runquor não são adotados.

O motor monitora o processo dono e também usa Job Objects do Windows, incluindo os processos filhos. O aplicativo desktop pede confirmação própria quando há aplicações ou tarefas ativas.

### Commit e push

Cada card tem botões **Commit** e **Push**. Para operar em lote, clique em **Selecionar projetos**, marque os cards e use os botões da barra de seleção. A revisão agrupa projetos que compartilham o mesmo repositório e permite escolher arquivos, mensagem e remote. Arquivos novos começam desmarcados; o conteúdo completo dos arquivos marcados será incluído, mesmo quando houver staging parcial. Arquivos fora da seleção que já estavam preparados permanecem no índice. O push envia a branch inteira, incluindo commits anteriores, sem force push.

É necessário ter o Git instalado, identidade e autenticação configuradas. Os hooks do repositório continuam ativos. Resultados e erros aparecem por repositório; um push que falhe não desfaz o commit já criado. A extensão exige uma janela confiável para ações Git.


Documentation: [English](https://github.com/EvandroLucas/Runquor/blob/main/README.md) · [Português](https://github.com/EvandroLucas/Runquor/blob/main/docs/pt-BR/README.md) · [Español](https://github.com/EvandroLucas/Runquor/blob/main/docs/es/README.md) · [Français](https://github.com/EvandroLucas/Runquor/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/EvandroLucas/Runquor/blob/main/docs/de/README.md).
