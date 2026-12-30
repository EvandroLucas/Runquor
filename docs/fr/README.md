# Runquor

Lancez, redémarrez et surveillez vos projets Java, Kotlin et Vue dans Windows ou dans une barre latérale dédiée de VS Code.

[English](../../README.md) · [Português (Brasil)](../pt-BR/README.md) · [Español](../es/README.md) · [Français](README.md) · [Deutsch](../de/README.md)

[Télécharger la dernière version](https://github.com/EvandroLucas/Runquor/releases/latest)

![Cartes de projets dans Runquor](../images/runquor.png)

## Installation

Runquor cible **Windows x64**. Son interface est en **portugais du Brésil** ; l'installateur et la documentation existent dans les cinq langues ci-dessus.

| Version | Fichier dans Releases | Prérequis |
| --- | --- | --- |
| Extension VS Code | `runquor-0.16.1-win32-x64.vsix` | VS Code 1.106+ sur Windows x64 |
| Application autonome | `Runquor_0.16.1_x64-setup.exe` | Windows x64 et Microsoft Edge WebView2 |

L'extension contient son moteur Rust : **l'application autonome n'est pas nécessaire**. Les projets doivent disposer de leurs JDK, Node.js, gestionnaires de paquets et dépendances habituels. Les opérations Git nécessitent Git installé et configuré. Runquor n'installe pas les dépendances des projets.

**VS Code :** téléchargez le `.vsix`, ouvrez `Ctrl+Shift+P`, lancez **Extensions: Install from VSIX…** et choisissez le fichier. Rechargez la fenêtre si demandé. Cliquez sur l'icône Runquor en haut à droite de l'éditeur ou lancez **Runquor: Abrir fixo à direita**. **Expandir painel** ouvre une vue plus grande. Autre méthode : `code --install-extension .\runquor-0.16.1-win32-x64.vsix`.

**Windows :** lancez le `.exe`, choisissez la langue et suivez l'assistant. L'installation concerne l'utilisateur actuel. Ouvrez Runquor dans le menu Démarrer ; WebView2 peut nécessiter une installation s'il est absent.

L'exécutable n'est pas signé avec Authenticode. Windows peut signaler un éditeur inconnu. Vérifiez l'origine du release et les sommes SHA-256 avant de décider de l'exécuter. Ces sommes vérifient l'intégrité, pas l'identité de l'éditeur.

## Utilisation

1. **Adicionar projeto** : choisissez un dossier, vérifiez la commande proposée et enregistrez. Modifiez-la dans `⋮ → Editar projeto`.
2. **Executar** : démarre le projet. **Iniciando** indique le démarrage ; **Pronto** apparaît après détection du marqueur de disponibilité.
3. **Console** : consultez les journaux avec taille de police réglable, entrées repliables, retour à la ligne et métadonnées facultatives.
4. **Reiniciar** : arrête puis relance. **Encerrar** : arrête le processus et ses descendants.

Plusieurs projets peuvent fonctionner ensemble. **Novo grupo** crée un onglet ; **Adicionar pasta** et **Adicionar existentes** ajoutent des projets au groupe. L'éditeur permet d'ajouter une image au projet.

L'extension mémorise le groupe sélectionné **par dossier/workspace VS Code**, y compris **Todos os projetos**. La sélection est restaurée à la réouverture du dossier et conservée entre panneau et barre latérale. Si le groupe est supprimé, tous les projets sont affichés.

Les projets actifs affichent une **URL cliquable** ouvrant le navigateur par défaut. Les adresses Vue/Vite et le port, HTTPS et contexte Spring Boot sont détectés dans les journaux. **URL do projeto (opcional)** permet de choisir une adresse, par exemple Swagger. Le lien d'exécution est réinitialisé à l'arrêt/redémarrage ; l'URL figure aussi dans la liste MCP.

### Disponibilité et rechargement

Spring Boot est reconnu par `Started … in … seconds (process running for …)`. Vite, Vue CLI et Nuxt ont leurs marqueurs. Toute application peut afficher `RUNQUOR_READY` ou utiliser un **Marcador de prontidão** personnalisé. Il s'agit d'un signal au démarrage, sans contrôle de santé continu. Sans marqueur reconnu, la carte reste **Iniciando**.

Dans VS Code, Vue/Vite conserve son HMR natif. Spring DevTools peut utiliser la compilation à l'enregistrement ; une commande personnalisée ou un redémarrage à l'enregistrement sont configurables. Les alertes de fichiers modifiés respectent Git ignore et distinguent rechargement et redémarrage nécessaire. [Guide avancé en portugais](../../vscode/README.md).

### Formatage, tests et notifications

- **Formatar** exécute Spotless, ktlint/Detekt ou des scripts Vue/Node détectés. L'infobulle indique les outils ; la commande peut être modifiée et agit sur les fichiers selon sa configuration.
- **Testar** lance Maven/Gradle ou un script de tests Vue/Node existant, avec console, résultat et annulation indépendants. Vue nécessite une suite configurée ; Runquor ne crée pas de tests.
- La **cloche** active les notifications de disponibilité et d'erreur, avec demande de son Windows. Les paramètres Windows et Ne pas déranger peuvent les supprimer.
- `⋮ → Avançado` accepte une sous-chaîne littérale pour les erreurs connues. Les erreurs correspondantes et leurs traces deviennent orange sans notification d'erreur.

### Commit et push

Utilisez **Commit** ou **Push** sur une carte. Pour plusieurs projets, choisissez **Selecionar projetos**, cochez les cartes et utilisez la barre de sélection. Vérifiez fichiers, branche, remote et destination ; saisissez un message et activez éventuellement **Fazer push após o commit**.

Les nouveaux fichiers sont décochés par défaut. Le **contenu actuel complet** de chaque fichier coché est inclus, même les changements non indexés. Les fichiers indexés hors sélection restent dans l'index. Les projets partageant un dépôt sont regroupés. Le push envoie les commits de la branche, y compris les précédents, sans force push. Chaque dépôt a son résultat ; un échec du push n'annule pas un commit créé. Configurez identité/authentification Git au préalable ; les hooks restent actifs.

### MCP pour Claude Code et Codex

MCP 0.16.1 propose neuf outils : démarrer/redémarrer/arrêter les applications, exécuter/annuler les tests et le formatage, lister les projets et lire les journaux. Après la mise à jour du VSIX, rechargez VS Code et reconnectez la session MCP de l'agent. Les tâches longues peuvent démarrer sans attente et être annulées séparément.

L'**extension VS Code** permet de lister les projets, redémarrer/arrêter ses propres exécutions et lire les journaux. Lancez **Runquor: Configurar MCP (Claude/Codex)**, choisissez le client et exécutez une fois la commande copiée. Node.js 20+ doit être dans PATH. Exemple : « Redémarre mon API via Runquor et vérifie sa disponibilité ». L'application autonome n'expose pas MCP. [Guide détaillé](../../vscode/MCP.md).

## Mise à jour, désinstallation et dépannage

Arrêtez les projets avant une mise à jour ou un rechargement de VS Code. Installez le nouveau VSIX ou installateur. Les registres sont séparés ; **Runquor: Importar cadastros do aplicativo** copie les inscriptions du bureau sans transférer les processus.

Masquer/fermer la vue conserve les exécutions. Fermer/recharger la fenêtre VS Code arrête ses processus ; fermer l'application autonome arrête les siens. Runquor ne récupère pas les serveurs d'autres terminaux. Supprimer une inscription préserve le dossier du projet.

Désinstallez depuis Extensions dans VS Code ou **Paramètres Windows → Applications → Applications installées → Runquor**. Vos projets ne sont pas supprimés.

- Commande introuvable : installez le runtime/gestionnaire et relancez Runquor ou VS Code pour actualiser PATH.
- Vue ne démarre pas : installez ses dépendances et vérifiez le script.
- **Iniciando** permanent : consultez la console et le marqueur.
- Push en échec : vérifiez remote, authentification, hooks et divergences. Aucun rebase ou force push automatique.
- Exécution refusée par VS Code : faites confiance au workspace uniquement si vous faites confiance à ses commandes.
- Pas de son/notification : activez la cloche et vérifiez Windows et Ne pas déranger.

[Développement](../../CONTRIBUTING.md) · [Releases](../RELEASING.md) · [Historique](../../CHANGELOG.md).

Runquor est distribué sous [licence MIT](../../LICENSE). Les composants tiers conservent leurs propres licences.
