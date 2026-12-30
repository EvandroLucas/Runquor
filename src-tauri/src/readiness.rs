#[derive(Default)]
pub struct Readiness {
    kind: String,
    marker: String,
    pub ready_at: Option<u64>,
    pub endpoint: crate::project_url::Discovery,
}
impl Readiness {
    pub fn configure(&mut self, kind: &str, marker: &str) {
        self.kind = kind.into();
        self.marker = marker.into();
        self.ready_at = None;
        self.endpoint = crate::project_url::Discovery::default();
    }
    pub fn observe(&mut self, text: &str) {
        let text = strip_ansi(text);
        if matches!(self.kind.as_str(), "Java" | "Kotlin")
            && text.contains("Starting ")
            && text.contains(" using Java ")
        {
            self.endpoint = crate::project_url::Discovery::default();
        }
        self.endpoint.observe(&text);
        if self.ready_at.is_some()
            && !(matches!(self.kind.as_str(), "Java" | "Kotlin") && text.contains("Starting"))
        {
            return;
        }
        if matches!(self.kind.as_str(), "Java" | "Kotlin")
            && text.contains("Starting ")
            && text.contains(" using Java ")
        {
            self.ready_at = None;
        }
        if self.ready_at.is_some() {
            return;
        }
        let matched = if !self.marker.is_empty() {
            text.contains(&self.marker)
        } else {
            let lower = text.to_lowercase();
            text.contains("RUNQUOR_READY")
                || match self.kind.as_str() {
                    "Java" | "Kotlin" => {
                        text.contains("Started ")
                            && text.contains(" in ")
                            && text.contains(" seconds")
                            && (text.contains("process running for ")
                                || text.contains("JVM running for "))
                    }
                    "Vue" | "Node.js" => {
                        (lower.contains("vite v") && lower.contains("ready in"))
                            || lower.contains("app running at:")
                            || lower.contains("nitro server built")
                    }
                    _ => text.contains("RUNQUOR_READY"),
                }
        };
        if matched {
            self.ready_at = Some(crate::process::now());
        }
    }
}
pub(crate) fn strip_ansi(text: &str) -> String {
    let mut output = String::new();
    let mut escape = false;
    for c in text.chars() {
        if c == '\u{1b}' {
            escape = true;
            continue;
        }
        if escape {
            if c.is_ascii_alphabetic() {
                escape = false;
            }
            continue;
        }
        output.push(c);
    }
    output
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn url_detection_continues_after_readiness_and_resets_with_execution() {
        let mut state = Readiness::default();
        state.configure("Vue", "");
        state.observe("VITE v7.0.0 ready in 100 ms");
        state.observe("Local: http://localhost:5173/base/");
        assert_eq!(
            state.endpoint.url.as_deref(),
            Some("http://localhost:5173/base/")
        );
        state.configure("Kotlin", "");
        assert!(state.endpoint.url.is_none());
        state.observe("Tomcat started on port 8081 (http) with context path '/api'");
        state.observe("Started AppKt in 1.0 seconds (process running for 2.0)");
        assert_eq!(
            state.endpoint.url.as_deref(),
            Some("http://localhost:8081/api")
        );
        state.observe("Starting AppKt using Java 21 with PID 4");
        assert!(state.endpoint.url.is_none());
        assert!(state.ready_at.is_none());
    }
    #[test]
    fn waits_for_spring_completion_and_resets_between_runs() {
        let mut state = Readiness::default();
        state.configure("Kotlin", "");
        state.observe("Starting App using Java 21");
        state.observe("Tomcat started on port 8080");
        assert!(state.ready_at.is_none());
        state.observe("Started AppKt in 12.3 seconds (process running for 13.8)");
        assert!(state.ready_at.is_some());
        state.configure("Kotlin", "SERVICE_ACCEPTING_TRAFFIC");
        state.observe("Started AppKt in 12.3 seconds (process running for 13.8)");
        assert!(state.ready_at.is_none());
        state.observe("SERVICE_ACCEPTING_TRAFFIC");
        assert!(state.ready_at.is_some());
        state.observe("Starting AppKt using Java 21 with PID 42");
        assert!(state.ready_at.is_none());
        state.observe("Started AppKt in 1.1 seconds (process running for 20.0)");
        assert!(state.ready_at.is_none());
        state.observe("SERVICE_ACCEPTING_TRAFFIC");
        assert!(state.ready_at.is_some());
    }
    #[test]
    fn recognizes_vue_servers_without_treating_compilation_as_ready() {
        let mut state = Readiness::default();
        state.configure("Vue", "");
        state.observe("Starting development server...");
        assert!(state.ready_at.is_none());
        state.observe("\u{1b}[32mVITE v7.0.0\u{1b}[0m ready in 431 ms");
        assert!(state.ready_at.is_some());
        state.configure("Vue", "");
        state.observe("App running at:");
        assert!(state.ready_at.is_some());
        state.configure("Vue", "");
        state.observe("➜ Local: http://localhost:3000/");
        assert!(state.ready_at.is_none());
        state.observe("✔ Nuxt Nitro server built in 849 ms");
        assert!(state.ready_at.is_some());
    }
}
