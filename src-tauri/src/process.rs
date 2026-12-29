use serde::Serialize;
use std::{
    collections::VecDeque,
    io::{BufReader, Read},
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use windows_sys::Win32::{
    Foundation::{CloseHandle, GetLastError, ERROR_ALREADY_EXISTS, HANDLE, INVALID_HANDLE_VALUE},
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
        },
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectBasicAccountingInformation,
            JobObjectExtendedLimitInformation, QueryInformationJobObject, SetInformationJobObject,
            TerminateJobObject, JOBOBJECT_BASIC_ACCOUNTING_INFORMATION,
            JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        Threading::{
            CreateMutexW, OpenThread, ResumeThread, CREATE_NO_WINDOW, CREATE_SUSPENDED,
            THREAD_SUSPEND_RESUME,
        },
    },
};

static LOG_ORDER: AtomicU64 = AtomicU64::new(0);

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub is_ignored_error: bool,
    pub is_warning: bool,
    pub order: u64,
    pub is_error: bool,
    pub seq: u64,
    pub time: u64,
    pub stream: String,
    pub text: String,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityPoint {
    pub is_ignored_error: bool,
    pub is_warning: bool,
    pub time: u64,
    pub order: u64,
    pub seq: u64,
    pub is_error: bool,
    pub characters: usize,
    pub channel: String,
}
#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleActivity {
    pub ignored_error_count: u64,
    pub generation: u64,
    pub total_lines: u64,
    pub error_count: u64,
    pub points: Vec<ActivityPoint>,
}
#[derive(Default)]
pub struct LogBuffer {
    ignored_error_substring: String,
    entry_start_seq: u64,
    entry_has_error: bool,
    entry_matches_filter: bool,
    entry_ignored: bool,
    classification_revision: u64,
    ignored_error_count: u64,
    activity_start_ignored_errors: u64,
    activity_generation: u64,
    activity_start_seq: u64,
    activity_start_errors: u64,
    error_count: u64,
    seq: u64,
    lines: VecDeque<LogLine>,
    pub readiness: crate::readiness::Readiness,
}
impl LogBuffer {
    pub fn classification_revision(&self) -> u64 {
        self.classification_revision
    }
    pub fn latest_order(&self) -> u64 {
        self.lines.back().map_or(0, |line| line.order)
    }
    pub fn set_error_filter(&mut self, substring: &str) {
        let substring = substring.trim().to_lowercase();
        if self.ignored_error_substring == substring {
            return;
        }
        self.ignored_error_substring = substring;
        self.classification_revision += 1;
        let mut ranges = Vec::new();
        let mut start = 0;
        for index in 1..self.lines.len() {
            let line = &self.lines[index];
            if line.stream == "system"
                || self.lines[index - 1].stream == "system"
                || !crate::severity::continuation(&line.text)
            {
                ranges.push((start, index));
                start = index;
            }
        }
        if !self.lines.is_empty() {
            ranges.push((start, self.lines.len()));
        }
        self.entry_start_seq = self.seq + 1;
        self.entry_has_error = false;
        self.entry_matches_filter = false;
        self.entry_ignored = false;
        let (mut added, mut removed, mut old_added, mut old_removed) = (0, 0, 0, 0);
        let (
            mut ignored_added,
            mut ignored_removed,
            mut old_ignored_added,
            mut old_ignored_removed,
        ) = (0, 0, 0, 0);
        for (start, end) in ranges {
            let has_error = self
                .lines
                .iter()
                .skip(start)
                .take(end - start)
                .any(|line| crate::severity::is_error(&line.stream, &line.text));
            let matches = !self.ignored_error_substring.is_empty()
                && self.lines.iter().skip(start).take(end - start).any(|line| {
                    crate::readiness::strip_ansi(&line.text)
                        .to_lowercase()
                        .contains(&self.ignored_error_substring)
                });
            let ignored = self.lines[start].stream != "system" && has_error && matches;
            for line in self.lines.iter_mut().skip(start).take(end - start) {
                let error = crate::severity::is_error(&line.stream, &line.text) && !ignored;
                if error && !line.is_error {
                    added += 1;
                    if line.seq <= self.activity_start_seq {
                        old_added += 1;
                    }
                }
                if !error && line.is_error {
                    removed += 1;
                    if line.seq <= self.activity_start_seq {
                        old_removed += 1;
                    }
                }
                if ignored && !line.is_ignored_error {
                    ignored_added += 1;
                    if line.seq <= self.activity_start_seq {
                        old_ignored_added += 1;
                    }
                }
                if !ignored && line.is_ignored_error {
                    ignored_removed += 1;
                    if line.seq <= self.activity_start_seq {
                        old_ignored_removed += 1;
                    }
                }
                line.is_error = error;
                line.is_warning = !ignored && crate::severity::is_warning(&line.text);
                line.is_ignored_error = ignored;
            }
            self.entry_start_seq = self.lines[start].seq;
            self.entry_has_error = has_error;
            self.entry_matches_filter = matches;
            self.entry_ignored = ignored;
        }
        self.error_count = (self.error_count + added).saturating_sub(removed);
        self.activity_start_errors =
            (self.activity_start_errors + old_added).saturating_sub(old_removed);
        self.ignored_error_count =
            (self.ignored_error_count + ignored_added).saturating_sub(ignored_removed);
        self.activity_start_ignored_errors = (self.activity_start_ignored_errors
            + old_ignored_added)
            .saturating_sub(old_ignored_removed);
    }
    pub fn notification_generation(&self) -> u64 {
        self.activity_generation
    }
    pub fn latest_error_since(&self, order: u64) -> Option<(u64, String)> {
        self.lines
            .iter()
            .rev()
            .find(|line| {
                line.order > order
                    && line.is_error
                    && line.stream != "system"
                    && (self.ignored_error_substring.is_empty()
                        || line.seq < self.entry_start_seq
                        || self
                            .lines
                            .back()
                            .is_some_and(|last| now().saturating_sub(last.time) >= 500))
            })
            .map(|line| (line.order, line.text.clone()))
    }
    pub fn reset_activity(&mut self) {
        self.activity_generation = LOG_ORDER.fetch_add(1, Ordering::Relaxed) + 1;
        self.activity_start_seq = self.seq;
        self.activity_start_errors = self.error_count;
        self.activity_start_ignored_errors = self.ignored_error_count;
    }
    pub fn push(&mut self, stream: &str, text: String) {
        if stream != "system" {
            self.readiness.observe(&text);
        }
        self.seq += 1;
        let raw_error = crate::severity::is_error(stream, &text);
        let mut ignored = false;
        if !self.ignored_error_substring.is_empty() && stream != "system" {
            let continues = self
                .lines
                .back()
                .is_some_and(|line| line.stream != "system")
                && crate::severity::continuation(&text);
            if !continues {
                self.entry_start_seq = self.seq;
                self.entry_has_error = false;
                self.entry_matches_filter = false;
                self.entry_ignored = false;
            }
            self.entry_has_error |= raw_error;
            self.entry_matches_filter |= crate::readiness::strip_ansi(&text)
                .to_lowercase()
                .contains(&self.ignored_error_substring);
            ignored = self.entry_has_error && self.entry_matches_filter;
            if ignored && !self.entry_ignored {
                let mut changed = false;
                for line in self
                    .lines
                    .iter_mut()
                    .filter(|line| line.seq >= self.entry_start_seq)
                {
                    if line.is_error {
                        self.error_count = self.error_count.saturating_sub(1);
                        if line.seq <= self.activity_start_seq {
                            self.activity_start_errors =
                                self.activity_start_errors.saturating_sub(1);
                        }
                    }
                    if !line.is_ignored_error {
                        self.ignored_error_count += 1;
                        if line.seq <= self.activity_start_seq {
                            self.activity_start_ignored_errors += 1;
                        }
                        changed = true;
                    }
                    line.is_error = false;
                    line.is_warning = false;
                    line.is_ignored_error = true;
                }
                if changed {
                    self.classification_revision += 1;
                }
            }
            self.entry_ignored = ignored;
        } else if stream == "system" {
            self.entry_start_seq = self.seq;
            self.entry_has_error = false;
            self.entry_matches_filter = false;
            self.entry_ignored = false;
        }
        let is_error = raw_error && !ignored;
        self.error_count += u64::from(is_error);
        self.ignored_error_count += u64::from(ignored);
        if self.lines.len() >= 2000 {
            self.lines.pop_front();
        }
        self.lines.push_back(LogLine {
            is_ignored_error: ignored,
            is_warning: !ignored && crate::severity::is_warning(&text),
            order: LOG_ORDER.fetch_add(1, Ordering::Relaxed) + 1,
            is_error,
            seq: self.seq,
            time: now(),
            stream: stream.into(),
            text,
        });
    }
    pub fn activity(&self, channel: &str) -> ConsoleActivity {
        ConsoleActivity {
            ignored_error_count: self
                .ignored_error_count
                .saturating_sub(self.activity_start_ignored_errors),
            generation: self.activity_generation,
            total_lines: self.seq - self.activity_start_seq,
            error_count: self.error_count - self.activity_start_errors,
            points: self
                .lines
                .iter()
                .rev()
                .take_while(|line| line.seq > self.activity_start_seq)
                .take(48)
                .map(|line| ActivityPoint {
                    is_ignored_error: line.is_ignored_error,
                    is_warning: line.is_warning,
                    time: line.time,
                    order: line.order,
                    seq: line.seq,
                    is_error: line.is_error,
                    characters: line.text.chars().count(),
                    channel: channel.into(),
                })
                .collect(),
        }
    }
    pub fn after(&self, seq: u64) -> Vec<LogLine> {
        self.lines.iter().filter(|l| l.seq > seq).cloned().collect()
    }
}

