use url::Url;

#[derive(Default)]
pub struct Discovery {
    pub url: Option<String>,
    priority: u8,
}
pub fn valid(value: &str) -> Option<String> {
    let mut url = Url::parse(value).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port() == Some(0)
    {
        return None;
    }
    if matches!(url.host_str(), Some("0.0.0.0" | "[::]")) {
        url.set_host(Some("localhost")).ok()?;
    }
    Some(url.to_string())
}
impl Discovery {
    pub fn observe(&mut self, text: &str) {
        let lower = text.to_ascii_lowercase();
        let explicit = [
            "local:",
            "network:",
            "listening",
            "running at",
            "server started",
            "server running",
            "url:",
            "address:",
        ]
        .iter()
        .any(|s| lower.contains(s));
        let mut offset = 0;
        while let Some(index) = lower[offset..]
            .find("http://")
            .into_iter()
            .chain(lower[offset..].find("https://"))
            .min()
        {
            let start = offset + index;
            let rest = &text[start..];
            let end = rest
                .find(|c: char| c.is_whitespace() || matches!(c, '\'' | '"' | '<' | '>' | '`'))
                .unwrap_or(rest.len());
            let candidate = rest[..end].trim_end_matches([',', ';', ')', '.']);
            if let Some(candidate) = valid(candidate) {
                let parsed = Url::parse(&candidate).unwrap();
                let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
                if explicit || local || text.trim().trim_matches(['(', ')']) == candidate {
                    let priority = if lower.contains("local:") {
                        100
                    } else if explicit && local {
                        90
                    } else if local {
                        70
                    } else {
                        50
                    };
                    self.accept(candidate, priority);
                }
            }
            offset = start + end.max(1);
            if offset >= text.len() {
                break;
            }
        }
        if !["tomcat", "netty", "undertow", "jetty"]
            .iter()
            .any(|s| lower.contains(s))
        {
            return;
        }
        let Some(index) = lower.find("started on port") else {
            return;
        };
        let rest = &text[index + "started on port".len()..];
        let Some(start) = rest.find(|c: char| c.is_ascii_digit()) else {
            return;
        };
        let digits = &rest[start..];
        let end = digits
            .find(|c: char| !c.is_ascii_digit())
            .unwrap_or(digits.len());
        let Ok(port) = digits[..end].parse::<u16>() else {
            return;
        };
        if port == 0 {
            return;
        }
        let protocol = if digits[end..].trim_start().starts_with("(https)") {
            "https"
        } else {
            "http"
        };
        let context = ["context path", "context-path"]
            .iter()
            .find_map(|label| {
                lower.find(label).and_then(|index| {
                    let tail = text[index + label.len()..].trim_start_matches([' ', ':', '=']);
                    let quote = tail.chars().next()?;
                    if !matches!(quote, '\'' | '"') {
                        return None;
                    }
                    tail[1..].find(quote).map(|end| &tail[1..1 + end])
                })
            })
            .unwrap_or("");
        if let Some(value) = valid(&format!(
            "{protocol}://localhost:{port}/{}",
            context.trim_start_matches('/')
        )) {
            self.accept(value, 85);
        }
    }
    fn accept(&mut self, url: String, priority: u8) {
        if priority >= self.priority {
            self.url = Some(url);
            self.priority = priority;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_vue_local_address_and_keeps_base_path() {
        let mut state = Discovery::default();
        state.observe("Network: http://192.168.0.20:5173/");
        state.observe("➜ Local: http://localhost:5174/my-app/");
        state.observe("Network: http://192.168.0.20:5174/");
        assert_eq!(state.url.as_deref(), Some("http://localhost:5174/my-app/"));
        state.observe("Local: https://localhost:5175/");
        assert_eq!(state.url.as_deref(), Some("https://localhost:5175/"));
    }
    #[test]
    fn spring_bound_port_context_and_tls_without_guessing_default_ports() {
        for (line, expected) in [
            (
                "Tomcat started on port 8085 (http) with context path '/api'",
                "http://localhost:8085/api",
            ),
            (
                "Tomcat started on port(s): 8443 (https) with context path ''",
                "https://localhost:8443/",
            ),
            (
                "Netty started on port 9000 (http)",
                "http://localhost:9000/",
            ),
            (
                "Undertow started on port 8001 (http) with context-path '/v1'",
                "http://localhost:8001/v1",
            ),
        ] {
            let mut state = Discovery::default();
            state.observe(line);
            assert_eq!(state.url.as_deref(), Some(expected));
        }
        let mut state = Discovery::default();
        state.observe("Tomcat initialized with port 8080 (http)");
        state.observe("Read https://spring.io/docs for details");
        assert!(state.url.is_none());
    }
    #[test]
    fn validates_links_and_normalizes_listen_addresses() {
        for value in [
            "javascript:alert(1)",
            "file:///C:/test",
            "http://name:secret@localhost:8080/",
            "http://localhost:99999/",
            "http://localhost:0/",
        ] {
            assert!(valid(value).is_none());
        }
        let mut state = Discovery::default();
        state.observe("Listening on http://0.0.0.0:3000/app");
        assert_eq!(state.url.as_deref(), Some("http://localhost:3000/app"));
        state = Discovery::default();
        state.observe("Listening on http://[::]:3001/");
        assert_eq!(state.url.as_deref(), Some("http://localhost:3001/"));
        assert_eq!(
            valid("https://[::1]:8443/"),
            Some("https://[::1]:8443/".into())
        );
    }
}
