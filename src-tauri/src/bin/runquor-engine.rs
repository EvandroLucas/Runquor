#[path = "../engine.rs"]
mod engine;
#[path = "../git.rs"]
mod git;
#[path = "../metadata.rs"]
mod metadata;
#[path = "../notifications.rs"]
mod notifications;
#[path = "../owner.rs"]
mod owner;
#[path = "../process.rs"]
mod process;
#[path = "../project_url.rs"]
mod project_url;
#[path = "../readiness.rs"]
mod readiness;
#[path = "../reload.rs"]
mod reload;
#[path = "../severity.rs"]
mod severity;
use serde::Deserialize;
use std::io::{self, BufRead, Write};
#[derive(Deserialize)]
struct Request {
    id: u64,
    command: String,
    #[serde(default)]
    args: serde_json::Value,
}
fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
fn run() -> Result<(), String> {
    let path = std::env::args()
        .nth(1)
        .ok_or("Informe o arquivo de cadastros.")?;
    let store = std::sync::Arc::new(engine::Store::open(path.into())?);
    let owner = std::env::args()
        .nth(2)
        .map(|pid| {
            pid.parse::<u32>()
                .map_err(|e| e.to_string())
                .and_then(owner::Owner::open)
        })
        .transpose()?;
    let stopping = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let monitor_store = store.clone();
    let monitor_stop = stopping.clone();
    let target = std::env::args()
        .nth(3)
        .map(std::path::PathBuf::from)
        .unwrap_or(std::env::current_exe().map_err(|e| e.to_string())?);
    let sender = notifications::worker(
        store.notification_directory(),
        "com.runquor.vscode.notifications".into(),
        target,
        "--reuse-window".into(),
    );
    let monitor = std::thread::spawn(move || {
        while !monitor_stop.load(std::sync::atomic::Ordering::Relaxed) {
            if owner.as_ref().is_some_and(|owner| owner.exited()) {
                monitor_store.stop_all();
                std::process::exit(0);
            }
            monitor_store.refresh_runs();
            for notice in monitor_store.notification_events() {
                let _ = sender.try_send(notice);
            }
            std::thread::sleep(std::time::Duration::from_millis(250));
        }
    });
    let mut stdout = io::stdout().lock();
    for line in io::stdin().lock().lines() {
        let line = line.map_err(|e| e.to_string())?;
        let request: Request = match serde_json::from_str(&line) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("Solicitação inválida: {e}");
                continue;
            }
        };
        let result = store.dispatch(&request.command, request.args);
        let response = match result {
            Ok(value) => serde_json::json!({"id":request.id,"result":value}),
            Err(error) => serde_json::json!({"id":request.id,"error":error}),
        };
        writeln!(stdout, "{response}").map_err(|e| e.to_string())?;
        stdout.flush().map_err(|e| e.to_string())?;
        if request.command == "shutdown" {
            break;
        }
    }
    store.stop_all();
    stopping.store(true, std::sync::atomic::Ordering::Relaxed);
    let _ = monitor.join();
    Ok(())
}