// Every run has its own Windows job. Children inherit it; closing the job
// terminates the complete tree, including when Runquor exits unexpectedly.
pub(crate) struct Job(isize);
pub(crate) struct Lease(isize);
impl Lease {
    pub(crate) fn acquire(path: &str, scope: &str) -> Result<Self, String> {
        let path = std::fs::canonicalize(path)
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .to_lowercase();
        let hash = format!("{path}:{scope}")
            .bytes()
            .fold(14695981039346656037u64, |hash, byte| {
                (hash ^ byte as u64).wrapping_mul(1099511628211)
            });
        let name: Vec<u16> = format!("Local\\Runquor.Project.{hash:x}")
            .encode_utf16()
            .chain(Some(0))
            .collect();
        unsafe {
            let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if handle.is_null() {
                return Err(std::io::Error::last_os_error().to_string());
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                CloseHandle(handle);
                return Err(
                    "Este projeto já está em execução em outra janela do Runquor ou VS Code."
                        .into(),
                );
            }
            Ok(Self(handle as isize))
        }
    }
}
impl Drop for Lease {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0 as HANDLE);
        }
    }
}
pub fn project_busy(path: &str, scope: &str) -> bool {
    std::path::Path::new(path).is_dir() && Lease::acquire(path, scope).is_err()
}
impl Job {
    pub(crate) fn terminate(&self) -> Result<(), String> {
        unsafe {
            if TerminateJobObject(self.0 as HANDLE, 1) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
            loop {
                let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = std::mem::zeroed();
                if QueryInformationJobObject(
                    self.0 as HANDLE,
                    JobObjectBasicAccountingInformation,
                    &mut info as *mut _ as *mut _,
                    std::mem::size_of_val(&info) as u32,
                    std::ptr::null_mut(),
                ) == 0
                {
                    return Err(std::io::Error::last_os_error().to_string());
                }
                if info.ActiveProcesses == 0 {
                    break;
                }
                if std::time::Instant::now() >= deadline {
                    return Err(
                        "Aguardando o encerramento dos processos filhos. Tente novamente.".into(),
                    );
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        }
        Ok(())
    }
    pub(crate) fn new() -> Result<Self, String> {
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err(std::io::Error::last_os_error().to_string());
            }
            let job = Self(handle as isize);
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if SetInformationJobObject(
                handle,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of_val(&info) as u32,
            ) == 0
            {
                return Err(std::io::Error::last_os_error().to_string());
            }
            Ok(job)
        }
    }
    pub(crate) fn attach(&self, child: &Child) -> Result<(), String> {
        unsafe {
            if AssignProcessToJobObject(self.0 as HANDLE, child.as_raw_handle() as HANDLE) == 0 {
                return Err(std::io::Error::last_os_error().to_string());
            }
        }
        Ok(())
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0 as HANDLE);
        }
    }
}

