#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
mod engine;
mod git;
mod metadata;
mod notifications;
mod process;
mod project_url;
mod readiness;
mod reload;
mod severity;
use engine::{Project, ProjectView, Store};
use process::LogLine;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::Manager;

#[derive(Default)]
struct Closing(AtomicBool);
#[tauri::command]
fn open_project_url(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::open_project_url(&store, id)
}
fn confirm_close(app: &tauri::AppHandle) -> bool {
    let names = app.state::<Store>().active_project_names();
    if names.is_empty() {
        return true;
    }
    if app.state::<Closing>().0.swap(true, Ordering::SeqCst) {
        return false;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let answer = rfd::MessageDialog::new()
            .set_title("Fechar Runquor?")
            .set_description(format!(
                "Encerrar todas as aplicações e tarefas em execução?\n\n{}",
                names.join("\n")
            ))
            .set_level(rfd::MessageLevel::Warning)
            .set_buttons(rfd::MessageButtons::OkCancel)
            .show();
        if answer == rfd::MessageDialogResult::Ok {
            app.state::<Store>().stop_all();
            app.exit(0);
        } else {
            app.state::<Closing>().0.store(false, Ordering::SeqCst);
        }
    });
    false
}

#[tauri::command]
async fn choose_folder() -> Result<Option<Project>, String> {
    Ok(rfd::AsyncFileDialog::new()
        .set_title("Escolha a pasta do projeto")
        .pick_folder()
        .await
        .map(|f| engine::detect(f.path())))
}
#[tauri::command]
fn list_projects(store: tauri::State<Store>) -> Result<Vec<ProjectView>, String> {
    engine::list_projects(&store)
}
#[tauri::command]
fn save_project(store: tauri::State<Store>, project: Project) -> Result<(), String> {
    engine::save_project(&store, project)
}
#[tauri::command]
fn set_notifications(store: tauri::State<Store>, id: String, enabled: bool) -> Result<(), String> {
    store.set_notifications(id, enabled)
}
#[tauri::command]
fn set_error_filter(
    store: tauri::State<Store>,
    id: String,
    substring: String,
) -> Result<(), String> {
    store.set_error_filter(id, substring)
}
#[tauri::command]
fn git_prepare(store: tauri::State<Store>, ids: Vec<String>) -> Result<String, String> {
    store.git_prepare(ids)
}
#[tauri::command]
fn git_status(store: tauri::State<Store>, id: String) -> Result<git::View, String> {
    store.git_service().status(&id)
}
#[tauri::command]
fn git_execute(
    store: tauri::State<Store>,
    id: String,
    action: String,
    message: String,
    push: bool,
    requests: Vec<git::Request>,
) -> Result<(), String> {
    store
        .git_service()
        .execute(&id, &action, message, push, requests)
}
#[tauri::command]
async fn git_diff(
    store: tauri::State<'_, Store>,
    id: String,
    repo_id: String,
    file_id: String,
) -> Result<String, String> {
    let service = store.git_service();
    tauri::async_runtime::spawn_blocking(move || service.diff(&id, &repo_id, &file_id))
        .await
        .map_err(|e| e.to_string())?
}
#[tauri::command]
fn git_cancel(store: tauri::State<Store>, id: String) -> Result<(), String> {
    store.git_service().cancel(&id)
}
#[tauri::command]
fn git_forget(store: tauri::State<Store>, id: String) -> Result<(), String> {
    store.git_service().forget(&id)
}
#[tauri::command]
fn remove_project(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::remove_project(&store, id)
}
#[tauri::command]
fn start_project(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::start_project(&store, id)
}
#[tauri::command]
fn stop_project(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::stop_project(&store, id)
}
#[tauri::command]
fn restart_project(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::restart_project(&store, id)
}
#[tauri::command]
fn read_logs(
    store: tauri::State<Store>,
    id: String,
    after: u64,
    channel: Option<String>,
) -> Result<Vec<LogLine>, String> {
    engine::read_logs(&store, id, after, channel)
}
#[tauri::command]
fn move_projects(
    store: tauri::State<Store>,
    ids: Vec<String>,
    group: String,
) -> Result<(), String> {
    engine::move_projects(&store, ids, group)
}
#[tauri::command]
fn list_groups(store: tauri::State<Store>) -> Result<Vec<String>, String> {
    engine::list_groups(&store)
}
#[tauri::command]
fn change_group(
    store: tauri::State<Store>,
    old_name: Option<String>,
    name: Option<String>,
) -> Result<(), String> {
    engine::change_group(&store, old_name, name)
}
#[tauri::command]
fn start_maintenance(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::start_maintenance(&store, id)
}
#[tauri::command]
fn start_tests(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::start_tests(&store, id)
}
#[tauri::command]
fn stop_tests(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::stop_tests(&store, id)
}
#[tauri::command]
fn stop_maintenance(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::stop_maintenance(&store, id)
}
#[tauri::command]
fn open_folder(store: tauri::State<Store>, id: String) -> Result<(), String> {
    engine::open_folder(&store, id)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(Store::open(dir.join("projects.json"))?);
            app.manage(Closing::default());
            let handle = app.handle().clone();
            let sender = notifications::worker(
                dir.join("notification-assets"),
                format!("{}.notifications", app.config().identifier),
                std::env::current_exe()?,
                String::new(),
            );
            std::thread::spawn(move || loop {
                let store = handle.state::<Store>();
                store.refresh_runs();
                for notice in store.notification_events() {
                    let _ = sender.try_send(notice);
                }
                std::thread::sleep(std::time::Duration::from_millis(250));
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if !confirm_close(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            choose_folder,
            list_projects,
            save_project,
            set_notifications,
            set_error_filter,
            git_prepare,
            git_status,
            git_execute,
            git_diff,
            git_cancel,
            git_forget,
            remove_project,
            start_project,
            stop_project,
            restart_project,
            read_logs,
            list_groups,
            move_projects,
            change_group,
            start_maintenance,
            start_tests,
            stop_tests,
            stop_maintenance,
            open_folder,
            open_project_url
        ])
        .build(tauri::generate_context!())
        .expect("Não foi possível iniciar o Runquor")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = &event {
                if !confirm_close(app) {
                    api.prevent_exit();
                }
            }
            if let tauri::RunEvent::Exit = event {
                if let Some(store) = app.try_state::<Store>() {
                    store.stop_all();
                }
            }
        });
}
