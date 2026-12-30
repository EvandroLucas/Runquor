use crate::metadata;
use crate::process::{self, LogBuffer, LogLine, Run};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    id: String,
    name: String,
    path: String,
    command: String,
    kind: String,
    #[serde(default)]
    group: String,
    #[serde(default)]
    photo: String,
    #[serde(default)]
    ready_marker: String,
    #[serde(default)]
    maintenance_command: String,
    #[serde(default)]
    test_command: String,
    #[serde(default)]
    reload_mode: String,
    #[serde(default)]
    reload_command: String,
    #[serde(default)]
    notifications_enabled: bool,
    #[serde(default)]
    ignored_error_substring: String,
    #[serde(default)]
    url_override: String,
}
#[derive(Default, Serialize, Deserialize)]
struct Registry {
    projects: Vec<Project>,
    #[serde(default)]
    groups: Vec<String>,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum RegistryInput {
    Legacy(Vec<Project>),
    Current(Registry),
}
fn load_registry(bytes: &[u8]) -> Result<Registry, serde_json::Error> {
    Ok(match serde_json::from_slice::<RegistryInput>(bytes)? {
        RegistryInput::Legacy(mut projects) => {
            for p in &mut projects {
                if p.maintenance_command.is_empty() {
                    p.maintenance_command = metadata::maintenance(Path::new(&p.path), &p.kind);
                }
            }
            Registry {
                projects,
                groups: vec![],
            }
        }
        RegistryInput::Current(registry) => registry,
    })
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectView {
    #[serde(flatten)]
    project: Project,
    running: bool,
    pid: Option<u32>,
    started_at: Option<u64>,
    exit_code: Option<i32>,
    status: String,
    ready_at: Option<u64>,
    url: Option<String>,
    branch: Option<String>,
    test_status: String,
    test_exit_code: Option<i32>,
    maintenance_status: String,
    maintenance_tools: Vec<String>,
    maintenance_exit_code: Option<i32>,
    reload_support: crate::reload::Support,
    reload_status: String,
    reload_exit_code: Option<i32>,
    console_activity: process::ConsoleActivity,
    log_revisions: HashMap<String, u64>,
}
struct Data {
    notifications: crate::notifications::Tracker,
    notification_filters: HashMap<String, String>,
    projects: Vec<Project>,
    groups: Vec<String>,
    runs: HashMap<String, Run>,
    logs: HashMap<String, Arc<Mutex<LogBuffer>>>,
    test_runs: HashMap<String, Run>,
    test_logs: HashMap<String, Arc<Mutex<LogBuffer>>>,
    maintenance_runs: HashMap<String, Run>,
    maintenance_logs: HashMap<String, Arc<Mutex<LogBuffer>>>,
    reload_runs: HashMap<String, Run>,
    reload_logs: HashMap<String, Arc<Mutex<LogBuffer>>>,
}
pub struct Store {
    git: crate::git::Service,
    file: PathBuf,
    data: Mutex<Data>,
}
fn apply_error_filter(data: &Data, project: &Project) {
    for logs in [
        &data.logs,
        &data.test_logs,
        &data.maintenance_logs,
        &data.reload_logs,
    ] {
        if let Some(logs) = logs.get(&project.id) {
            logs.lock()
                .unwrap()
                .set_error_filter(&project.ignored_error_substring);
        }
    }
}
fn notification_watermark(data: &Data, id: &str) -> u64 {
    [
        &data.logs,
        &data.test_logs,
        &data.maintenance_logs,
        &data.reload_logs,
    ]
    .into_iter()
    .filter_map(|logs| logs.get(id))
    .map(|logs| logs.lock().unwrap().latest_order())
    .max()
    .unwrap_or(0)
}
fn notification_baseline(data: &Data, project: &Project) -> crate::notifications::Snapshot {
    let mut snapshot = notification_snapshot(data, project);
    snapshot.error = Some((notification_watermark(data, &project.id), String::new()));
    snapshot
}
fn validate_error_filter(substring: &str) -> Result<(), String> {
    if substring.chars().count() > 500 || substring.contains(['\n', '\r', '\0']) {
        return Err("O filtro deve ter uma única linha, com até 500 caracteres.".into());
    }
    Ok(())
}

fn notification_snapshot(data: &Data, project: &Project) -> crate::notifications::Snapshot {
    let app = data.logs.get(&project.id).and_then(|logs| logs.lock().ok());
    let generation = app
        .as_ref()
        .map_or(0, |logs| logs.notification_generation());
    let ready_at = if data.runs.get(&project.id).is_some_and(|run| run.running) {
        app.as_ref().and_then(|logs| logs.readiness.ready_at)
    } else {
        None
    };
    let app_error = app
        .as_ref()
        .and_then(|logs| logs.latest_error_since(generation));
    drop(app);
    let error = [
        app_error,
        data.test_logs
            .get(&project.id)
            .and_then(|logs| logs.lock().ok()?.latest_error_since(generation)),
        data.maintenance_logs
            .get(&project.id)
            .and_then(|logs| logs.lock().ok()?.latest_error_since(generation)),
        data.reload_logs
            .get(&project.id)
            .and_then(|logs| logs.lock().ok()?.latest_error_since(generation)),
    ]
    .into_iter()
    .flatten()
    .max_by_key(|error| error.0);
    crate::notifications::Snapshot {
        id: project.id.clone(),
        name: project.name.clone(),
        enabled: project.notifications_enabled,
        generation,
        ready_at,
        error,
    }
}

pub fn detect(path: &Path) -> Project {
    let mut project = Project {
        id: format!("{:x}", process::now()),
        name: path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned(),
        path: path.to_string_lossy().into_owned(),
        command: String::new(),
        kind: "Outro".into(),
        group: String::new(),
        photo: String::new(),
        ready_marker: String::new(),
        maintenance_command: String::new(),
        test_command: String::new(),
        reload_mode: "auto".into(),
        reload_command: String::new(),
        notifications_enabled: false,
        ignored_error_substring: String::new(),
        url_override: String::new(),
    };
    if let Ok(text) = fs::read_to_string(path.join("package.json")) {
        if let Ok(package) = serde_json::from_str::<serde_json::Value>(&text) {
            let vue = package["dependencies"]["vue"].is_string()
                || package["devDependencies"]["vue"].is_string()
                || package["dependencies"]["nuxt"].is_string()
                || package["devDependencies"]["nuxt"].is_string();
            project.kind = if vue { "Vue" } else { "Node.js" }.into();
            if let Some(name) = package["name"].as_str() {
                project.name = name.into();
            }
            let script = ["dev", "serve", "start"]
                .into_iter()
                .find(|s| package["scripts"][s].is_string());
            if let Some(script) = script {
                let manager = if path.join("pnpm-lock.yaml").exists() {
                    "pnpm"
                } else if path.join("yarn.lock").exists() {
                    "yarn"
                } else if path.join("bun.lock").exists() || path.join("bun.lockb").exists() {
                    "bun"
                } else {
                    "npm"
                };
                project.command = format!("{manager} run {script}");
            }
        }
    } else if path.join("build.gradle.kts").exists() || path.join("build.gradle").exists() {
        let kts = path.join("build.gradle.kts").exists();
        let text = fs::read_to_string(path.join(if kts {
            "build.gradle.kts"
        } else {
            "build.gradle"
        }))
        .unwrap_or_default();
        project.kind = if kts || text.contains("kotlin") {
            "Kotlin"
        } else {
            "Java"
        }
        .into();
        let gradle = if path.join("gradlew.bat").exists() {
            ".\\gradlew.bat"
        } else {
            "gradle"
        };
        let task = if text.contains("org.springframework.boot") {
            "bootRun"
        } else {
            "run"
        };
        project.command = format!("{gradle} {task} --no-daemon");
    } else if path.join("pom.xml").exists() {
        project.kind = "Java".into();
        let text = fs::read_to_string(path.join("pom.xml")).unwrap_or_default();
        let mvn = if path.join("mvnw.cmd").exists() {
            ".\\mvnw.cmd"
        } else {
            "mvn"
        };
        project.command = if text.contains("spring-boot") {
            format!("{mvn} spring-boot:run")
        } else {
            format!("{mvn} compile exec:java")
        };
    }
    project.maintenance_command = metadata::maintenance(path, &project.kind);
    project.test_command = metadata::test_command(path, &project.kind);
    project
}

fn validate(project: &Project) -> Result<(), String> {
    if !project.url_override.trim().is_empty()
        && crate::project_url::valid(project.url_override.trim()).is_none()
    {
        return Err("Informe uma URL HTTP ou HTTPS válida para o projeto, sem credenciais.".into());
    }
    validate_error_filter(&project.ignored_error_substring)?;
    if project.name.trim().is_empty() {
        return Err("Informe um nome para o projeto.".into());
    }
    if !Path::new(&project.path).is_dir() {
        return Err("A pasta do projeto não está disponível.".into());
    }
    if project.command.trim().is_empty() {
        return Err("Informe o comando para executar o projeto.".into());
    }
    if project.command.contains(['\n', '\r', '\0']) {
        return Err("Use um comando em uma única linha.".into());
    }
    if project.maintenance_command.contains(['\n', '\r', '\0'])
        || project.test_command.contains(['\n', '\r', '\0'])
    {
        return Err("O comando de manutenção deve ter uma única linha.".into());
    }
    if project.photo.len() > 220_000
        || (!project.photo.is_empty() && !project.photo.starts_with("data:image/png;base64,"))
    {
        return Err("Imagem inválida. Escolha uma foto pelo editor.".into());
    }
    if project.ready_marker.len() > 500 {
        return Err("O marcador deve ter até 500 caracteres.".into());
    }
    if !["", "auto", "off", "native", "compile", "restart"].contains(&project.reload_mode.as_str())
    {
        return Err("Modo de recarga inválido.".into());
    }
    if project.reload_command.contains(['\n', '\r', '\0']) {
        return Err("O comando de recarga deve ter uma única linha.".into());
    }
    Ok(())
}

impl Store {
    #[allow(dead_code)]
    pub fn git_service(&self) -> crate::git::Service {
        self.git.clone()
    }
    pub fn git_prepare(&self, ids: Vec<String>) -> Result<String, String> {
        if ids.is_empty() || ids.len() > 100 {
            return Err("Selecione de 1 a 100 projetos.".into());
        }
        let _registry = self.registry_guard()?;
        self.reload()?;
        let data = self.data.lock().map_err(|e| e.to_string())?;
        let mut targets = vec![];
        let mut seen = std::collections::HashSet::new();
        for id in ids {
            if !seen.insert(id.clone()) {
                continue;
            }
            let project = data
                .projects
                .iter()
                .find(|p| p.id == id)
                .ok_or("Projeto não encontrado.")?;
            targets.push(crate::git::Target {
                id,
                name: project.name.clone(),
                path: project.path.clone(),
            });
        }
        self.git.prepare(targets)
    }
    #[allow(dead_code)]
    pub fn notification_directory(&self) -> PathBuf {
        self.file
            .parent()
            .unwrap_or(Path::new("."))
            .join("notification-assets")
    }
    pub fn notification_events(&self) -> Vec<crate::notifications::Notice> {
        let _ = self.reload();
        let Ok(mut data) = self.data.lock() else {
            return vec![];
        };
        let snapshots: Vec<_> = data
            .projects
            .iter()
            .map(|project| {
                apply_error_filter(&data, project);
                (
                    notification_snapshot(&data, project),
                    project.ignored_error_substring.clone(),
                )
            })
            .collect();
        snapshots
            .into_iter()
            .flat_map(|(mut snapshot, filter)| {
                let changed = data
                    .notification_filters
                    .get(&snapshot.id)
                    .is_some_and(|old| old != &filter);
                data.notification_filters
                    .insert(snapshot.id.clone(), filter);
                if changed {
                    snapshot.error =
                        Some((notification_watermark(&data, &snapshot.id), String::new()));
                    data.notifications.prime(&snapshot);
                    vec![]
                } else {
                    data.notifications.poll(snapshot, process::now())
                }
            })
            .collect()
    }
    pub fn set_notifications(&self, id: String, enabled: bool) -> Result<(), String> {
        let _registry = self.registry_guard()?;
        self.reload()?;
        let mut data = self.data.lock().map_err(|e| e.to_string())?;
        let project = data
            .projects
            .iter()
            .find(|p| p.id == id)
            .ok_or("Projeto não encontrado.")?;
        let baseline = notification_baseline(&data, project);
        let mut projects = data.projects.clone();
        projects
            .iter_mut()
            .find(|p| p.id == id)
            .unwrap()
            .notifications_enabled = enabled;
        self.save(&projects, &data.groups)?;
        data.projects = projects;
        data.notifications.prime(&baseline);
        Ok(())
    }
    pub fn set_error_filter(&self, id: String, substring: String) -> Result<(), String> {
        validate_error_filter(&substring)?;
        let substring = substring.trim().to_string();
        let _registry = self.registry_guard()?;
        self.reload()?;
        let mut data = self.data.lock().map_err(|e| e.to_string())?;
        let mut projects = data.projects.clone();
        let project = projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or("Projeto não encontrado.")?;
        project.ignored_error_substring = substring.clone();
        self.save(&projects, &data.groups)?;
        data.projects = projects;
        let project = data.projects.iter().find(|p| p.id == id).unwrap();
        apply_error_filter(&data, project);
        let snapshot = notification_baseline(&data, project);
        data.notifications.prime(&snapshot);
        data.notification_filters.insert(id, substring);
        Ok(())
    }
    pub fn open(file: PathBuf) -> Result<Self, String> {
        if let Some(parent) = file.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let registry = if file.exists() {
            load_registry(&fs::read(&file).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?
        } else {
            Registry::default()
        };
        Ok(Self {
            git: crate::git::Service::default(),
            file,
            data: Mutex::new(Data {
                notifications: crate::notifications::Tracker::default(),
                notification_filters: HashMap::new(),
                projects: registry.projects,
                groups: registry.groups,
                runs: HashMap::new(),
                logs: HashMap::new(),
                test_runs: HashMap::new(),
                test_logs: HashMap::new(),
                maintenance_runs: HashMap::new(),
                maintenance_logs: HashMap::new(),
                reload_runs: HashMap::new(),
                reload_logs: HashMap::new(),
            }),
        })
    }
    fn registry_guard(&self) -> Result<fs::File, String> {
        let file = fs::OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(self.file.with_extension("lock"))
            .map_err(|e| e.to_string())?;
        fs2::FileExt::lock_exclusive(&file).map_err(|e| e.to_string())?;
        Ok(file)
    }
    fn reload(&self) -> Result<(), String> {
        if self.file.exists() {
            let registry = load_registry(&fs::read(&self.file).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
            let mut data = self.data.lock().map_err(|e| e.to_string())?;
            data.projects = registry.projects;
            data.groups = registry.groups;
        }
        Ok(())
    }
    pub fn stop_all(&self) {
        self.git.cancel_all();
        if let Ok(mut data) = self.data.lock() {
            let logs = data.logs.clone();
            for (id, run) in &mut data.runs {
                let _ = run.stop(&logs[id]);
            }
            let logs = data.maintenance_logs.clone();
            for (id, run) in &mut data.maintenance_runs {
                let _ = run.stop(&logs[id]);
            }
            let logs = data.test_logs.clone();
            for (id, run) in &mut data.test_runs {
                let _ = run.stop(&logs[id]);
            }
            let logs = data.reload_logs.clone();
            for (id, run) in &mut data.reload_runs {
                let _ = run.stop(&logs[id]);
            }
        }
    }
    #[allow(dead_code)] // Used by the desktop close confirmation; shared engine also builds as a helper.
    pub fn active_project_names(&self) -> Vec<String> {
        self.refresh_runs();
        let mut names: Vec<String> = self
            .data
            .lock()
            .map(|data| {
                data.projects
                    .iter()
                    .filter(|p| {
                        data.runs.get(&p.id).is_some_and(|r| r.running)
                            || data.maintenance_runs.get(&p.id).is_some_and(|r| r.running)
                            || data.test_runs.get(&p.id).is_some_and(|r| r.running)
                            || data.reload_runs.get(&p.id).is_some_and(|r| r.running)
                    })
                    .map(|p| p.name.clone())
                    .collect()
            })
            .unwrap_or_default();
        for name in self.git.active_names() {
            if !names.contains(&name) {
                names.push(name)
            }
        }
        names
    }
    #[allow(dead_code)]
    pub fn refresh_runs(&self) {
        if let Ok(mut data) = self.data.lock() {
            let logs = data.logs.clone();
            for (id, run) in &mut data.runs {
                let _ = run.refresh(&logs[id]);
            }
            let logs = data.maintenance_logs.clone();
            for (id, run) in &mut data.maintenance_runs {
                let _ = run.refresh(&logs[id]);
            }
            let logs = data.test_logs.clone();
            for (id, run) in &mut data.test_runs {
                let _ = run.refresh(&logs[id]);
            }
            let logs = data.reload_logs.clone();
            for (id, run) in &mut data.reload_runs {
                let _ = run.refresh(&logs[id]);
            }
        }
    }
    #[allow(dead_code)] // Used by the stdio host; Tauri calls the typed functions.
    pub fn dispatch(
        &self,
        command: &str,
        args: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        use serde_json::{from_value, json, to_value};
        let id = || {
            args["id"]
                .as_str()
                .map(str::to_string)
                .ok_or_else(|| "Identificador ausente.".to_string())
        };
        let optional = |key: &str| args[key].as_str().map(str::to_string);
        let result = match command {
            "git_prepare" => {
                return to_value(
                    self.git_prepare(from_value(args["ids"].clone()).map_err(|e| e.to_string())?)?,
                )
                .map_err(|e| e.to_string())
            }
            "git_status" => return to_value(self.git.status(&id()?)?).map_err(|e| e.to_string()),
            "git_active" => return Ok(json!(self.git.active_names())),
            "git_execute" => self.git.execute(
                &id()?,
                args["action"].as_str().ok_or("Ação ausente.")?,
                args["message"].as_str().unwrap_or("").into(),
                args["push"].as_bool().unwrap_or(false),
                from_value(args["requests"].clone()).map_err(|e| e.to_string())?,
            ),
            "git_diff" => {
                return Ok(json!(self.git.diff(
                    &id()?,
                    args["repoId"].as_str().ok_or("Repositório ausente.")?,
                    args["fileId"].as_str().ok_or("Arquivo ausente.")?
                )?))
            }
            "git_cancel" => self.git.cancel(&id()?),
            "git_forget" => self.git.forget(&id()?),
            "set_error_filter" => self.set_error_filter(
                id()?,
                args["substring"]
                    .as_str()
                    .ok_or("Informe uma substring de texto.")?
                    .into(),
            ),
            "set_notifications" => self.set_notifications(
                id()?,
                args["enabled"]
                    .as_bool()
                    .ok_or("Informe enabled como booleano.")?,
            ),
            "list_projects" => return to_value(list_projects(self)?).map_err(|e| e.to_string()),
            "list_groups" => return to_value(list_groups(self)?).map_err(|e| e.to_string()),
            "detect_project" => {
                let path = args["path"].as_str().ok_or("Pasta ausente.")?;
                if !Path::new(path).is_dir() {
                    return Err("Pasta não encontrada.".into());
                }
                return to_value(detect(Path::new(path))).map_err(|e| e.to_string());
            }
            "read_logs" => {
                return to_value(read_logs(
                    self,
                    id()?,
                    args["after"].as_u64().unwrap_or(0),
                    optional("channel"),
                )?)
                .map_err(|e| e.to_string())
            }
            "save_project" => save_project(
                self,
                from_value(args["project"].clone()).map_err(|e| e.to_string())?,
            ),
            "remove_project" => remove_project(self, id()?),
            "start_project" => start_project(self, id()?),
            "restart_project" => restart_project(self, id()?),
            "stop_all" => {
                self.stop_all();
                Ok(())
            }
            "reload_project" => reload_project(self, id()?),
            "stop_reload" => stop_reload(self, id()?),
            "stop_project" => stop_project(self, id()?),
            "start_tests" => start_tests(self, id()?),
            "stop_tests" => stop_tests(self, id()?),
            "start_maintenance" => start_maintenance(self, id()?),
            "stop_maintenance" => stop_maintenance(self, id()?),
            "move_projects" => move_projects(
                self,
                from_value(args["ids"].clone()).map_err(|e| e.to_string())?,
                optional("group").unwrap_or_default(),
            ),
            "change_group" => change_group(self, optional("oldName"), optional("name")),
            "import_registry" => return self.import_registry(args["registry"].clone()),
            "shutdown" => {
                self.stop_all();
                Ok(())
            }
            _ => Err("Comando desconhecido.".into()),
        };
        result?;
        Ok(json!(null))
    }
    #[allow(dead_code)]
    fn import_registry(&self, value: serde_json::Value) -> Result<serde_json::Value, String> {
        let imported = load_registry(&serde_json::to_vec(&value).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        let _registry = self.registry_guard()?;
        self.reload()?;
        let mut data = self.data.lock().map_err(|e| e.to_string())?;
        let mut projects = data.projects.clone();
        let mut groups = data.groups.clone();
        let mut added = 0;
        for mut p in imported.projects {
            let key = fs::canonicalize(&p.path)
                .unwrap_or_else(|_| PathBuf::from(&p.path))
                .to_string_lossy()
                .to_lowercase();
            if projects.iter().any(|e| {
                fs::canonicalize(&e.path)
                    .unwrap_or_else(|_| PathBuf::from(&e.path))
                    .to_string_lossy()
                    .to_lowercase()
                    == key
            }) {
                continue;
            }
            if p.name.trim().is_empty()
                || p.command.contains(['\n', '\r', '\0'])
                || p.maintenance_command.contains(['\n', '\r', '\0'])
                || p.test_command.contains(['\n', '\r', '\0'])
                || validate_error_filter(&p.ignored_error_substring).is_err()
                || p.reload_command.contains(['\n', '\r', '\0'])
                || !["", "auto", "off", "native", "compile", "restart"]
                    .contains(&p.reload_mode.as_str())
                || p.photo.len() > 220_000
                || (!p.photo.is_empty() && !p.photo.starts_with("data:image/png;base64,"))
            {
                return Err("Cadastro importado inválido.".into());
            }
            p.id = format!("import-{:x}-{added}", process::now());
            if !p.group.is_empty() && !groups.contains(&p.group) {
                groups.push(p.group.clone());
            }
            projects.push(p);
            added += 1;
        }
        for group in imported.groups {
            if !group.is_empty() && !groups.contains(&group) {
                groups.push(group);
            }
        }
        self.save(&projects, &groups)?;
        data.projects = projects;
        data.groups = groups;
        Ok(serde_json::json!({"added": added}))
    }
    fn save(&self, projects: &[Project], groups: &[String]) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(&Registry {
            projects: projects.to_vec(),
            groups: groups.to_vec(),
        })
        .map_err(|e| e.to_string())?;
        let temp = self.file.with_extension("tmp");
        fs::write(&temp, bytes).map_err(|e| e.to_string())?;
        // Preserve the last complete registry before replacing it.
        if self.file.exists() {
            fs::copy(&self.file, self.file.with_extension("backup.json"))
                .map_err(|e| e.to_string())?;
        }
        fs::rename(&temp, &self.file).map_err(|e| e.to_string())
    }
}

pub fn list_projects(store: &Store) -> Result<Vec<ProjectView>, String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let logs = data.logs.clone();
    for (id, run) in &mut data.runs {
        run.refresh(&logs[id])?;
    }
    let task_logs = data.maintenance_logs.clone();
    for (id, run) in &mut data.maintenance_runs {
        run.refresh(&task_logs[id])?;
    }
    let task_logs = data.test_logs.clone();
    for (id, run) in &mut data.test_runs {
        run.refresh(&task_logs[id])?;
    }
    let task_logs = data.reload_logs.clone();
    for (id, run) in &mut data.reload_runs {
        run.refresh(&task_logs[id])?;
    }
    Ok(data
        .projects
        .iter()
        .map(|p| {
            apply_error_filter(&data, p);
            let run = data.runs.get(&p.id);
            let ready_at = data
                .logs
                .get(&p.id)
                .and_then(|l| l.lock().ok().and_then(|l| l.readiness.ready_at));
            let status = if run.is_some_and(|r| r.running) {
                if ready_at.is_some() {
                    "ready"
                } else {
                    "starting"
                }
            } else if process::project_busy(&p.path, "app") {
                "external"
            } else if run.and_then(|r| r.exit_code).is_some_and(|c| c != 0) {
                "error"
            } else {
                "stopped"
            };
            let maintenance = data.maintenance_runs.get(&p.id);
            let maintenance_status = if maintenance.is_some_and(|r| r.running) {
                "running"
            } else if process::project_busy(&p.path, "maintenance") {
                "external"
            } else {
                match maintenance.and_then(|r| r.exit_code) {
                    Some(0) => "success",
                    Some(_) => "error",
                    None if maintenance.is_some() => "cancelled",
                    None => "idle",
                }
            };
            let mut console_activity = process::ConsoleActivity::default();
            let mut log_revisions = HashMap::new();
            for (channel, logs) in [
                ("app", &data.logs),
                ("tests", &data.test_logs),
                ("maintenance", &data.maintenance_logs),
                ("reload", &data.reload_logs),
            ] {
                if let Some(logs) = logs.get(&p.id) {
                    let logs = logs.lock().unwrap();
                    log_revisions.insert(channel.into(), logs.classification_revision());
                    let activity = logs.activity(channel);
                    if channel == "app" {
                        console_activity.generation = activity.generation;
                    }
                    console_activity.total_lines += activity.total_lines;
                    console_activity.error_count += activity.error_count;
                    console_activity.ignored_error_count += activity.ignored_error_count;
                    console_activity.points.extend(activity.points);
                }
            }
            console_activity.points.sort_unstable_by_key(|p| p.order);
            let excess = console_activity.points.len().saturating_sub(48);
            console_activity.points.drain(..excess);
            let test = data.test_runs.get(&p.id);
            let test_status = if test.is_some_and(|r| r.running) {
                "running"
            } else if process::project_busy(&p.path, "tests") {
                "external"
            } else {
                match test.and_then(|r| r.exit_code) {
                    Some(0) => "success",
                    Some(_) => "error",
                    None if test.is_some() => "cancelled",
                    None => "idle",
                }
            };
            ProjectView {
                log_revisions,
                test_status: test_status.into(),
                test_exit_code: test.and_then(|r| r.exit_code),
                maintenance_tools: metadata::maintenance_tools(
                    Path::new(&p.path),
                    &p.kind,
                    &p.maintenance_command,
                ),
                console_activity,
                project: {
                    let mut project = p.clone();
                    if project.test_command.trim().is_empty() {
                        project.test_command = metadata::test_command(Path::new(&p.path), &p.kind);
                    }
                    if project.maintenance_command.trim().is_empty() {
                        project.maintenance_command =
                            metadata::maintenance(Path::new(&p.path), &p.kind);
                    }
                    project
                },
                running: run.is_some_and(|r| r.running),
                pid: run.filter(|r| r.running).map(|r| r.pid()),
                started_at: run.map(|r| r.started_at),
                exit_code: run.and_then(|r| r.exit_code),
                status: status.into(),
                ready_at,
                url: if run.is_some_and(|r| r.running) {
                    crate::project_url::valid(p.url_override.trim()).or_else(|| {
                        data.logs.get(&p.id).and_then(|logs| {
                            logs.lock()
                                .ok()
                                .and_then(|logs| logs.readiness.endpoint.url.clone())
                        })
                    })
                } else {
                    None
                },
                branch: metadata::branch(Path::new(&p.path)),
                maintenance_status: maintenance_status.into(),
                maintenance_exit_code: maintenance.and_then(|r| r.exit_code),
                reload_support: crate::reload::support(
                    Path::new(&p.path),
                    &p.kind,
                    &p.command,
                    &p.reload_mode,
                    &p.reload_command,
                ),
                reload_status: match data.reload_runs.get(&p.id) {
                    Some(r) if r.running => "running",
                    Some(r) if r.exit_code == Some(0) => "success",
                    Some(r) if r.exit_code.is_some() => "error",
                    _ => "idle",
                }
                .into(),
                reload_exit_code: data.reload_runs.get(&p.id).and_then(|r| r.exit_code),
            }
        })
        .collect())
}
pub fn save_project(store: &Store, mut project: Project) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    project.name = project.name.trim().into();
    project.command = project.command.trim().into();
    validate(&project)?;
    let canonical = fs::canonicalize(&project.path).map_err(|e| e.to_string())?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let existing_path = data
        .projects
        .iter()
        .find(|p| p.id == project.id)
        .map(|p| p.path.as_str())
        .unwrap_or(&project.path);
    if process::project_busy(existing_path, "app")
        || process::project_busy(existing_path, "maintenance")
        || process::project_busy(existing_path, "tests")
        || process::project_busy(existing_path, "reload")
    {
        return Err("Encerre as execuções deste projeto antes de editar.".into());
    }
    if data.test_runs.get(&project.id).is_some_and(|r| r.running)
        || data.runs.get(&project.id).is_some_and(|r| r.running)
        || data
            .maintenance_runs
            .get(&project.id)
            .is_some_and(|r| r.running)
    {
        return Err("Encerre o projeto antes de editar.".into());
    }
    if data
        .projects
        .iter()
        .any(|p| p.id != project.id && fs::canonicalize(&p.path).ok().as_ref() == Some(&canonical))
    {
        return Err("Esta pasta já está cadastrada.".into());
    }
    let mut projects = data.projects.clone();
    if let Some(existing) = projects.iter_mut().find(|p| p.id == project.id) {
        *existing = project;
    } else {
        projects.push(project);
    }
    if projects
        .iter()
        .any(|p| !p.group.is_empty() && !data.groups.contains(&p.group))
    {
        return Err("Escolha uma aba existente.".into());
    }
    store.save(&projects, &data.groups)?;
    data.projects = projects;
    Ok(())
}
pub fn remove_project(store: &Store, id: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if let Some(p) = data.projects.iter().find(|p| p.id == id) {
        if process::project_busy(&p.path, "app")
            || process::project_busy(&p.path, "maintenance")
            || process::project_busy(&p.path, "tests")
            || process::project_busy(&p.path, "reload")
        {
            return Err("Encerre as execuções deste projeto antes de removê-lo.".into());
        }
    }
    if data.runs.get(&id).is_some_and(|r| r.running)
        || data.maintenance_runs.get(&id).is_some_and(|r| r.running)
        || data.test_runs.get(&id).is_some_and(|r| r.running)
    {
        return Err("Encerre o projeto antes de removê-lo.".into());
    }
    let projects: Vec<_> = data
        .projects
        .iter()
        .filter(|p| p.id != id)
        .cloned()
        .collect();
    store.save(&projects, &data.groups)?;
    data.projects = projects;
    data.runs.remove(&id);
    data.logs.remove(&id);
    data.test_runs.remove(&id);
    data.test_logs.remove(&id);
    data.maintenance_runs.remove(&id);
    data.maintenance_logs.remove(&id);
    data.reload_runs.remove(&id);
    data.reload_logs.remove(&id);
    Ok(())
}
fn reset_project_activity(data: &mut Data, id: &str) {
    for logs in [
        &mut data.logs,
        &mut data.test_logs,
        &mut data.maintenance_logs,
        &mut data.reload_logs,
    ] {
        logs.entry(id.into())
            .or_default()
            .lock()
            .unwrap()
            .reset_activity();
    }
}
pub fn start_project(store: &Store, id: String) -> Result<(), String> {
    stop_reload(store, id.clone())?;
    let _registry = store.registry_guard()?;
    store.reload()?;

    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if data.runs.get(&id).is_some_and(|r| r.running) {
        return Err("O projeto já está em execução.".into());
    }
    let project = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or("Projeto não encontrado.")?;
    validate(&project)?;
    reset_project_activity(&mut data, &id);
    let logs = data.logs.entry(id.clone()).or_default().clone();
    logs.lock()
        .unwrap()
        .set_error_filter(&project.ignored_error_substring);
    logs.lock()
        .unwrap()
        .readiness
        .configure(&project.kind, &project.ready_marker);
    let run = Run::start_scoped(&project.path, &project.command, logs.clone(), "app").inspect_err(
        |e| {
            logs.lock().unwrap().push("stderr", e.clone());
        },
    )?;
    data.runs.insert(id, run);
    Ok(())
}
pub fn stop_project(store: &Store, id: String) -> Result<(), String> {
    stop_reload(store, id.clone())?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let logs = data.logs.get(&id).cloned();
    if let (Some(run), Some(logs)) = (data.runs.get_mut(&id), logs) {
        run.stop(&logs)?;
    }
    Ok(())
}
pub fn restart_project(store: &Store, id: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let project = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or("Projeto não encontrado.")?;
    validate(&project)?;
    if !data.runs.get(&id).is_some_and(|r| r.running) {
        return Err("Inicie o projeto antes de reiniciar. Execuções de outras janelas não podem ser reiniciadas aqui.".into());
    }
    let reload_logs = data.reload_logs.get(&id).cloned();
    if let (Some(run), Some(logs)) = (data.reload_runs.get_mut(&id), reload_logs) {
        run.stop(&logs)?;
    }
    let logs = data
        .logs
        .get(&id)
        .cloned()
        .ok_or("Console não encontrado.")?;
    logs.lock()
        .unwrap()
        .push("system", "Reinício solicitado.".into());
    data.runs.get_mut(&id).unwrap().stop(&logs)?;
    reset_project_activity(&mut data, &id);
    logs.lock()
        .unwrap()
        .set_error_filter(&project.ignored_error_substring);
    logs.lock()
        .unwrap()
        .readiness
        .configure(&project.kind, &project.ready_marker);
    let run = Run::start_scoped(&project.path, &project.command, logs.clone(), "app").inspect_err(
        |e| {
            logs.lock().unwrap().push("stderr", e.clone());
        },
    )?;
    data.runs.insert(id, run);
    Ok(())
}
#[allow(dead_code)]
pub fn reload_project(store: &Store, id: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if !data.runs.get(&id).is_some_and(|r| r.running) {
        return Err("A recarga só pode atuar em um projeto iniciado nesta janela.".into());
    }
    if data.reload_runs.get(&id).is_some_and(|r| r.running)
        || data.maintenance_runs.get(&id).is_some_and(|r| r.running)
        || data.test_runs.get(&id).is_some_and(|r| r.running)
    {
        return Err("Aguarde a tarefa em execução.".into());
    }
    let p = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Projeto não encontrado.")?;
    let support = crate::reload::support(
        Path::new(&p.path),
        &p.kind,
        &p.command,
        &p.reload_mode,
        &p.reload_command,
    );
    if support.mode != "compile" || support.command.trim().is_empty() {
        return Err("Configure um comando de compilação no editor do projeto.".into());
    }
    let path = p.path.clone();
    let filter = p.ignored_error_substring.clone();
    let logs = data.reload_logs.entry(id.clone()).or_default().clone();
    logs.lock().unwrap().set_error_filter(&filter);
    let run =
        Run::start_scoped(&path, &support.command, logs.clone(), "reload").inspect_err(|e| {
            logs.lock().unwrap().push("stderr", e.clone());
        })?;
    data.reload_runs.insert(id, run);
    Ok(())
}
#[allow(dead_code)]
pub fn stop_reload(store: &Store, id: String) -> Result<(), String> {
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let logs = data.reload_logs.get(&id).cloned();
    if let (Some(run), Some(logs)) = (data.reload_runs.get_mut(&id), logs) {
        run.stop(&logs)?;
    }
    Ok(())
}
pub fn read_logs(
    store: &Store,
    id: String,
    after: u64,
    channel: Option<String>,
) -> Result<Vec<LogLine>, String> {
    let data = store.data.lock().map_err(|e| e.to_string())?;
    if let Some(project) = data.projects.iter().find(|p| p.id == id) {
        apply_error_filter(&data, project);
    }
    let logs = if channel.as_deref() == Some("tests") {
        &data.test_logs
    } else if channel.as_deref() == Some("reload") {
        &data.reload_logs
    } else if channel.as_deref() == Some("maintenance") {
        &data.maintenance_logs
    } else {
        &data.logs
    };
    Ok(logs
        .get(&id)
        .map(|l| l.lock().unwrap().after(after))
        .unwrap_or_default())
}
pub fn move_projects(store: &Store, ids: Vec<String>, group: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if !group.is_empty() && !data.groups.contains(&group) {
        return Err("Grupo não encontrado.".into());
    }
    if ids
        .iter()
        .any(|id| !data.projects.iter().any(|p| &p.id == id))
    {
        return Err("Projeto não encontrado.".into());
    }
    for project in &mut data.projects {
        if ids.contains(&project.id) {
            project.group = group.clone();
        }
    }
    store.save(&data.projects, &data.groups)
}
pub fn list_groups(store: &Store) -> Result<Vec<String>, String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    Ok(store.data.lock().map_err(|e| e.to_string())?.groups.clone())
}
pub fn change_group(
    store: &Store,
    old_name: Option<String>,
    name: Option<String>,
) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let name = name.map(|s| s.trim().to_string());
    if let Some(name) = &name {
        if name.is_empty() || name.len() > 80 {
            return Err("Informe um nome de aba com até 80 caracteres.".into());
        }
        if data
            .groups
            .iter()
            .any(|g| g.to_lowercase() == name.to_lowercase() && Some(g) != old_name.as_ref())
        {
            return Err("Já existe uma aba com esse nome.".into());
        }
    }
    let mut groups = data.groups.clone();
    let mut projects = data.projects.clone();
    if let Some(old) = old_name {
        let index = groups
            .iter()
            .position(|g| g == &old)
            .ok_or("Aba não encontrada.")?;
        if let Some(name) = &name {
            groups[index] = name.clone();
        } else {
            groups.remove(index);
        }
        for p in &mut projects {
            if p.group == old {
                p.group = name.clone().unwrap_or_default();
            }
        }
    } else if let Some(name) = name {
        groups.push(name);
    }
    store.save(&projects, &groups)?;
    data.projects = projects;
    data.groups = groups;
    Ok(())
}
pub fn start_maintenance(store: &Store, id: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;

    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if data.test_runs.get(&id).is_some_and(|r| r.running) {
        return Err("Aguarde os testes antes de iniciar outra tarefa de build.".into());
    }
    if data.reload_runs.get(&id).is_some_and(|r| r.running) {
        return Err("Aguarde a recompilação antes de iniciar a manutenção.".into());
    }
    if data.maintenance_runs.get(&id).is_some_and(|r| r.running) {
        return Err("A manutenção já está em execução.".into());
    }
    let p = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Projeto não encontrado.")?;
    let command = if p.maintenance_command.trim().is_empty() {
        metadata::maintenance(Path::new(&p.path), &p.kind)
    } else {
        p.maintenance_command.clone()
    };
    if command.trim().is_empty() {
        return Err("Configure o comando de manutenção no editor do projeto.".into());
    }
    let path = p.path.clone();
    let filter = p.ignored_error_substring.clone();
    let logs = data.maintenance_logs.entry(id.clone()).or_default().clone();
    logs.lock().unwrap().set_error_filter(&filter);
    let run = Run::start_scoped(&path, &command, logs.clone(), "maintenance").inspect_err(|e| {
        logs.lock().unwrap().push("stderr", e.clone());
    })?;
    data.maintenance_runs.insert(id, run);
    Ok(())
}
pub fn start_tests(store: &Store, id: String) -> Result<(), String> {
    let _registry = store.registry_guard()?;
    store.reload()?;
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    if data.test_runs.get(&id).is_some_and(|r| r.running) {
        return Err("Os testes já estão em execução.".into());
    }
    if data.maintenance_runs.get(&id).is_some_and(|r| r.running)
        || data.reload_runs.get(&id).is_some_and(|r| r.running)
    {
        return Err("Aguarde a formatação ou recompilação antes de testar.".into());
    }
    let project = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Projeto não encontrado.")?;
    validate(project)?;
    let command = if project.test_command.trim().is_empty() {
        metadata::test_command(Path::new(&project.path), &project.kind)
    } else {
        project.test_command.clone()
    };
    if command.trim().is_empty() {
        return Err("Nenhum comando de testes detectado. Configure-o em Editar projeto.".into());
    }
    let path = project.path.clone();
    let filter = project.ignored_error_substring.clone();
    let logs = Arc::new(Mutex::new(LogBuffer::default()));
    logs.lock().unwrap().set_error_filter(&filter);
    data.test_logs.insert(id.clone(), logs.clone());
    let run = Run::start_scoped(&path, &command, logs.clone(), "tests").inspect_err(|e| {
        logs.lock().unwrap().push("stderr", e.clone());
    })?;
    data.test_runs.insert(id, run);
    Ok(())
}
pub fn stop_tests(store: &Store, id: String) -> Result<(), String> {
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let logs = data.test_logs.get(&id).cloned();
    if let (Some(run), Some(logs)) = (data.test_runs.get_mut(&id), logs) {
        run.stop(&logs)?;
    }
    Ok(())
}
pub fn stop_maintenance(store: &Store, id: String) -> Result<(), String> {
    let mut data = store.data.lock().map_err(|e| e.to_string())?;
    let logs = data.maintenance_logs.get(&id).cloned();
    if let (Some(run), Some(logs)) = (data.maintenance_runs.get_mut(&id), logs) {
        run.stop(&logs)?;
    }
    Ok(())
}
#[allow(dead_code)] // The VS Code host uses revealFileInOS instead.
pub fn open_folder(store: &Store, id: String) -> Result<(), String> {
    let data = store.data.lock().map_err(|e| e.to_string())?;
    let project = data
        .projects
        .iter()
        .find(|p| p.id == id)
        .ok_or("Projeto não encontrado.")?;
    if !Path::new(&project.path).is_dir() {
        return Err("Pasta não encontrada.".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(&project.path)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[allow(dead_code)] // VS Code opens links through vscode.env.openExternal.
pub fn open_project_url(store: &Store, id: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let project = list_projects(store)?
        .into_iter()
        .find(|p| p.project.id == id)
        .ok_or("Projeto não encontrado.")?;
    let url = project
        .url
        .filter(|_| project.running)
        .and_then(|value| crate::project_url::valid(&value))
        .ok_or("Nenhuma URL detectada na execução atual.")?;
    std::process::Command::new("explorer.exe")
        .arg(url)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn error_filter_is_live_persistent_and_suppresses_only_matching_notifications() {
        let dir = std::env::temp_dir().join(format!(
            "runquor-filter-{}-{}",
            std::process::id(),
            process::now()
        ));
        fs::create_dir_all(&dir).unwrap();
        let store = Store::open(dir.join("projects.json")).unwrap();
        let mut project = detect(&dir);
        project.command = "ping -n 60 127.0.0.1 >nul".into();
        project.ready_marker = "FIXTURE_READY".into();
        let id = project.id.clone();
        save_project(&store, project).unwrap();
        store.set_notifications(id.clone(), true).unwrap();
        store
            .set_error_filter(id.clone(), "Expected timeout".into())
            .unwrap();
        start_project(&store, id.clone()).unwrap();
        let pid = list_projects(&store).unwrap()[0].pid;
        let logs = store.data.lock().unwrap().logs[&id].clone();
        logs.lock().unwrap().push(
            "stderr",
            "2026-12-29T12:00:00 ERROR EXPECTED TIMEOUT".into(),
        );
        logs.lock()
            .unwrap()
            .push("stderr", "    at example.Api.run(Api.kt:1)".into());
        assert!(store.notification_events().is_empty());
        assert!(read_logs(&store, id.clone(), 0, None)
            .unwrap()
            .iter()
            .filter(|line| line.stream != "system")
            .all(|line| line.is_ignored_error && !line.is_error));
        logs.lock().unwrap().push("stdout", "FIXTURE_READY".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Ready
        );
        logs.lock()
            .unwrap()
            .push("stderr", "2026-12-29T12:00:01 ERROR Genuine".into());
        logs.lock()
            .unwrap()
            .push("stdout", "2026-12-29T12:00:02 INFO Healthy".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Error
        );
        let revision = list_projects(&store).unwrap()[0].log_revisions["app"];
        store
            .set_error_filter(id.clone(), "genuine".into())
            .unwrap();
        assert!(
            store.notification_events().is_empty(),
            "Changing the filter replayed an old error"
        );
        let current = list_projects(&store).unwrap().remove(0);
        assert_eq!(current.pid, pid);
        assert!(current.log_revisions["app"] > revision);
        assert_eq!(current.project.ignored_error_substring, "genuine");
        assert_eq!(
            Store::open(dir.join("projects.json"))
                .unwrap()
                .data
                .lock()
                .unwrap()
                .projects[0]
                .ignored_error_substring,
            "genuine"
        );
        store.set_error_filter(id.clone(), "".into()).unwrap();
        assert!(
            store.notification_events().is_empty(),
            "Removing the filter must not notify historical errors"
        );
        logs.lock()
            .unwrap()
            .push("stderr", "2026-12-29T12:00:03 ERROR New failure".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Error
        );
        assert!(store
            .set_error_filter(id.clone(), "bad\nfilter".into())
            .is_err());
        stop_project(&store, id).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn bell_observes_owned_runs_and_new_events_without_a_view() {
        let dir = std::env::temp_dir().join(format!(
            "runquor-notifications-{}-{}",
            std::process::id(),
            process::now()
        ));
        fs::create_dir_all(&dir).unwrap();
        let store = Store::open(dir.join("projects.json")).unwrap();
        let mut project = detect(&dir);
        project.command = "ping -n 60 127.0.0.1 >nul".into();
        project.ready_marker = "FIXTURE_READY".into();
        let id = project.id.clone();
        save_project(&store, project).unwrap();
        store.set_notifications(id.clone(), true).unwrap();
        start_project(&store, id.clone()).unwrap();
        assert!(store.notification_events().is_empty());
        let logs = store.data.lock().unwrap().logs[&id].clone();
        logs.lock().unwrap().push("stdout", "FIXTURE_READY".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Ready
        );
        assert!(store.notification_events().is_empty());
        logs.lock()
            .unwrap()
            .push("stdout", "WARN not an error".into());
        assert!(store.notification_events().is_empty());
        logs.lock()
            .unwrap()
            .push("stdout", "ERROR fixture failure".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Error
        );
        logs.lock()
            .unwrap()
            .push("stdout", "ERROR same burst".into());
        assert!(store.notification_events().is_empty());
        store.set_notifications(id.clone(), false).unwrap();
        logs.lock()
            .unwrap()
            .push("stderr", "ERROR while muted".into());
        assert!(store.notification_events().is_empty());
        store.set_notifications(id.clone(), true).unwrap();
        assert!(store.notification_events().is_empty());
        let run_pid = list_projects(&store).unwrap()[0].pid;
        assert!(run_pid.is_some());
        let other = Store::open(dir.join("projects.json")).unwrap();
        assert!(
            list_projects(&other).unwrap()[0]
                .project
                .notifications_enabled
        );
        assert!(
            other.notification_events().is_empty(),
            "Observer sent notification for an external run"
        );
        stop_project(&store, id.clone()).unwrap();
        assert!(store.notification_events().is_empty());
        start_project(&store, id.clone()).unwrap();
        assert!(
            store.notification_events().is_empty(),
            "Old errors leaked into a new run"
        );
        store.data.lock().unwrap().logs[&id]
            .lock()
            .unwrap()
            .push("stdout", "FIXTURE_READY".into());
        assert_eq!(
            store.notification_events()[0].kind,
            crate::notifications::Kind::Ready
        );
        stop_project(&store, id).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn migrates_legacy_registry_without_losing_projects() {
        let registry = load_registry(br#"[{"id":"old","name":"Legacy","path":"C:/missing","command":"npm run dev","kind":"Vue"}]"#).unwrap();
        assert_eq!(registry.projects[0].id, "old");
        assert_eq!(registry.projects[0].photo, "");
        assert!(!registry.projects[0].notifications_enabled);
        assert!(registry.groups.is_empty());
        let mut p = registry.projects[0].clone();
        p.group = "Produto".into();
        p.ready_marker = "READY_CUSTOM".into();
        p.notifications_enabled = true;
        let bytes = serde_json::to_vec(&Registry {
            projects: vec![p],
            groups: vec!["Produto".into()],
        })
        .unwrap();
        let restored = load_registry(&bytes).unwrap();
        assert_eq!(restored.groups, vec!["Produto"]);
        assert_eq!(restored.projects[0].ready_marker, "READY_CUSTOM");
        assert!(restored.projects[0].notifications_enabled);
    }
    #[test]
    fn detects_vue_and_prefers_lockfile_manager() {
        let dir = std::env::temp_dir().join(format!("runquor-detect-{}", process::now()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("package.json"),
            r#"{"name":"my-app","dependencies":{"vue":"3"},"scripts":{"dev":"vite"}}"#,
        )
        .unwrap();
        fs::write(dir.join("pnpm-lock.yaml"), "").unwrap();
        let p = detect(&dir);
        assert_eq!(p.kind, "Vue");
        assert_eq!(p.command, "pnpm run dev");
        assert_eq!(p.name, "my-app");
        fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn detects_kotlin_spring_wrapper() {
        let dir = std::env::temp_dir().join(format!("runquor-kotlin-{}", process::now()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(
            dir.join("build.gradle.kts"),
            "plugins { id(\"org.springframework.boot\") }",
        )
        .unwrap();
        fs::write(dir.join("gradlew.bat"), "").unwrap();
        let p = detect(&dir);
        assert_eq!(p.kind, "Kotlin");
        assert_eq!(p.command, ".\\gradlew.bat bootRun --no-daemon");
        fs::remove_dir_all(&dir).unwrap();
    }
    #[test]
    fn registry_replaces_existing_file_and_keeps_backup() {
        let dir = std::env::temp_dir().join(format!("runquor-store-{}", process::now()));
        fs::create_dir_all(&dir).unwrap();
        let store = Store {
            git: crate::git::Service::default(),
            file: dir.join("projects.json"),
            data: Mutex::new(Data {
                notifications: crate::notifications::Tracker::default(),
                notification_filters: HashMap::new(),
                projects: vec![],
                groups: vec![],
                test_runs: HashMap::new(),
                test_logs: HashMap::new(),
                maintenance_runs: HashMap::new(),
                maintenance_logs: HashMap::new(),
                reload_runs: HashMap::new(),
                reload_logs: HashMap::new(),
                runs: HashMap::new(),
                logs: HashMap::new(),
            }),
        };
        store.save(&[], &[]).unwrap();
        store.save(&[detect(&dir)], &["Backend".into()]).unwrap();
        assert_eq!(
            load_registry(&fs::read(&store.file).unwrap())
                .unwrap()
                .projects
                .len(),
            1
        );
        assert!(dir.join("projects.backup.json").exists());
        fs::remove_dir_all(dir).unwrap();
    }
}
