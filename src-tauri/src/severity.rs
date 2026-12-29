pub fn is_error(stream: &str, text: &str) -> bool {
    let lower = crate::readiness::strip_ansi(text).to_lowercase();
    if ["0 errors", "no errors", "errors: 0", "0 error(s)"]
        .iter()
        .any(|s| lower.contains(s))
    {
        return false;
    }
    if lower.contains("build failed")
        || lower.contains("build failure")
        || lower.contains("application run failed")
    {
        return true;
    }
    for word in lower
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .take(40)
    {
        match word {
            "error" | "fatal" | "critical" => return true,
            "info" | "warn" | "warning" | "debug" | "trace" => return false,
            _ => (),
        }
    }
    if lower.contains("traceback (most recent call last)")
        || lower.trim_start().starts_with("caused by:")
        || lower.split_whitespace().any(|word| {
            word.trim_end_matches([':', ')', ','])
                .ends_with("exception")
        })
    {
        return true;
    }
    stream == "stderr"
}

pub fn is_warning(text: &str) -> bool {
    let lower = crate::readiness::strip_ansi(text).to_lowercase();
    for word in lower
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .take(40)
    {
        match word {
            "warn" | "warning" => return true,
            "info" | "debug" | "trace" | "error" | "fatal" | "critical" => return false,
            _ => (),
        }
    }
    false
}

pub fn continuation(text: &str) -> bool {
    let text = crate::readiness::strip_ansi(text);
    let clean = text.trim_start();
    let bytes = clean.as_bytes();
    if bytes.len() >= 19
        && bytes[..4].iter().all(u8::is_ascii_digit)
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[13] == b':'
    {
        return false;
    }
    if text.starts_with(char::is_whitespace) && !clean.is_empty() {
        return true;
    }
    if ["Caused by:", "Suppressed:", "... "]
        .iter()
        .any(|prefix| clean.starts_with(prefix))
    {
        return true;
    }
    let name = clean.split(':').next().unwrap_or_default();
    !name.contains(char::is_whitespace) && (name.ends_with("Exception") || name.ends_with("Error"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recognizes_levels_and_failures() {
        assert!(!is_warning("\u{1b}[33m2026 INFO server ready\u{1b}[0m"));
        assert!(!is_warning("2026 INFO no WARN received"));
        assert!(is_warning("2026 WARN retrying"));
        assert!(is_warning("WARNING: deprecated option"));
        assert!(!is_warning("2026 ERROR warn handler failed"));
        assert!(!is_error(
            "stderr",
            "2026 INFO server handled error response"
        ));
        assert!(!is_error(
            "stderr",
            "{\"level\":\"warn\",\"message\":\"retry\"}"
        ));
        assert!(!is_error(
            "stdout",
            "Found 0 errors. Watching for file changes."
        ));
        assert!(is_error("stdout", "2026 ERROR application failed"));
        assert!(is_error("stdout", "[INFO] BUILD FAILURE"));
        assert!(is_error(
            "stdout",
            "java.lang.IllegalStateException: failed"
        ));
        assert!(is_error("stderr", "fixture failed"));
        assert!(is_error("stdout", "\u{1b}[31mERROR\u{1b}[0m failed"));
        assert!(!is_error("stderr", "\u{1b}[32mINFO\u{1b}[0m startup"));
    }
}
