# Runquor

Execute, reinicie e acompanhe projetos Java, Kotlin e Vue em uma aplicação Windows ou na lateral direita do VS Code.

[English](../../README.md) · [Português (Brasil)](README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md)

[Baixar a versão mais recente](https://github.com/EvandroLucas/Runquor/releases/latest)

![Cards de projetos com console, prontidão e ações Git](../images/runquor.png)

## Instalação

Destinado a **Windows x64**. A interface está em **português do Brasil**; o instalador e os guias estão disponíveis nos cinco idiomas acima.

| Versão | Arquivo em Releases | Requisitos |
| --- | --- | --- |
| Extensão VS Code | `runquor-0.16.1-win32-x64.vsix` | VS Code 1.106+ no Windows x64 |
| Aplicativo independente | `Runquor_0.16.1_x64-setup.exe` | Windows x64 e Microsoft Edge WebView2 |

A extensão já contém o motor Rust: **não precisa do desktop instalado**. Os projetos precisam do JDK, Node.js, gerenciador de pacotes e dependências que normalmente utilizam. As ações Git precisam do Git instalado e configurado. O Runquor não instala dependências dos projetos.

### No VS Code

1. Baixe o `.vsix` em Releases; o ZIP do código-fonte não é o instalador.
2. Pressione `Ctrl+Shift+P`, execute **Extensions: Install from VSIX…** e selecione o arquivo.
3. Recarregue, se solicitado. Clique no ícone Runquor no canto superior direito do editor ou execute **Runquor: Abrir fixo à direita**.
4. **Expandir painel** abre os cards em uma área maior do editor.

Alternativa: `code --install-extension .\runquor-0.16.1-win32-x64.vsix`.

### Aplicativo Windows

1. Execute `Runquor_0.16.1_x64-setup.exe`.
2. Escolha o idioma e conclua o assistente. A instalação é feita para o usuário atual.
3. Abra Runquor pelo menu Iniciar. Se o WebView2 estiver ausente, sua instalação pode ser necessária.

O executável não tem assinatura Authenticode; o Windows pode alertar sobre um editor desconhecido. Confira o código, a origem do release e os hashes SHA-256 antes de decidir executá-lo. Os hashes verificam integridade, sem substituir uma assinatura confiável.

## Uso

1. **Adicionar projeto**: escolha a pasta, confira o comando sugerido e salve. Ajuste em `⋮ → Editar projeto`.
2. **Executar**: o card mostra **Iniciando** até detectar o marcador e mudar para **Pronto**.
3. **Console**: consulte logs, ajuste a fonte, recolha entradas e configure quebra de linha e metadados.
4. **Reiniciar**: encerra e inicia novamente. **Encerrar** para o processo e seus descendentes.

Vários projetos podem rodar simultaneamente. Crie abas em **Novo grupo** e use **Adicionar pasta** ou **Adicionar existentes** dentro do grupo. O editor permite adicionar uma foto ao projeto.

A extensão lembra o grupo selecionado **por pasta/workspace do VS Code**, inclusive **Todos os projetos**. Ao reabrir a pasta, restaura sua própria seleção; trocar entre a lateral e o painel também preserva o grupo. Se ele for removido, a visualização volta para Todos os projetos.

Projetos em execução mostram uma **URL clicável**, que abre no navegador padrão. A detecção usa os endereços Vue/Vite e a porta, HTTPS e contexto publicados pelo Spring Boot nos logs. No editor, **URL do projeto (opcional)** permite definir um endereço específico, como o Swagger. Links de execução são limpos ao parar/reiniciar; a URL também aparece na listagem MCP.

### Prontidão e recarga

Spring Boot fica pronto após `Started … in … seconds (process running for …)`. Vite, Vue CLI e Nuxt têm marcadores próprios. Qualquer aplicação pode imprimir `RUNQUOR_READY` ou usar um **Marcador de prontidão** personalizado. É um marco de inicialização no log, sem monitoramento contínuo de saúde. Sem marcador reconhecido, o card permanece em **Iniciando**.

No VS Code, Vue/Vite mantém o HMR nativo. Spring DevTools pode usar recompilação ao salvar; há também comando próprio e reinício ao salvar. O aviso de arquivos alterados respeita o Git ignore e distingue recarga de alterações que precisam de reinício. [Configuração avançada](../../vscode/README.md).

### Formatação, testes e notificações

- **Formatar** usa Spotless, ktlint/Detekt ou scripts Vue/Node detectados. O tooltip informa as tecnologias e o editor permite alterar o comando. A formatação modifica os arquivos conforme esse comando.
- **Testar** executa Maven/Gradle ou o script de testes Vue/Node existente, com console, resultado e cancelamento próprios. Vue precisa de uma suíte configurada; o Runquor não cria testes automaticamente.
- O **sino** habilita notificações de prontidão e erro. Os toasts solicitam o som de notificação, sujeito às configurações do Windows e ao Não Perturbe.
- Em `⋮ → Avançado`, configure uma substring literal para erros conhecidos. Os correspondentes e seus stack traces ficam laranjas e não disparam notificação de erro.

### Commit e push

Use **Commit** ou **Push** no card. Para vários projetos, clique em **Selecionar projetos**, marque os cards e use a barra de seleção.

A revisão mostra arquivos, branch, remote e destino. Selecione os arquivos, informe a mensagem e, se quiser, marque **Fazer push após o commit**. Arquivos novos começam desmarcados. O **conteúdo atual completo** dos arquivos marcados entra no commit, incluindo trechos não preparados. Arquivos preparados fora da seleção continuam no índice. Projetos no mesmo repositório são agrupados. O push envia os commits da branch, inclusive os anteriores, sem force push. O resultado é individual; falhar no push não desfaz um commit criado. Identidade e autenticação Git devem estar configuradas; os hooks continuam ativos.

### MCP para Claude Code e Codex

O MCP 0.16.1 tem nove ferramentas: iniciar/reiniciar/parar aplicações, executar/cancelar testes, executar/cancelar formatação, listar projetos e ler logs. Após atualizar o VSIX, recarregue o VS Code e reconecte a sessão MCP do agente para atualizar a lista. Tarefas longas podem iniciar sem espera e ser acompanhadas ou canceladas separadamente.

Disponível na **extensão VS Code**: listar projetos, reiniciar ou parar execuções próprias e consultar logs. Execute **Runquor: Configurar MCP (Claude/Codex)**, escolha o cliente e rode uma vez o comando copiado. Requer Node.js 20+ no PATH. Exemplo: “Reinicie minha API pelo Runquor e confira se ficou pronta”. O desktop não expõe MCP. [Guia completo](../../vscode/MCP.md).

## Atualização e remoção

Encerre os projetos antes de atualizar ou recarregar o VS Code. Instale o novo VSIX ou o instalador mais recente. Desktop e extensão têm cadastros separados. **Runquor: Importar cadastros do aplicativo** copia os cadastros sem transferir processos em execução.

Ocultar/fechar a view mantém as aplicações rodando. Fechar/recarregar a janela do VS Code encerra os processos iniciados por ela. Fechar o desktop encerra suas próprias execuções. O Runquor não assume servidores iniciados em outros terminais. Remover um cadastro preserva a pasta do projeto.

Desinstale a extensão pela área de Extensões do VS Code. Para o desktop, use **Configurações do Windows → Aplicativos → Aplicativos instalados → Runquor**. Desinstalar o gerenciador não apaga seus projetos.

## Problemas comuns

| Problema | Verificação |
| --- | --- |
| Comando não encontrado | Instale JDK/Node/gerenciador e reabra Runquor ou VS Code para atualizar o PATH. |
| Vue não inicia | Instale as dependências e confira o script. |
| Card continua iniciando | Consulte o console e ajuste o marcador de prontidão. |
| Push falha | Confira remote, credenciais, hooks e divergências na saída do Git. Não há force push ou rebase automático. |
| VS Code recusa execução | Confie no workspace apenas se confiar no código e comandos. |
| Sem notificação/som | Ative o sino e confira notificações e Não Perturbe no Windows. |

[Compilar e contribuir](../../CONTRIBUTING.md) · [Preparar um release](../RELEASING.md) · [Histórico](../../CHANGELOG.md).

O Runquor está disponível sob a [licença MIT](../../LICENSE). Componentes de terceiros mantêm suas próprias licenças; os avisos acompanham o release.