pub(crate) fn resume(pid: u32) -> Result<(), String> {
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(std::io::Error::last_os_error().to_string());
        }
        let mut entry: THREADENTRY32 = std::mem::zeroed();
        entry.dwSize = std::mem::size_of_val(&entry) as u32;
        let mut found = Thread32First(snapshot, &mut entry) != 0;
        let mut result = Err("Não foi possível iniciar a thread do projeto.".into());
        while found {
            if entry.th32OwnerProcessID == pid {
                let handle = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                if !handle.is_null() {
                    result = if ResumeThread(handle) == u32::MAX {
                        Err(std::io::Error::last_os_error().to_string())
                    } else {
                        Ok(())
                    };
                    CloseHandle(handle);
                }
                break;
            }
            found = Thread32Next(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        result
    }
}

fn capture(
    reader: impl Read + Send + 'static,
    stream: &'static str,
    logs: Arc<Mutex<LogBuffer>>,
) -> thread::JoinHandle<()> {
    thread::spawn(move || {
        let mut reader = BufReader::new(reader);
        let mut chunk = [0; 4096];
        let mut pending = Vec::new();
        loop {
            match reader.read(&mut chunk) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    for byte in &chunk[..n] {
                        if *byte == b'\n' || *byte == b'\r' || pending.len() >= 8192 {
                            if !pending.is_empty() {
                                logs.lock()
                                    .unwrap()
                                    .push(stream, String::from_utf8_lossy(&pending).into_owned());
                                pending.clear();
                            }
                            if *byte != b'\n' && *byte != b'\r' {
                                pending.push(*byte);
                            }
                        } else {
                            pending.push(*byte);
                        }
                    }
                }
            }
        }
        if !pending.is_empty() {
            logs.lock()
                .unwrap()
                .push(stream, String::from_utf8_lossy(&pending).into_owned());
        }
    })
}

