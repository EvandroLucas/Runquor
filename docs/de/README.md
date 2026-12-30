# Runquor

Java-, Kotlin- und Vue-Projekte unter Windows oder in einer eigenen VS-Code-Seitenleiste starten, neu starten und überwachen.

[English](../../README.md) · [Português (Brasil)](../pt-BR/README.md) · [Español](../es/README.md) · [Français](../fr/README.md) · [Deutsch](README.md)

[Aktuelle Version herunterladen](https://github.com/EvandroLucas/Runquor/releases/latest)

![Projektkarten in Runquor](../images/runquor.png)

## Installation

Runquor unterstützt **Windows x64**. Die Oberfläche ist auf **brasilianischem Portugiesisch**; Installationsprogramm und Dokumentation stehen in den fünf oben genannten Sprachen bereit.

| Variante | Datei unter Releases | Voraussetzungen |
| --- | --- | --- |
| VS-Code-Erweiterung | `runquor-0.16.1-win32-x64.vsix` | VS Code 1.106+ unter Windows x64 |
| Eigenständige Anwendung | `Runquor_0.16.1_x64-setup.exe` | Windows x64 und Microsoft Edge WebView2 |

Die Erweiterung enthält die Rust-Engine: **Die Desktop-Anwendung wird nicht zusätzlich benötigt**. Projekte benötigen weiterhin ihr JDK, Node.js, ihren Paketmanager und ihre Abhängigkeiten. Für Git-Aktionen muss Git installiert und eingerichtet sein. Runquor installiert keine Projektabhängigkeiten.

**VS Code:** `.vsix` herunterladen, `Ctrl+Shift+P` drücken, **Extensions: Install from VSIX…** ausführen und die Datei auswählen. Bei Aufforderung das Fenster neu laden. Das Runquor-Symbol rechts oben im Editor oder **Runquor: Abrir fixo à direita** öffnet die rechte Seitenleiste. **Expandir painel** öffnet eine größere Ansicht. Alternativ: `code --install-extension .\runquor-0.16.1-win32-x64.vsix`.

**Windows:** `.exe` starten, Sprache auswählen und dem Assistenten folgen. Die Installation gilt für den aktuellen Benutzer. Runquor über das Startmenü öffnen; fehlendes WebView2 muss gegebenenfalls installiert werden.

Die ausführbare Datei hat keine Authenticode-Signatur. Windows kann vor einem unbekannten Herausgeber warnen. Prüfen Sie Herkunft und SHA-256-Prüfsummen, bevor Sie die Ausführung erlauben. Prüfsummen bestätigen die Integrität, nicht die Identität des Herausgebers.

## Verwendung

1. **Adicionar projeto**: Ordner auswählen, vorgeschlagenen Befehl prüfen und speichern. Unter `⋮ → Editar projeto` anpassen.
2. **Executar**: Projekt starten. **Iniciando** bedeutet Startvorgang; **Pronto** erscheint nach Erkennung des Bereitschaftsmarkers.
3. **Console**: Protokolle mit einstellbarer Schriftgröße, einklappbaren Einträgen, Zeilenumbruch und optionalen Metadaten anzeigen.
4. **Reiniciar**: stoppen und erneut starten. **Encerrar**: Prozess und seine untergeordneten Prozesse beenden.

Mehrere Projekte können gleichzeitig laufen. **Novo grupo** erstellt einen Tab; **Adicionar pasta** und **Adicionar existentes** fügen Projekte hinzu. Im Projekteditor lässt sich ein Bild hinterlegen.

Die Erweiterung merkt sich die Gruppenauswahl **pro VS-Code-Ordner/Workspace**, einschließlich **Todos os projetos**. Beim erneuten Öffnen und beim Wechsel zwischen Seitenleiste und Editorpanel bleibt die Auswahl erhalten. Wird die Gruppe gelöscht, werden wieder alle Projekte angezeigt.

Aktive Projekte zeigen eine **anklickbare URL**, die den Standardbrowser öffnet. Vue/Vite-Adressen sowie Spring-Boot-Port, HTTPS und Kontext werden aus Protokollen erkannt. **URL do projeto (opcional)** erlaubt eine eigene Adresse, etwa Swagger. Beim Stoppen/Neustarten wird der Laufzeitlink zurückgesetzt; die URL erscheint auch in der MCP-Liste.

### Bereitschaft und Hot Reload

Spring Boot wird anhand von `Started … in … seconds (process running for …)` erkannt. Vite, Vue CLI und Nuxt haben eigene Marker. Jede Anwendung kann `RUNQUOR_READY` ausgeben oder einen eigenen **Marcador de prontidão** verwenden. Das ist ein Startsignal aus dem Protokoll, keine kontinuierliche Zustandsprüfung. Ohne Marker bleibt die Karte bei **Iniciando**.

In VS Code bleibt natives Vue/Vite-HMR aktiv. Spring DevTools kann beim Speichern kompilieren; eigene Reload-Befehle und Neustarts beim Speichern sind konfigurierbar. Änderungsanzeigen beachten Git ignore und unterscheiden Hot Reload von erforderlichen Neustarts. [Erweiterte Anleitung auf Portugiesisch](../../vscode/README.md).

### Formatierung, Tests und Benachrichtigungen

- **Formatar** führt erkannte Spotless-, ktlint/Detekt- oder Vue/Node-Skripte aus. Der Tooltip nennt die Werkzeuge. Der anpassbare Befehl verändert Dateien entsprechend seiner Konfiguration.
- **Testar** führt Maven/Gradle-Tests oder ein vorhandenes Vue/Node-Testskript aus, mit eigener Konsole, Ergebnis und Abbruch. Vue benötigt eine konfigurierte Testsuite; Runquor erstellt keine Tests.
- Die **Glocke** aktiviert Bereitschafts- und Fehlerbenachrichtigungen samt Anforderung des Windows-Benachrichtigungstons. Windows-Einstellungen und Nicht stören können dies unterdrücken.
- `⋮ → Avançado` nimmt eine wörtliche Teilzeichenfolge für bekannte Fehler an. Passende Fehler und Stacktraces werden orange angezeigt und lösen keine Fehlerbenachrichtigung aus.

### Commit und Push

**Commit** oder **Push** auf einer Karte verwenden. Für mehrere Projekte **Selecionar projetos** wählen, Karten markieren und die Auswahlleiste verwenden. Dateien, Branch, Remote und Ziel prüfen, Nachricht eingeben und optional **Fazer push após o commit** aktivieren.

Neue Dateien sind zunächst nicht ausgewählt. Der **gesamte aktuelle Inhalt** ausgewählter Dateien wird committet, einschließlich nicht vorgemerkter Änderungen. Vorgemerkte Dateien außerhalb der Auswahl bleiben im Index. Projekte desselben Repositorys werden zusammengefasst. Push überträgt die Commits des Branches, auch frühere, ohne Force-Push. Ergebnisse werden pro Repository angezeigt; ein fehlgeschlagener Push macht einen Commit nicht rückgängig. Git-Identität und Anmeldung müssen eingerichtet sein; Hooks bleiben aktiv.

### MCP für Claude Code und Codex

MCP 0.16.1 bietet neun Werkzeuge: Anwendungen starten/neu starten/stoppen, Tests und Formatierung ausführen/abbrechen, Projekte auflisten und Protokolle lesen. Nach dem VSIX-Update VS Code neu laden und die MCP-Sitzung des Agenten neu verbinden. Lange Aufgaben können ohne Warten gestartet und separat abgebrochen werden.

Die **VS-Code-Erweiterung** kann Projekte auflisten, eigene Ausführungen neu starten/stoppen und Protokolle lesen. **Runquor: Configurar MCP (Claude/Codex)** ausführen, Client wählen und den kopierten Befehl einmal ausführen. Node.js 20+ muss im PATH liegen. Beispiel: „Starte meine API über Runquor neu und prüfe ihre Bereitschaft.“ Die Desktop-Anwendung bietet kein MCP. [Ausführliche Anleitung](../../vscode/MCP.md).

## Aktualisieren, deinstallieren und Fehler beheben

Projekte vor Updates oder dem Neuladen von VS Code stoppen. Neue VSIX-Datei oder neues Installationsprogramm verwenden. Beide Varianten haben getrennte Registrierungen; **Runquor: Importar cadastros do aplicativo** kopiert Desktop-Einträge ohne laufende Prozesse zu übernehmen.

Das Verbergen/Schließen der Ansicht lässt Prozesse weiterlaufen. Das Schließen/Neuladen des VS-Code-Fensters beendet seine Prozesse; das Schließen der Desktop-Anwendung beendet deren Prozesse. Runquor übernimmt keine Server aus fremden Terminals. Das Entfernen eines Eintrags erhält den Projektordner.

Unter Erweiterungen in VS Code oder **Windows-Einstellungen → Apps → Installierte Apps → Runquor** deinstallieren. Ihre Projekte werden nicht gelöscht.

- Befehl nicht gefunden: Runtime/Paketmanager installieren und Runquor oder VS Code für einen aktualisierten PATH neu öffnen.
- Vue startet nicht: Abhängigkeiten installieren und Skript prüfen.
- Dauerhaft **Iniciando**: Konsole und Bereitschaftsmarker prüfen.
- Push schlägt fehl: Remote, Anmeldung, Hooks und abweichende Branches prüfen. Kein automatischer Rebase oder Force-Push.
- VS Code verweigert Ausführung: Workspace nur vertrauen, wenn Sie seinem Code und seinen Befehlen vertrauen.
- Kein Ton/Hinweis: Glocke aktivieren und Windows-Benachrichtigungen/Nicht stören prüfen.

[Entwicklung](../../CONTRIBUTING.md) · [Releases](../RELEASING.md) · [Änderungen](../../CHANGELOG.md).

Runquor steht unter der [MIT-Lizenz](../../LICENSE). Drittanbieterkomponenten behalten ihre eigenen Lizenzen.
