use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use windows::{
    core::{Interface, GUID, HSTRING},
    Data::Xml::Dom::XmlDocument,
    Win32::{
        Foundation::PROPERTYKEY,
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, IPersistFile,
            StructuredStorage::PROPVARIANT, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED,
        },
        UI::Shell::{IShellLinkW, PropertiesSystem::IPropertyStore, ShellLink},
    },
    UI::Notifications::{ToastNotification, ToastNotificationManager},
};

#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    Ready,
    Error,
}
#[derive(Clone, Debug)]
pub struct Notice {
    pub name: String,
    pub kind: Kind,
    pub detail: String,
}
pub struct Snapshot {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub generation: u64,
    pub ready_at: Option<u64>,
    pub error: Option<(u64, String)>,
}
#[derive(Default)]
struct Seen {
    generation: u64,
    ready_at: Option<u64>,
    error_order: u64,
    last_error_at: Option<u64>,
}
#[derive(Default)]
pub struct Tracker {
    seen: HashMap<String, Seen>,
}
impl Tracker {
    pub fn prime(&mut self, s: &Snapshot) {
        self.seen.insert(
            s.id.clone(),
            Seen {
                generation: s.generation,
                ready_at: s.ready_at,
                error_order: s.error.as_ref().map_or(0, |e| e.0),
                last_error_at: None,
            },
        );
    }
    pub fn poll(&mut self, s: Snapshot, now: u64) -> Vec<Notice> {
        let previous = self.seen.entry(s.id).or_default();
        if previous.generation != s.generation {
            *previous = Seen {
                generation: s.generation,
                ..Seen::default()
            };
        }
        let mut notices = vec![];
        if s.enabled {
            if s.ready_at.is_some() && s.ready_at != previous.ready_at {
                notices.push(Notice {
                    name: s.name.clone(),
                    kind: Kind::Ready,
                    detail: "Aplicação pronta para uso.".into(),
                });
            }
            if let Some((order, text)) = &s.error {
                if *order > previous.error_order
                    && previous
                        .last_error_at
                        .is_none_or(|at| now.saturating_sub(at) >= 15_000)
                {
                    notices.push(Notice {
                        name: s.name.clone(),
                        kind: Kind::Error,
                        detail: crate::readiness::strip_ansi(text)
                            .chars()
                            .filter(|c| !c.is_control())
                            .take(220)
                            .collect(),
                    });
                    previous.last_error_at = Some(now);
                }
            }
        }
        previous.ready_at = s.ready_at;
        previous.error_order = previous.error_order.max(s.error.map_or(0, |e| e.0));
        notices
    }
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}
fn xml(notice: &Notice, icon: &Path) -> String {
    let icon = url::Url::from_file_path(icon)
        .map(|url| url.to_string())
        .unwrap_or_else(|_| icon.to_string_lossy().into_owned());
    let label = if notice.kind == Kind::Ready {
        "Pronto"
    } else {
        "Erro"
    };
    format!("<toast><visual><binding template=\"ToastGeneric\"><image placement=\"appLogoOverride\" src=\"{}\" alt=\"{}\"/><text>{} · {}</text><text>{}</text></binding></visual><audio src=\"ms-winsoundevent:Notification.Default\" silent=\"false\"/></toast>", escape(&icon), label, escape(&notice.name), label, escape(&notice.detail))
}
pub struct WindowsToasts {
    directory: PathBuf,
    app_id: String,
}
impl WindowsToasts {
    pub fn new(
        directory: PathBuf,
        app_id: &str,
        target: &Path,
        arguments: &str,
    ) -> Result<Self, String> {
        let name = match app_id {
            "com.runquor.vscode.notifications" => "Runquor (VS Code)",
            "com.runquor.desktop.notifications" => "Runquor (desktop)",
            _ => app_id,
        };
        let shortcut = PathBuf::from(std::env::var_os("APPDATA").ok_or("APPDATA ausente")?)
            .join("Microsoft/Windows/Start Menu/Programs")
            .join(format!("{name}.lnk"));
        std::fs::create_dir_all(shortcut.parent().unwrap()).map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
        for (name, bytes) in [
            (
                "ready.png",
                include_bytes!("../icons/notification-ready.png").as_slice(),
            ),
            (
                "error.png",
                include_bytes!("../icons/notification-error.png").as_slice(),
            ),
            (
                "runquor.ico",
                include_bytes!("../icons/icon.ico").as_slice(),
            ),
        ] {
            std::fs::write(directory.join(name), bytes).map_err(|e| e.to_string())?;
        }
        // Registration runs on the notification worker, never on the UI thread.
        unsafe {
            CoInitializeEx(None, COINIT_APARTMENTTHREADED)
                .ok()
                .map_err(|e| e.to_string())?;
        }
        let registration = (|| -> windows::core::Result<()> {
            unsafe {
                let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
                link.SetPath(&HSTRING::from(target.as_os_str()))?;
                link.SetArguments(&HSTRING::from(arguments))?;
                link.SetDescription(&HSTRING::from("Notificações do Runquor"))?;
                link.SetIconLocation(&HSTRING::from(directory.join("runquor.ico").as_os_str()), 0)?;
                let store: IPropertyStore = link.cast()?;
                let key = PROPERTYKEY {
                    fmtid: GUID::from_u128(0x9f4c2855_9f79_4b39_a8d0_e1d42de1d5f3),
                    pid: 5,
                };
                store.SetValue(&key, &PROPVARIANT::from(app_id))?;
                store.Commit()?;
                let file: IPersistFile = link.cast()?;
                file.Save(&HSTRING::from(shortcut.as_os_str()), true)?;
            }
            Ok(())
        })();
        if let Err(error) = registration {
            unsafe { CoUninitialize() };
            return Err(error.to_string());
        }
        Ok(Self {
            directory,
            app_id: app_id.into(),
        })
    }
    pub fn show(&self, notice: &Notice) -> Result<(), String> {
        let icon = self.directory.join(if notice.kind == Kind::Ready {
            "ready.png"
        } else {
            "error.png"
        });
        let document = XmlDocument::new().map_err(|e| e.to_string())?;
        document
            .LoadXml(&HSTRING::from(xml(notice, &icon)))
            .map_err(|e| e.to_string())?;
        let toast =
            ToastNotification::CreateToastNotification(&document).map_err(|e| e.to_string())?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&self.app_id))
            .and_then(|notifier| notifier.Show(&toast))
            .map_err(|e| e.to_string())
    }
}
impl Drop for WindowsToasts {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

pub fn worker(
    directory: PathBuf,
    app_id: String,
    target: PathBuf,
    arguments: String,
) -> std::sync::mpsc::SyncSender<Notice> {
    let (sender, receiver) = std::sync::mpsc::sync_channel::<Notice>(64);
    std::thread::spawn(move || {
        let mut toasts = None;
        while let Ok(notice) = receiver.recv() {
            if toasts.is_none() {
                match WindowsToasts::new(directory.clone(), &app_id, &target, &arguments) {
                    Ok(service) => toasts = Some(service),
                    Err(error) => {
                        eprintln!("Notificações do Windows: {error}");
                        continue;
                    }
                }
            }
            if let Err(error) = toasts.as_ref().unwrap().show(&notice) {
                eprintln!("Notificação do Windows: {error}");
            }
        }
    });
    sender
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn readiness_and_error_toasts_request_windows_notification_sound() {
        for kind in [Kind::Ready, Kind::Error] {
            let document = xml(
                &Notice {
                    name: "API".into(),
                    kind,
                    detail: "Teste".into(),
                },
                Path::new("icon.png"),
            );
            assert!(document.contains(
                "<audio src=\"ms-winsoundevent:Notification.Default\" silent=\"false\"/>"
            ));
            assert!(!document.contains("silent=\"true\""));
        }
    }
    fn snapshot(enabled: bool, generation: u64, ready_at: Option<u64>, error: u64) -> Snapshot {
        Snapshot {
            id: "a".into(),
            name: "API".into(),
            enabled,
            generation,
            ready_at,
            error: (error > 0).then(|| (error, "ERROR failure".into())),
        }
    }
    #[test]
    fn notifications_follow_enablement_and_runtime_transitions() {
        let mut tracker = Tracker::default();
        assert!(tracker.poll(snapshot(false, 1, Some(10), 2), 20).is_empty());
        assert!(tracker.poll(snapshot(true, 1, Some(10), 2), 30).is_empty());
        assert_eq!(tracker.poll(snapshot(true, 2, Some(40), 3), 40).len(), 2);
        assert!(tracker.poll(snapshot(true, 2, Some(40), 3), 50).is_empty());
        assert!(tracker.poll(snapshot(true, 2, Some(40), 4), 60).is_empty());
        assert_eq!(
            tracker.poll(snapshot(true, 2, Some(40), 5), 16_000)[0].kind,
            Kind::Error
        );
        assert!(tracker.poll(snapshot(true, 2, None, 5), 16_001).is_empty());
        assert_eq!(
            tracker.poll(snapshot(true, 2, Some(17000), 5), 17000)[0].kind,
            Kind::Ready
        );
        assert!(tracker
            .poll(snapshot(true, 2, Some(17000), 0), 32000)
            .is_empty());
        assert!(
            tracker
                .poll(snapshot(true, 2, Some(17000), 4), 33000)
                .is_empty(),
            "Clearing a test console must not replay an older error from another channel"
        );
        tracker.prime(&snapshot(true, 3, Some(18000), 6));
        assert!(tracker
            .poll(snapshot(true, 3, Some(18000), 6), 18001)
            .is_empty());
        assert!(xml(
            &Notice {
                name: "<API>".into(),
                kind: Kind::Error,
                detail: "a & b".into()
            },
            Path::new("error.png")
        )
        .contains("&lt;API&gt;"));
    }
    #[test]
    #[ignore = "Shows two real Windows toasts with an isolated test identity"]
    fn windows_toasts_reach_notification_history() {
        let id = format!(
            "com.runquor.validation.notifications.{}",
            std::process::id()
        );
        let directory = std::env::temp_dir().join(&id);
        let shortcut = PathBuf::from(std::env::var_os("APPDATA").unwrap())
            .join("Microsoft/Windows/Start Menu/Programs")
            .join(format!("{id}.lnk"));
        let run = || -> Result<(), String> {
            let service = WindowsToasts::new(
                directory.clone(),
                &id,
                &std::env::current_exe().unwrap(),
                "",
            )?;
            for kind in [Kind::Ready, Kind::Error] {
                service.show(&Notice {
                    name: "Teste Runquor".into(),
                    detail: "Validação de notificação nativa do Windows.".into(),
                    kind,
                })?;
            }
            let history = ToastNotificationManager::History().map_err(|e| e.to_string())?;
            for _ in 0..40 {
                let items = history
                    .GetHistoryWithId(&HSTRING::from(&id))
                    .map_err(|e| e.to_string())?;
                if items.Size().map_err(|e| e.to_string())? >= 2 {
                    let documents: Vec<_> = (0..items.Size().unwrap())
                        .map(|i| {
                            items
                                .GetAt(i)
                                .unwrap()
                                .Content()
                                .unwrap()
                                .GetXml()
                                .unwrap()
                                .to_string()
                        })
                        .collect();
                    assert!(documents
                        .iter()
                        .any(|xml| xml.contains("ready.png") && xml.contains("Pronto")));
                    assert!(documents
                        .iter()
                        .any(|xml| xml.contains("error.png") && xml.contains("Erro")));
                    assert!(documents
                        .iter()
                        .all(|xml| xml.contains("ms-winsoundevent:Notification.Default")
                            && xml.contains("silent=\"false\"")));
                    history
                        .ClearWithId(&HSTRING::from(&id))
                        .map_err(|e| e.to_string())?;
                    return Ok(());
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            Err("Windows não registrou os dois toasts no histórico".into())
        };
        let result = run();
        let _ = std::fs::remove_file(shortcut);
        let _ = std::fs::remove_dir_all(directory);
        result.unwrap();
    }
}