pub struct Run {
    task_lease: Option<Lease>,
    child: Child,
    job: Option<Job>,
    lease: Option<Lease>,
    readers: Vec<thread::JoinHandle<()>>,
    pub started_at: u64,
    pub exit_code: Option<i32>,
    pub running: bool,
}
impl Run {
    #[cfg(test)]
    pub fn start(path: &str, command: &str, logs: Arc<Mutex<LogBuffer>>) -> Result<Self, String> {
        Self::start_scoped(path, command, logs, command)
    }
    pub fn start_scoped(
        path: &str,
        command: &str,
        logs: Arc<Mutex<LogBuffer>>,
        scope: &str,
    ) -> Result<Self, String> {
        let lease = Lease::acquire(path, scope)?;
        let task_lease = if ["maintenance", "reload", "tests"].contains(&scope) {
            Some(Lease::acquire(path, "build-task")?)
        } else {
            None
        };
        let job = Job::new()?;
        // Suspend before attaching so no child can escape the job during startup.
        let mut child = Command::new("cmd.exe")
            .args(["/D", "/S", "/C"])
            .raw_arg(format!("\"{command}\""))
            .current_dir(path)
            .env("NO_COLOR", "1")
            .env("TERM", "dumb")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
            .spawn()
            .map_err(|e| e.to_string())?;
        if let Err(error) = job.attach(&child).and_then(|_| resume(child.id())) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(error);
        }
        let readers = vec![
            capture(child.stdout.take().unwrap(), "stdout", logs.clone()),
            capture(child.stderr.take().unwrap(), "stderr", logs.clone()),
        ];
        logs.lock().unwrap().push(
            "system",
            format!("Iniciado · PID {} · {}", child.id(), command),
        );
        Ok(Self {
            task_lease,
            child,
            job: Some(job),
            lease: Some(lease),
            readers,
            started_at: now(),
            exit_code: None,
            running: true,
        })
    }
    pub fn pid(&self) -> u32 {
        self.child.id()
    }
    pub fn refresh(&mut self, logs: &Arc<Mutex<LogBuffer>>) -> Result<(), String> {
        if self.running {
            if let Some(status) = self.child.try_wait().map_err(|e| e.to_string())? {
                self.exit_code = status.code();
                self.finish();
                logs.lock().unwrap().push(
                    if status.success() { "system" } else { "stderr" },
                    format!(
                        "Processo finalizado · código {}",
                        status.code().unwrap_or(-1)
                    ),
                );
            }
        }
        Ok(())
    }
    fn finish(&mut self) {
        self.job.take();
        for reader in self.readers.drain(..) {
            let _ = reader.join();
        }
        self.running = false;
        self.task_lease.take();
        self.lease.take();
    }
    pub fn stop(&mut self, logs: &Arc<Mutex<LogBuffer>>) -> Result<(), String> {
        if self.running {
            if let Some(job) = &self.job {
                job.terminate()?;
            }
            self.job.take();
            self.child.wait().map_err(|e| e.to_string())?;
            self.finish();
            self.exit_code = None;
            logs.lock()
                .unwrap()
                .push("system", "Execução encerrada pelo usuário.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ignored_errors_keep_text_and_downgrade_the_whole_trace() {
        let mut logs = LogBuffer::default();
        logs.set_error_filter("  EXPECTED timeout  ");
        logs.push(
            "stdout",
            "\u{1b}[31m2026-12-29T12:00:00 ERROR Expected Timeout\u{1b}[0m".into(),
        );
        logs.push("stderr", "    at example.Api.call(Api.kt:1)".into());
        assert!(logs
            .after(0)
            .iter()
            .all(|line| line.is_ignored_error && !line.is_error && !line.is_warning));
        assert_eq!(logs.activity("app").error_count, 0);
        assert_eq!(logs.activity("app").ignored_error_count, 2);
        assert!(logs.latest_error_since(0).is_none());
        assert!(logs.after(0)[0].text.contains("Expected Timeout"));
        logs.push(
            "stderr",
            "2026-12-29T12:00:01 WARN Expected Timeout warning only".into(),
        );
        assert!(!logs.after(2)[0].is_ignored_error);
        assert!(logs.after(2)[0].is_warning);
        logs.push(
            "stderr",
            "2026-12-29T12:00:02 ERROR Unrelated failure".into(),
        );
        logs.push("stdout", "2026-12-29T12:00:03 INFO Healthy".into());
        assert!(logs
            .latest_error_since(0)
            .unwrap()
            .1
            .contains("Unrelated failure"));
        assert_eq!(logs.activity("app").error_count, 1);
    }
    #[test]
    fn a_match_in_a_cause_reclassifies_earlier_lines_and_history_can_be_restored() {
        let mut logs = LogBuffer::default();
        logs.set_error_filter("known cause");
        logs.push("stderr", "2026-12-29T12:00:00 ERROR Database failed".into());
        assert!(
            logs.latest_error_since(0).is_none(),
            "Incomplete error block should wait for its cause"
        );
        logs.push(
            "stderr",
            "    at example.Database.connect(Database.kt:8)".into(),
        );
        let revision = logs.classification_revision();
        logs.push(
            "stderr",
            "Caused by: java.io.IOException: KNOWN CAUSE".into(),
        );
        assert!(logs.classification_revision() > revision);
        assert!(logs
            .after(0)
            .iter()
            .all(|line| line.is_ignored_error && !line.is_error));
        assert_eq!(logs.activity("app").error_count, 0);
        assert!(logs.latest_error_since(0).is_none());
        logs.reset_activity();
        logs.push("stderr", "2026-12-29T12:01:00 ERROR Genuine failure".into());
        assert_eq!(logs.activity("app").error_count, 1);
        logs.set_error_filter("genuine");
        assert_eq!(logs.activity("app").error_count, 0);
        assert_eq!(logs.activity("app").ignored_error_count, 1);
        logs.set_error_filter("");
        assert_eq!(logs.activity("app").error_count, 1);
        assert_eq!(logs.activity("app").ignored_error_count, 0);
        assert!(logs.after(0).iter().all(|line| !line.is_ignored_error));
    }
    #[test]
    fn captures_output_and_exit_code() {
        let logs = Arc::new(Mutex::new(LogBuffer::default()));
        let mut run = Run::start(
            ".",
            "echo runquor-fixture & echo fixture-error 1>&2 & exit /b 7",
            logs.clone(),
        )
        .unwrap();
        for _ in 0..100 {
            run.refresh(&logs).unwrap();
            if !run.running {
                break;
            }
            thread::sleep(std::time::Duration::from_millis(30));
        }
        assert!(!run.running);
        assert_eq!(run.exit_code, Some(7));
        let lines = logs.lock().unwrap().after(0);
        assert!(lines
            .iter()
            .any(|l| l.stream == "stdout" && l.text.contains("runquor-fixture")));
        assert!(lines
            .iter()
            .any(|l| l.stream == "stderr" && l.text.contains("fixture-error")));
    }
    #[test]
    fn stops_its_own_process_tree() {
        let logs = Arc::new(Mutex::new(LogBuffer::default()));
        let mut run = Run::start(".", "ping -t 127.0.0.1", logs.clone()).unwrap();
        thread::sleep(std::time::Duration::from_millis(200));
        run.stop(&logs).unwrap();
        assert!(!run.running);
        assert!(run.child.try_wait().unwrap().is_some());
    }
    #[test]
    fn preserves_quotes_in_windows_commands() {
        let logs = Arc::new(Mutex::new(LogBuffer::default()));
        let mut run = Run::start(
            ".",
            r#"if "a b"=="a b" (echo quoted-ok) else (exit /b 9)"#,
            logs.clone(),
        )
        .unwrap();
        for _ in 0..100 {
            run.refresh(&logs).unwrap();
            if !run.running {
                break;
            }
            thread::sleep(std::time::Duration::from_millis(30));
        }
        assert_eq!(run.exit_code, Some(0));
        assert!(logs
            .lock()
            .unwrap()
            .after(0)
            .iter()
            .any(|l| l.text.contains("quoted-ok")));
    }
    #[test]
    fn resetting_activity_keeps_console_history_and_discards_old_graph_errors() {
        let mut logs = LogBuffer::default();
        logs.push("stderr", "ERROR old run".into());
        for _ in 0..70 {
            logs.push("stdout", "old output".into());
        }
        let previous_generation = logs.activity("app").generation;
        logs.reset_activity();
        let reset = logs.activity("app");
        assert_ne!(reset.generation, previous_generation);
        assert_eq!(reset.total_lines, 0);
        assert_eq!(reset.error_count, 0);
        assert!(reset.points.is_empty());
        assert_eq!(logs.after(0).len(), 71);
        logs.push("stdout", "new output".into());
        let current = logs.activity("app");
        assert_eq!(current.total_lines, 1);
        assert_eq!(current.error_count, 0);
        assert_eq!(current.points.len(), 1);
        assert!(current.points[0].order > current.generation);
        assert_eq!(logs.after(71)[0].text, "new output");
        logs.reset_activity();
        logs.push("stderr", "ERROR new run".into());
        assert_eq!(logs.activity("app").error_count, 1);
    }
    #[test]
    fn logs_are_bounded_and_incremental() {
        let mut logs = LogBuffer::default();
        for i in 0..3000 {
            logs.push("stdout", i.to_string());
        }
        assert_eq!(logs.after(0).len(), 2000);
        assert_eq!(logs.after(2998).len(), 2);
    }
    #[test]
    fn activity_preserves_error_totals_and_line_order_after_truncation() {
        let mut logs = LogBuffer::default();
        logs.push("stdout", "ERROR first line".into());
        for _ in 0..3000 {
            logs.push("stderr", "INFO normal Java output".into());
        }
        let activity = logs.activity("app");
        assert_eq!(activity.total_lines, 3001);
        assert_eq!(activity.error_count, 1);
        assert_eq!(activity.points.len(), 48);
        assert_eq!(activity.points[0].time, logs.after(3000)[0].time);
        assert!(activity
            .points
            .iter()
            .all(|p| !p.is_error && p.channel == "app"));
        assert!(activity.points.windows(2).all(|p| p[0].order > p[1].order));
        let mut maintenance = LogBuffer::default();
        maintenance.push("stdout", "ERROR maintenance failed".into());
        assert!(maintenance.activity("maintenance").points[0].order > activity.points[0].order);
    }
}
