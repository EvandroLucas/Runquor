use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};

static NEXT: AtomicU64 = AtomicU64::new(0);
#[derive(Clone)]
pub struct Target {
    pub id: String,
    pub name: String,
    pub path: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct File {
    pub id: String,
    pub path: String,
    pub old_path: Option<String>,
    pub status: String,
    pub untracked: bool,
    pub blocked: bool,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Review {
    pub id: String,
    pub projects: Vec<String>,
    pub root: String,
    pub branch: String,
    pub head: String,
    pub remotes: Vec<String>,
    pub remote: String,
    pub target_branch: String,
    pub upstream: bool,
    pub ahead: Option<u64>,
    pub behind: Option<u64>,
    pub files: Vec<File>,
    pub error: Option<String>,
    pub destinations: HashMap<String, String>,
    #[serde(skip)]
    scopes: Vec<String>,
    #[serde(skip)]
    fingerprints: HashMap<String, String>,
    #[serde(skip)]
    remote_urls: HashMap<String, String>,
}
#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Outcome {
    pub repo_id: String,
    pub commit: Option<String>,
    pub pushed: bool,
    pub skipped: bool,
    pub error: Option<String>,
    pub output: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub id: String,
    pub phase: String,
    pub reviews: Vec<Review>,
    pub results: Vec<Outcome>,
    pub current: Option<String>,
}
struct Job {
    view: Mutex<View>,
    cancel: AtomicBool,
    names: Vec<String>,
}
#[derive(Clone, Default)]
pub struct Service {
    jobs: Arc<Mutex<HashMap<String, Arc<Job>>>>,
}
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Request {
    pub repo_id: String,
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub remote: String,
}

struct Output {
    code: i32,
    out: Vec<u8>,
    err: Vec<u8>,
    truncated: bool,
}
fn capture(mut reader: impl Read) -> (Vec<u8>, bool) {
    let mut stored = Vec::new();
    let mut chunk = [0u8; 8192];
    let mut truncated = false;
    while let Ok(n) = reader.read(&mut chunk) {
        if n == 0 {
            break;
        }
        let take = n.min((2 * 1024 * 1024usize).saturating_sub(stored.len()));
        stored.extend_from_slice(&chunk[..take]);
        truncated |= take < n;
    }
    (stored, truncated)
}
fn redact(mut value: String) -> String {
    for scheme in ["https://", "http://", "ssh://"] {
        let mut offset = 0;
        while let Some(found) = value[offset..].find(scheme) {
            let start = offset + found + scheme.len();
            let end = value[start..]
                .find(|c: char| c == '/' || c.is_whitespace() || c == '\'' || c == '"')
                .map_or(value.len(), |n| start + n);
            if let Some(at) = value[start..end].rfind('@') {
                value.replace_range(start..start + at, "***");
                offset = start + 4;
            } else {
                offset = end;
            }
            if offset >= value.len() {
                break;
            }
        }
    }
    value
}
fn run(
    root: &Path,
    args: &[String],
    input: Option<Vec<u8>>,
    cancel: &AtomicBool,
    seconds: u64,
) -> Result<Output, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("Operação cancelada.".into());
    }
    let job = crate::process::Job::new()?;
    let mut child = Command::new("git")
        .args(["--no-pager", "--literal-pathspecs", "-c", "color.ui=false"])
        .args(args)
        .current_dir(root)
        .env_remove("GIT_DIR")
        .env_remove("GIT_WORK_TREE")
        .env_remove("GIT_INDEX_FILE")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "Never")
        .stdin(if input.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(0x08000000 | 0x00000004)
        .spawn()
        .map_err(|e| format!("Não foi possível executar Git: {e}"))?;
    if let Err(error) = job
        .attach(&child)
        .and_then(|_| crate::process::resume(child.id()))
    {
        let _ = child.kill();
        let _ = child.wait();
        return Err(error);
    }
    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let out_thread = std::thread::spawn(move || capture(stdout));
    let err_thread = std::thread::spawn(move || capture(stderr));
    let writer = input.map(|bytes| {
        let mut stdin = child.stdin.take().unwrap();
        std::thread::spawn(move || stdin.write_all(&bytes))
    });
    let deadline = Instant::now() + Duration::from_secs(seconds);
    let status = loop {
        if cancel.load(Ordering::Relaxed) || Instant::now() > deadline {
            let _ = job.terminate();
            let _ = child.wait();
            break Err(if cancel.load(Ordering::Relaxed) {
                "Operação cancelada. Se um push foi interrompido, confira o remote antes de repetir.".into()
            } else {
                "O Git excedeu o tempo limite. Confira autenticação e conectividade.".into()
            });
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => std::thread::sleep(Duration::from_millis(40)),
            Err(e) => {
                let _ = job.terminate();
                let _ = child.wait();
                break Err(e.to_string());
            }
        }
    };
    drop(job);
    if let Some(writer) = writer {
        let _ = writer.join();
    }
    let (out, ot) = out_thread
        .join()
        .map_err(|_| "Falha ao ler a saída do Git.")?;
    let (err, et) = err_thread
        .join()
        .map_err(|_| "Falha ao ler a saída do Git.")?;
    Ok(Output {
        code: status?.code().unwrap_or(-1),
        out,
        err,
        truncated: ot || et,
    })
}
fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(|s| s.to_string()).collect()
}
fn canonical(path: impl AsRef<Path>) -> Result<PathBuf, String> {
    let path = fs::canonicalize(path).map_err(|e| e.to_string())?;
    let text = path.to_string_lossy();
    Ok(if let Some(unc) = text.strip_prefix("\\\\?\\UNC\\") {
        PathBuf::from(format!("\\\\{unc}"))
    } else {
        PathBuf::from(text.strip_prefix("\\\\?\\").unwrap_or(&text))
    })
}
fn checked(root: &Path, values: &[&str], cancel: &AtomicBool) -> Result<String, String> {
    let output = run(root, &args(values), None, cancel, 15)?;
    if output.code != 0 {
        return Err(redact(
            String::from_utf8_lossy(&output.err).trim().to_string(),
        ));
    }
    if output.truncated {
        return Err(
            "Saída do Git grande demais para revisão. Reduza a quantidade de arquivos.".into(),
        );
    }
    String::from_utf8(output.out)
        .map_err(|_| "O Git retornou um nome de arquivo não compatível com UTF-8.".into())
}
fn head(root: &Path, cancel: &AtomicBool) -> Result<String, String> {
    let output = run(
        root,
        &args(&["rev-parse", "--verify", "HEAD"]),
        None,
        cancel,
        10,
    )?;
    Ok(if output.code == 0 {
        String::from_utf8_lossy(&output.out).trim().into()
    } else {
        String::new()
    })
}
fn fingerprint(root: &Path, path: &str) -> Result<String, String> {
    let path = root.join(path);
    let mut file = match fs::File::open(&path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok("deleted".into()),
        Err(e) => return Err(e.to_string()),
    };
    if file.metadata().map_err(|e| e.to_string())?.is_dir() {
        return Ok("directory".into());
    }
    let mut hash = Sha256::new();
    let mut chunk = [0u8; 65536];
    loop {
        let n = file.read(&mut chunk).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hash.update(&chunk[..n]);
    }
    Ok(hash
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}
fn status(root: &Path, scopes: &[String], cancel: &AtomicBool) -> Result<Vec<File>, String> {
    let mut command = args(&[
        "status",
        "--porcelain=v1",
        "-z",
        "--untracked-files=all",
        "--",
    ]);
    command.extend(scopes.iter().cloned());
    let output = run(root, &command, None, cancel, 15)?;
    if output.code != 0 || output.truncated {
        return Err("Não foi possível revisar o estado do repositório Git.".into());
    }
    let text =
        String::from_utf8(output.out).map_err(|_| "Nome de arquivo não compatível com UTF-8.")?;
    let mut records = text.split('\0').filter(|s| !s.is_empty());
    let mut files = vec![];
    while let Some(record) = records.next() {
        if record.len() < 4 {
            return Err("Resposta de status Git inválida.".into());
        }
        let state = &record[..2];
        let path = record[3..].to_string();
        let old_path = if state.contains('R') || state.contains('C') {
            Some(
                records
                    .next()
                    .ok_or("Renomeação incompleta no status Git.")?
                    .into(),
            )
        } else {
            None
        };
        let blocked = root.join(&path).is_dir();
        files.push(File {
            id: path.clone(),
            path,
            old_path,
            status: state.into(),
            untracked: state == "??",
            blocked,
        });
    }
    if files.len() > 2000 {
        return Err(
            "Mais de 2.000 arquivos alterados. Reduza a seleção no Git antes de continuar.".into(),
        );
    }
    Ok(files)
}
fn inspect(
    root: &Path,
    projects: Vec<String>,
    scopes: Vec<String>,
    cancel: &AtomicBool,
) -> Result<Review, String> {
    let branch = checked(
        root,
        &["symbolic-ref", "--quiet", "--short", "HEAD"],
        cancel,
    )
    .map_err(|_| "HEAD destacado: selecione uma branch no Git antes de continuar.".to_string())?
    .trim()
    .to_string();
    let git_dir =
        PathBuf::from(checked(root, &["rev-parse", "--absolute-git-dir"], cancel)?.trim());
    if [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-merge",
        "rebase-apply",
    ]
    .iter()
    .any(|p| git_dir.join(p).exists())
        || !checked(root, &["ls-files", "-u", "-z"], cancel)?.is_empty()
    {
        return Err(
            "Conclua ou resolva o merge/rebase e os conflitos no Git antes de continuar.".into(),
        );
    }
    let head = head(root, cancel)?;
    let remotes: Vec<String> = checked(root, &["remote"], cancel)?
        .lines()
        .map(str::to_string)
        .collect();
    let mut remote_urls = HashMap::new();
    let mut destinations = HashMap::new();
    for name in &remotes {
        let urls = checked(
            root,
            &["remote", "get-url", "--push", "--all", name],
            cancel,
        )?;
        destinations.insert(name.clone(), redact(urls.trim().into()));
        remote_urls.insert(name.clone(), urls);
    }
    let configured = run(
        root,
        &args(&["config", "--get", &format!("branch.{branch}.remote")]),
        None,
        cancel,
        10,
    )?;
    let configured = String::from_utf8_lossy(&configured.out).trim().to_string();
    let remote = if remotes.contains(&configured) {
        configured.clone()
    } else if remotes.iter().any(|s| s == "origin") {
        "origin".into()
    } else if remotes.len() == 1 {
        remotes[0].clone()
    } else {
        String::new()
    };
    let merge = run(
        root,
        &args(&["config", "--get", &format!("branch.{branch}.merge")]),
        None,
        cancel,
        10,
    )?;
    let merge = String::from_utf8_lossy(&merge.out)
        .trim()
        .strip_prefix("refs/heads/")
        .unwrap_or("")
        .to_string();
    let upstream = remote == configured && !merge.is_empty();
    let target_branch = if upstream { merge } else { branch.clone() };
    let counts = run(
        root,
        &args(&["rev-list", "--left-right", "--count", "HEAD...@{upstream}"]),
        None,
        cancel,
        10,
    )?;
    let numbers: Vec<u64> = String::from_utf8_lossy(&counts.out)
        .split_whitespace()
        .filter_map(|s| s.parse().ok())
        .collect();
    let files = status(root, &scopes, cancel)?;
    let mut fingerprints = HashMap::new();
    for file in &files {
        if !file.blocked {
            fingerprints.insert(file.path.clone(), fingerprint(root, &file.path)?);
            if let Some(old) = &file.old_path {
                fingerprints.insert(old.clone(), fingerprint(root, old)?);
            }
        }
    }
    Ok(Review {
        id: root.to_string_lossy().to_lowercase(),
        projects,
        root: root.to_string_lossy().into(),
        branch,
        head,
        remotes,
        remote,
        target_branch,
        upstream,
        ahead: numbers.first().copied(),
        behind: numbers.get(1).copied(),
        files,
        error: None,
        scopes,
        fingerprints,
        destinations,
        remote_urls,
    })
}
fn invalid(target: &Target, error: String) -> Review {
    Review {
        id: target.id.clone(),
        projects: vec![target.name.clone()],
        root: target.path.clone(),
        branch: String::new(),
        head: String::new(),
        remotes: vec![],
        remote: String::new(),
        target_branch: String::new(),
        upstream: false,
        ahead: None,
        behind: None,
        files: vec![],
        error: Some(error),
        scopes: vec![],
        fingerprints: HashMap::new(),
        destinations: HashMap::new(),
        remote_urls: HashMap::new(),
    }
}
impl Service {
    fn job(&self, id: &str) -> Result<Arc<Job>, String> {
        self.jobs
            .lock()
            .map_err(|e| e.to_string())?
            .get(id)
            .cloned()
            .ok_or("Operação Git não encontrada.".into())
    }
    pub fn prepare(&self, targets: Vec<Target>) -> Result<String, String> {
        let id = format!(
            "git-{:x}-{}",
            crate::process::now(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        );
        let job = Arc::new(Job {
            view: Mutex::new(View {
                id: id.clone(),
                phase: "preparing".into(),
                reviews: vec![],
                results: vec![],
                current: None,
            }),
            cancel: AtomicBool::new(false),
            names: targets.iter().map(|t| t.name.clone()).collect(),
        });
        self.jobs
            .lock()
            .map_err(|e| e.to_string())?
            .insert(id.clone(), job.clone());
        std::thread::spawn(move || {
            let mut groups: HashMap<String, (PathBuf, Vec<String>, Vec<String>)> = HashMap::new();
            let mut reviews = vec![];
            for target in targets {
                if job.cancel.load(Ordering::Relaxed) {
                    break;
                }
                let root = checked(
                    Path::new(&target.path),
                    &["rev-parse", "--show-toplevel"],
                    &job.cancel,
                )
                .and_then(|s| canonical(s.trim()));
                match root {
                    Ok(root) => {
                        let saved =
                            canonical(&target.path).unwrap_or_else(|_| PathBuf::from(&target.path));
                        let scope = match saved.strip_prefix(&root) {
                            Ok(p) if p.as_os_str().is_empty() => ".".into(),
                            Ok(p) => p.to_string_lossy().replace('\\', "/"),
                            Err(_) => {
                                reviews.push(invalid(
                                    &target,
                                    "A pasta não pertence ao repositório detectado.".into(),
                                ));
                                continue;
                            }
                        };
                        let group = groups
                            .entry(root.to_string_lossy().to_lowercase())
                            .or_insert_with(|| (root, vec![], vec![]));
                        group.1.push(target.name);
                        if !group.2.contains(&scope) {
                            group.2.push(scope);
                        }
                    }
                    Err(_) => reviews.push(invalid(
                        &target,
                        "A pasta não é um repositório Git acessível.".into(),
                    )),
                }
            }
            for (_, (root, names, scopes)) in groups {
                match inspect(&root, names.clone(), scopes, &job.cancel) {
                    Ok(review) => reviews.push(review),
                    Err(error) => reviews.push(invalid(
                        &Target {
                            id: root.to_string_lossy().into(),
                            name: names.join(", "),
                            path: root.to_string_lossy().into(),
                        },
                        error,
                    )),
                }
            }
            reviews.sort_by(|a, b| a.projects.cmp(&b.projects));
            let mut view = job.view.lock().unwrap();
            view.reviews = reviews;
            view.phase = if job.cancel.load(Ordering::Relaxed) {
                "done"
            } else {
                "ready"
            }
            .into();
        });
        Ok(id)
    }
    pub fn status(&self, id: &str) -> Result<View, String> {
        Ok(self
            .job(id)?
            .view
            .lock()
            .map_err(|e| e.to_string())?
            .clone())
    }
    pub fn execute(
        &self,
        id: &str,
        action: &str,
        message: String,
        push: bool,
        requests: Vec<Request>,
    ) -> Result<(), String> {
        if !["commit", "push"].contains(&action) {
            return Err("Ação Git inválida.".into());
        }
        if action == "commit"
            && (message.trim().is_empty() || message.len() > 10000 || message.contains('\0'))
        {
            return Err("Informe uma mensagem de commit de até 10.000 bytes.".into());
        }
        if requests.is_empty() {
            return Err("Selecione ao menos um repositório.".into());
        }
        let job = self.job(id)?;
        let mut view = job.view.lock().map_err(|e| e.to_string())?;
        if view.phase != "ready" {
            return Err("Atualize a revisão antes de executar outra operação.".into());
        }
        let mut selected = vec![];
        let mut ids = HashSet::new();
        for request in requests {
            if !ids.insert(request.repo_id.clone()) {
                return Err("Repositório duplicado na seleção.".into());
            }
            let review = view
                .reviews
                .iter()
                .find(|r| r.id == request.repo_id)
                .ok_or("Repositório fora da revisão.")?;
            if review.error.is_some() {
                return Err("Remova os repositórios com erro da seleção.".into());
            }
            if (action == "push" || push) && !review.remotes.contains(&request.remote) {
                return Err("Selecione um remote válido para cada repositório.".into());
            }
            if action == "commit"
                && (request.files.is_empty()
                    || request
                        .files
                        .iter()
                        .any(|path| !review.files.iter().any(|f| f.id == *path && !f.blocked)))
            {
                return Err("Selecione apenas arquivos presentes na revisão.".into());
            }
            selected.push((review.clone(), request));
        }
        view.phase = "working".into();
        view.results.clear();
        drop(view);
        job.cancel.store(false, Ordering::Relaxed);
        let action = action.to_string();
        std::thread::spawn(move || {
            for (review, request) in selected {
                job.view.lock().unwrap().current = Some(review.id.clone());
                let mut outcome = Outcome {
                    repo_id: review.id.clone(),
                    ..Outcome::default()
                };
                if let Err(error) = perform(
                    &review,
                    &request,
                    &action,
                    &message,
                    push,
                    &job.cancel,
                    &mut outcome,
                ) {
                    outcome.error = Some(error)
                }
                job.view.lock().unwrap().results.push(outcome);
            }
            let mut view = job.view.lock().unwrap();
            view.current = None;
            view.phase = "done".into();
        });
        Ok(())
    }
    pub fn diff(&self, id: &str, repo_id: &str, file_id: &str) -> Result<String, String> {
        let job = self.job(id)?;
        let view = job.view.lock().map_err(|e| e.to_string())?;
        if view.phase != "ready" {
            return Err("A revisão Git não está disponível.".into());
        }
        let review = view
            .reviews
            .iter()
            .find(|r| r.id == repo_id)
            .ok_or("Repositório não encontrado.")?
            .clone();
        let file = review
            .files
            .iter()
            .find(|f| f.id == file_id && !f.blocked)
            .ok_or("Arquivo não encontrado.")?
            .clone();
        drop(view);
        if file.untracked || review.head.is_empty() {
            let mut content = Vec::new();
            fs::File::open(Path::new(&review.root).join(&file.path))
                .map_err(|e| e.to_string())?
                .take(65536)
                .read_to_end(&mut content)
                .map_err(|e| e.to_string())?;
            if content.contains(&0) {
                return Ok(
                    "Arquivo binário (conteúdo completo será incluído se selecionado).".into(),
                );
            }
            return Ok(String::from_utf8_lossy(&content[..content.len().min(65536)]).into_owned());
        }
        let mut command = args(&[
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "HEAD",
            "--",
            &file.path,
        ]);
        if let Some(old) = file.old_path {
            command.push(old)
        }
        let output = run(Path::new(&review.root), &command, None, &job.cancel, 15)?;
        if output.code != 0 {
            return Err(redact(String::from_utf8_lossy(&output.err).into()));
        }
        let text = String::from_utf8_lossy(&output.out);
        Ok(text.chars().take(65536).collect())
    }
    pub fn cancel(&self, id: &str) -> Result<(), String> {
        self.job(id)?.cancel.store(true, Ordering::Relaxed);
        Ok(())
    }
    pub fn forget(&self, id: &str) -> Result<(), String> {
        let job = self.job(id)?;
        if ["preparing", "working"].contains(&job.view.lock().unwrap().phase.as_str()) {
            return Err("A operação Git ainda está em execução.".into());
        }
        self.jobs.lock().unwrap().remove(id);
        Ok(())
    }
    pub fn cancel_all(&self) {
        if let Ok(jobs) = self.jobs.lock() {
            for job in jobs.values() {
                job.cancel.store(true, Ordering::Relaxed)
            }
        }
    }
    pub fn active_names(&self) -> Vec<String> {
        self.jobs
            .lock()
            .map(|jobs| {
                jobs.values()
                    .filter(|j| {
                        !j.cancel.load(Ordering::Relaxed)
                            && j.view.lock().unwrap().phase == "working"
                    })
                    .flat_map(|j| j.names.clone())
                    .collect()
            })
            .unwrap_or_default()
    }
}
fn perform(
    review: &Review,
    request: &Request,
    action: &str,
    message: &str,
    push: bool,
    cancel: &AtomicBool,
    outcome: &mut Outcome,
) -> Result<(), String> {
    let root = Path::new(&review.root);
    let _lease = crate::process::Lease::acquire(&review.root, "git")
        .map_err(|_| "Já há uma operação Git neste repositório pelo Runquor.".to_string())?;
    if checked(
        root,
        &["symbolic-ref", "--quiet", "--short", "HEAD"],
        cancel,
    )?
    .trim()
        != review.branch
        || head(root, cancel)? != review.head
    {
        return Err("A branch ou o HEAD mudou. Atualize a revisão antes de continuar.".into());
    }
    if action == "commit" {
        let current = status(root, &review.scopes, cancel)?;
        let mut paths = HashSet::new();
        for selected in &request.files {
            let original = review.files.iter().find(|f| f.id == *selected).unwrap();
            let now = current
                .iter()
                .find(|f| f.id == *selected)
                .ok_or("Os arquivos mudaram. Atualize a revisão.")?;
            if now.status != original.status || now.old_path != original.old_path {
                return Err("O estado dos arquivos mudou. Atualize a revisão.".into());
            }
            paths.insert(original.path.clone());
            if let Some(old) = &original.old_path {
                paths.insert(old.clone());
            }
        }
        for path in &paths {
            if review.fingerprints.get(path) != Some(&fingerprint(root, path)?) {
                return Err("O conteúdo dos arquivos mudou. Atualize a revisão.".into());
            }
        }
        let mut paths: Vec<_> = paths.into_iter().collect();
        paths.sort();
        let bytes = paths.join("\0").into_bytes();
        let mut bytes = bytes;
        bytes.push(0);
        let tracked = checked(root, &["ls-files", "--cached", "-z"], cancel)?;
        let add_paths: Vec<_> = paths
            .iter()
            .filter(|path| {
                root.join(path).exists() || tracked.split('\0').any(|entry| entry == path.as_str())
            })
            .cloned()
            .collect();
        let mut add_bytes = add_paths.join("\0").into_bytes();
        add_bytes.push(0);
        let add = if add_paths.is_empty() {
            Output {
                code: 0,
                out: vec![],
                err: vec![],
                truncated: false,
            }
        } else {
            run(
                root,
                &args(&["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"]),
                Some(add_bytes),
                cancel,
                120,
            )?
        };
        if add.code != 0 {
            return Err(redact(String::from_utf8_lossy(&add.err).into()));
        }
        let command = vec![
            "commit".into(),
            "--only".into(),
            format!("--message={message}"),
            "--pathspec-from-file=-".into(),
            "--pathspec-file-nul".into(),
        ];
        let commit = run(root, &command, Some(bytes), cancel, 120)?;
        outcome.output = redact(format!(
            "{}{}",
            String::from_utf8_lossy(&commit.out),
            String::from_utf8_lossy(&commit.err)
        ));
        if commit.code != 0 {
            return Err("Commit não concluído. Confira a saída; os arquivos selecionados podem permanecer preparados.".into());
        }
        outcome.commit = Some(head(root, cancel)?);
    }
    if action == "push" || push {
        let urls = checked(
            root,
            &["remote", "get-url", "--push", "--all", &request.remote],
            cancel,
        )?;
        if review.remote_urls.get(&request.remote) != Some(&urls) {
            return Err(
                "O destino do remote mudou. Atualize a revisão antes de fazer push.".into(),
            );
        }
        if checked(
            root,
            &["symbolic-ref", "--quiet", "--short", "HEAD"],
            cancel,
        )?
        .trim()
            != review.branch
        {
            return Err("A branch mudou; o push não foi executado.".into());
        }
        if head(root, cancel)?.is_empty() {
            return Err("A branch ainda não tem commits para enviar.".into());
        }
        let branch = if request.remote == review.remote {
            review.target_branch.clone()
        } else {
            review.branch.clone()
        };
        checked(
            root,
            &["check-ref-format", &format!("refs/heads/{branch}")],
            cancel,
        )?;
        let mut command = args(&["push"]);
        if !review.upstream || request.remote != review.remote {
            command.push("--set-upstream".into())
        }
        command.extend([
            "--".into(),
            request.remote.clone(),
            format!("HEAD:refs/heads/{branch}"),
        ]);
        let pushed = run(root, &command, None, cancel, 120)?;
        outcome.output.push_str(&redact(format!(
            "\n{}{}",
            String::from_utf8_lossy(&pushed.out),
            String::from_utf8_lossy(&pushed.err)
        )));
        if pushed.code != 0 {
            return Err(
                "Push não concluído. Confira a saída, credenciais e divergências da branch.".into(),
            );
        }
        outcome.pushed = true;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    struct Repo(PathBuf);
    impl Repo {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "Runquor-git-test-{}-{}-{}",
                std::process::id(),
                crate::process::now(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            fs::create_dir_all(&path).unwrap();
            let repo = Self(path);
            repo.git(&["init", "-b", "main"]);
            repo.git(&["config", "user.name", "Runquor Test"]);
            repo.git(&["config", "user.email", "test@example.invalid"]);
            repo.git(&["config", "commit.gpgsign", "false"]);
            repo.git(&["config", "core.hooksPath", ".no-hooks"]);
            fs::write(repo.0.join("a.txt"), "initial\n").unwrap();
            fs::write(repo.0.join("b.txt"), "initial\n").unwrap();
            repo.git(&["add", "."]);
            repo.git(&["commit", "-m", "Initial"]);
            repo
        }
        fn git(&self, arguments: &[&str]) -> String {
            let result = Command::new("git")
                .args(arguments)
                .current_dir(&self.0)
                .creation_flags(0x08000000)
                .output()
                .unwrap();
            assert!(
                result.status.success(),
                "{}",
                String::from_utf8_lossy(&result.stderr)
            );
            String::from_utf8_lossy(&result.stdout).trim().to_string()
        }
        fn review(&self) -> Review {
            inspect(
                &self.0,
                vec!["Test".into()],
                vec![".".into()],
                &AtomicBool::new(false),
            )
            .unwrap()
        }
    }
    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    fn request(review: &Review, files: &[&str]) -> Request {
        Request {
            repo_id: review.id.clone(),
            files: files.iter().map(|s| s.to_string()).collect(),
            remote: review.remote.clone(),
        }
    }
    #[test]
    fn commits_selected_files_preserving_unrelated_index_and_pushes() {
        let repo = Repo::new();
        let remote = repo.0.join("remote.git");
        repo.git(&["init", "--bare", remote.to_str().unwrap()]);
        repo.git(&["remote", "add", "origin", remote.to_str().unwrap()]);
        fs::write(repo.0.join("a.txt"), "selected\n").unwrap();
        fs::write(repo.0.join("b.txt"), "unrelated staged\n").unwrap();
        repo.git(&["add", "b.txt"]);
        let review = repo.review();
        let mut result = Outcome::default();
        perform(
            &review,
            &request(&review, &["a.txt"]),
            "commit",
            "Selected only",
            true,
            &AtomicBool::new(false),
            &mut result,
        )
        .unwrap();
        assert!(result.commit.is_some() && result.pushed);
        assert_eq!(repo.git(&["show", "HEAD:a.txt"]), "selected");
        assert_eq!(repo.git(&["show", "HEAD:b.txt"]), "initial");
        assert_eq!(repo.git(&["diff", "--cached", "--name-only"]), "b.txt");
        assert_eq!(
            repo.git(&["rev-parse", "HEAD"]),
            repo.git(&[
                "--git-dir",
                remote.to_str().unwrap(),
                "rev-parse",
                "refs/heads/main"
            ])
        );
    }
    #[test]
    fn rejects_changes_after_review_and_changed_remote() {
        let repo = Repo::new();
        fs::write(repo.0.join("a.txt"), "first").unwrap();
        let review = repo.review();
        fs::write(repo.0.join("a.txt"), "second").unwrap();
        let before = repo.git(&["rev-parse", "HEAD"]);
        assert!(perform(
            &review,
            &request(&review, &["a.txt"]),
            "commit",
            "Stale",
            false,
            &AtomicBool::new(false),
            &mut Outcome::default()
        )
        .unwrap_err()
        .contains("conteúdo"));
        assert_eq!(before, repo.git(&["rev-parse", "HEAD"]));
        repo.git(&[
            "remote",
            "add",
            "origin",
            "https://example.invalid/first.git",
        ]);
        let review = repo.review();
        repo.git(&[
            "remote",
            "set-url",
            "origin",
            "https://example.invalid/second.git",
        ]);
        assert!(perform(
            &review,
            &request(&review, &[]),
            "push",
            "",
            false,
            &AtomicBool::new(false),
            &mut Outcome::default()
        )
        .unwrap_err()
        .contains("destino"));
    }
    #[test]
    fn new_deleted_and_renamed_files_and_hook_failure() {
        let repo = Repo::new();
        repo.git(&["mv", "a.txt", "renamed.txt"]);
        fs::remove_file(repo.0.join("b.txt")).unwrap();
        fs::write(repo.0.join("new.txt"), "new\n").unwrap();
        let review = repo.review();
        perform(
            &review,
            &request(&review, &["renamed.txt", "b.txt", "new.txt"]),
            "commit",
            "Rename delete add",
            false,
            &AtomicBool::new(false),
            &mut Outcome::default(),
        )
        .unwrap();
        assert!(repo.git(&["status", "--porcelain"]).is_empty());
        fs::create_dir_all(repo.0.join(".no-hooks")).unwrap();
        fs::write(
            repo.0.join(".no-hooks/pre-commit"),
            "#!/bin/sh\necho hook-rejected >&2\nexit 1\n",
        )
        .unwrap();
        fs::write(repo.0.join("new.txt"), "changed").unwrap();
        let review = repo.review();
        let mut result = Outcome::default();
        assert!(perform(
            &review,
            &request(&review, &["new.txt"]),
            "commit",
            "Rejected",
            false,
            &AtomicBool::new(false),
            &mut result
        )
        .is_err());
        assert!(result.output.contains("hook-rejected"));
        assert!(result.commit.is_none());
    }
    fn wait(service: &Service, id: &str, phase: &str) -> View {
        for _ in 0..500 {
            let view = service.status(id).unwrap();
            if view.phase == phase {
                return view;
            }
            std::thread::sleep(Duration::from_millis(40));
        }
        panic!("Git job timed out")
    }
    #[test]
    fn batches_deduplicate_and_report_partial_failure() {
        let a = Repo::new();
        let b = Repo::new();
        fs::write(a.0.join("a.txt"), "changed").unwrap();
        fs::write(b.0.join("a.txt"), "changed").unwrap();
        let service = Service::default();
        let targets = vec![
            Target {
                id: "a".into(),
                name: "A".into(),
                path: a.0.to_string_lossy().into(),
            },
            Target {
                id: "aa".into(),
                name: "AA".into(),
                path: a.0.to_string_lossy().into(),
            },
            Target {
                id: "b".into(),
                name: "B".into(),
                path: b.0.to_string_lossy().into(),
            },
        ];
        let id = service.prepare(targets).unwrap();
        let ready = wait(&service, &id, "ready");
        assert_eq!(ready.reviews.len(), 2);
        assert_eq!(ready.reviews[0].projects.len(), 2);
        fs::write(b.0.join("a.txt"), "stale").unwrap();
        service
            .execute(
                &id,
                "commit",
                "Batch".into(),
                false,
                ready
                    .reviews
                    .iter()
                    .map(|r| request(r, &["a.txt"]))
                    .collect(),
            )
            .unwrap();
        let done = wait(&service, &id, "done");
        assert_eq!(
            done.results.iter().filter(|r| r.commit.is_some()).count(),
            1
        );
        assert_eq!(done.results.iter().filter(|r| r.error.is_some()).count(), 1);
        service.forget(&id).unwrap();
    }
    #[test]
    fn scopes_conflicts_detached_and_redaction() {
        let repo = Repo::new();
        fs::create_dir(repo.0.join("frontend")).unwrap();
        fs::write(repo.0.join("frontend/new.txt"), "new").unwrap();
        fs::write(repo.0.join("a.txt"), "outside").unwrap();
        let review = inspect(
            &repo.0,
            vec![],
            vec!["frontend".into()],
            &AtomicBool::new(false),
        )
        .unwrap();
        assert_eq!(review.files.len(), 1);
        assert_eq!(review.files[0].path, "frontend/new.txt");
        repo.git(&["checkout", "--detach"]);
        assert!(inspect(&repo.0, vec![], vec![".".into()], &AtomicBool::new(false)).is_err());
        repo.git(&["checkout", "main"]);
        fs::write(repo.0.join(".git/MERGE_HEAD"), "conflict").unwrap();
        assert!(inspect(&repo.0, vec![], vec![".".into()], &AtomicBool::new(false)).is_err());
        assert_eq!(
            redact("https://user:token@host/repo".into()),
            "https://***@host/repo"
        );
    }
}
