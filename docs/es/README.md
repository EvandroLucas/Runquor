# Runquor

Ejecuta, reinicia y supervisa proyectos Java, Kotlin y Vue desde Windows o una barra lateral dedicada de VS Code.

[English](../../README.md) · [Português (Brasil)](../pt-BR/README.md) · [Español](README.md) · [Français](../fr/README.md) · [Deutsch](../de/README.md)

[Descargar la última versión](https://github.com/EvandroLucas/Runquor/releases/latest)

![Tarjetas de proyectos en Runquor](../images/runquor.png)

## Instalación

Compatible con **Windows x64**. La interfaz de la aplicación está en **portugués de Brasil**; el instalador y la documentación están disponibles en los cinco idiomas indicados.

| Opción | Archivo de Releases | Requisitos |
| --- | --- | --- |
| Extensión VS Code | `runquor-0.16.1-win32-x64.vsix` | VS Code 1.106+ en Windows x64 |
| Aplicación independiente | `Runquor_0.16.1_x64-setup.exe` | Windows x64 y Microsoft Edge WebView2 |

La extensión incluye el motor Rust y **no requiere instalar la aplicación independiente**. Los proyectos necesitan su JDK, Node.js, gestor de paquetes y dependencias habituales. Las operaciones Git requieren Git instalado y configurado. Runquor no instala dependencias de los proyectos.

**VS Code:** descarga el `.vsix`, pulsa `Ctrl+Shift+P`, ejecuta **Extensions: Install from VSIX…** y selecciona el archivo. Recarga la ventana si se solicita. Abre el icono Runquor en la parte superior derecha del editor o ejecuta **Runquor: Abrir fixo à direita**. **Expandir painel** abre una vista más grande. También puedes usar `code --install-extension .\runquor-0.16.1-win32-x64.vsix`.

**Windows:** ejecuta el `.exe`, elige el idioma y completa el asistente. Se instala para el usuario actual. Abre Runquor desde Inicio; puede ser necesario instalar WebView2 si no está disponible.

El ejecutable no tiene firma Authenticode. Windows puede advertir que el editor es desconocido. Comprueba el origen del release y los hashes SHA-256 antes de decidir ejecutarlo. Los hashes verifican integridad, no la identidad del editor.

## Uso

1. **Adicionar projeto**: selecciona una carpeta, revisa el comando sugerido y guarda. Modifícalo en `⋮ → Editar projeto`.
2. **Executar**: inicia el proyecto. **Iniciando** significa que está arrancando; **Pronto**, que se detectó el marcador de disponibilidad.
3. **Console**: muestra los registros, con tamaño de letra ajustable, entradas plegables, ajuste de línea y metadatos opcionales.
4. **Reiniciar**: detiene y vuelve a iniciar. **Encerrar**: detiene el proceso y sus descendientes.

Puedes ejecutar varios proyectos a la vez. **Novo grupo** crea una pestaña; **Adicionar pasta** y **Adicionar existentes** añaden proyectos al grupo. El editor permite asignar una imagen al proyecto.

La extensión recuerda el grupo seleccionado **por carpeta/workspace de VS Code**, incluido **Todos os projetos**. Al reabrir la carpeta o cambiar entre panel y barra lateral se conserva su selección. Si el grupo se elimina, vuelve a Todos los proyectos.

Los proyectos activos muestran una **URL pulsable** que abre el navegador predeterminado. Se detectan direcciones Vue/Vite y puerto, HTTPS y contexto de Spring Boot en los registros. **URL do projeto (opcional)** permite indicar otra dirección, como Swagger. El enlace de ejecución se limpia al detener/reiniciar y la URL también está en la lista MCP.

### Disponibilidad y recarga

Spring Boot se reconoce por `Started … in … seconds (process running for …)`. Vite, Vue CLI y Nuxt tienen marcadores propios. Cualquier aplicación puede imprimir `RUNQUOR_READY` o usar un **Marcador de prontidão** personalizado. Es una señal del registro de inicio, no una comprobación continua de salud. Sin marcador, permanece **Iniciando**.

En VS Code, Vue/Vite conserva HMR nativo. Spring DevTools puede usar compilación al guardar; también puedes configurar un comando de recarga o reinicio al guardar. Los avisos de cambios respetan Git ignore y distinguen recarga de reinicio necesario. [Guía avanzada en portugués](../../vscode/README.md).

### Formato, pruebas y notificaciones

- **Formatar** ejecuta Spotless, ktlint/Detekt o scripts Vue/Node detectados. El tooltip muestra las herramientas; el comando es editable y modifica archivos según su configuración.
- **Testar** ejecuta Maven/Gradle o un script Vue/Node existente, con consola, resultado y cancelación propios. Vue necesita una suite configurada; Runquor no crea pruebas.
- La **campana** habilita avisos de disponibilidad y errores con solicitud de sonido. Windows y No molestar pueden silenciarlos.
- `⋮ → Avançado` permite definir una subcadena literal para errores conocidos. Los errores coincidentes y sus trazas se muestran en naranja sin notificación de error.

### Commit y push

Pulsa **Commit** o **Push** en una tarjeta. Para varias, usa **Selecionar projetos**, marca las tarjetas y utiliza la barra de selección. Revisa archivos, branch, remote y destino; escribe un mensaje y, si quieres, activa **Fazer push após o commit**.

Los archivos nuevos empiezan desmarcados. Se incluye el **contenido actual completo** de cada archivo marcado, incluso cambios no preparados. Los archivos preparados fuera de la selección permanecen preparados. Los proyectos del mismo repositorio se agrupan. Push envía los commits de la rama, incluidos los anteriores, sin force push. Hay un resultado por repositorio; un push fallido no deshace un commit. Configura identidad y autenticación Git previamente; los hooks permanecen activos.

### MCP para Claude Code y Codex

MCP 0.16.1 incluye nueve herramientas: iniciar/reiniciar/detener aplicaciones, ejecutar/cancelar pruebas, ejecutar/cancelar formato, listar proyectos y leer registros. Tras actualizar el VSIX, recarga VS Code y reconecta la sesión MCP del agente. Las tareas largas pueden iniciarse sin espera y cancelarse por separado.

La **extensión VS Code** permite listar proyectos, reiniciar/detener ejecuciones propias y leer registros. Ejecuta **Runquor: Configurar MCP (Claude/Codex)**, elige el cliente y ejecuta una vez el comando copiado. Requiere Node.js 20+ en PATH. Ejemplo: «Reinicia mi API mediante Runquor y comprueba si está lista». La aplicación independiente no expone MCP. [Guía detallada](../../vscode/MCP.md).

## Actualizar, desinstalar y resolver problemas

Detén los proyectos antes de actualizar o recargar VS Code. Instala el nuevo VSIX o instalador. Las dos versiones mantienen registros separados; **Runquor: Importar cadastros do aplicativo** copia registros del escritorio sin transferir procesos.

Ocultar/cerrar la vista conserva las ejecuciones. Cerrar/recargar la ventana de VS Code detiene sus procesos; cerrar la aplicación independiente detiene los suyos. Runquor no adopta servidores de otros terminales. Eliminar un registro conserva la carpeta del proyecto.

Desinstala desde Extensiones de VS Code o **Configuración de Windows → Aplicaciones → Aplicaciones instaladas → Runquor**. No se eliminan tus proyectos.

- Comando no encontrado: instala el runtime/gestor necesario y reinicia Runquor o VS Code para actualizar PATH.
- Vue no arranca: instala sus dependencias y verifica el script.
- **Iniciando** permanente: revisa consola y marcador de disponibilidad.
- Push fallido: comprueba remote, credenciales, hooks y divergencias. No hay rebase ni force push automático.
- VS Code rechaza ejecutar: confía en el workspace solo si confías en sus comandos.
- Sin sonido/aviso: activa la campana y revisa las notificaciones de Windows y No molestar.

[Desarrollo](../../CONTRIBUTING.md) · [Releases](../RELEASING.md) · [Cambios](../../CHANGELOG.md).

Runquor se distribuye bajo la [licencia MIT](../../LICENSE). Los componentes de terceros conservan sus propias licencias.
