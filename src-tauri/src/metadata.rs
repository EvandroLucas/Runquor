use std::{fs, path::Path};

pub fn test_command(path: &Path, kind: &str) -> String {
    if matches!(kind, "Java" | "Kotlin") {
        if path.join("build.gradle").exists() || path.join("build.gradle.kts").exists() {
            return format!(
                "{} test --no-daemon",
                if path.join("gradlew.bat").exists() {
                    ".\\gradlew.bat"
                } else {
                    "gradle"
                }
            );
        }
        if path.join("pom.xml").exists() {
            return format!(
                "{} test",
                if path.join("mvnw.cmd").exists() {
                    ".\\mvnw.cmd"
                } else {
                    "mvn"
                }
            );
        }
    }
    if matches!(kind, "Vue" | "Node.js") {
        let package = fs::read_to_string(path.join("package.json"))
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
        if let Some(package) = package {
            let manager = if path.join("pnpm-lock.yaml").exists() {
                "pnpm"
            } else if path.join("yarn.lock").exists() {
                "yarn"
            } else if path.join("bun.lock").exists() || path.join("bun.lockb").exists() {
                "bun"
            } else {
                "npm"
            };
            for name in ["test:unit", "test:run", "test"] {
                if let Some(script) = package["scripts"][name].as_str() {
                    let script = script.to_lowercase();
                    if script.trim().is_empty() || script.contains("no test specified") {
                        continue;
                    }
                    let extra = if script.contains("vitest")
                        && !script
                            .split_whitespace()
                            .any(|word| word == "run" || word == "--run")
                    {
                        "--run"
                    } else if script.contains("jest")
                        || script.contains("vue-cli-service test:unit")
                    {
                        "--watch=false --watchAll=false"
                    } else {
                        ""
                    };
                    return format!(
                        "{manager} run {name}{}",
                        if extra.is_empty() {
                            String::new()
                        } else if manager == "npm" {
                            format!(" -- {extra}")
                        } else {
                            format!(" {extra}")
                        }
                    );
                }
            }
        }
    }
    String::new()
}

pub fn maintenance_tools(path: &Path, kind: &str, command: &str) -> Vec<String> {
    let command = if command.is_empty() {
        maintenance(path, kind)
    } else {
        command.into()
    };
    let mut source = command.to_lowercase();
    if matches!(kind, "Vue" | "Node.js") {
        if let Ok(package) = fs::read_to_string(path.join("package.json")) {
            if let Ok(package) = serde_json::from_str::<serde_json::Value>(&package) {
                if let Some(scripts) = package["scripts"].as_object() {
                    let words: Vec<_> = command.split_whitespace().collect();
                    for (name, script) in scripts {
                        if words.contains(&name.as_str()) {
                            source.push_str(&script.as_str().unwrap_or_default().to_lowercase());
                        }
                    }
                }
            }
        }
    }
    [
        ("spotless", "Spotless Apply"),
        ("ktlint", "ktlint"),
        ("detekt", "Detekt (autocorreção)"),
        ("prettier", "Prettier"),
        ("eslint", "ESLint"),
        ("biome", "Biome"),
        ("dprint", "dprint"),
    ]
    .into_iter()
    .filter(|(needle, _)| source.contains(needle))
    .map(|(_, name)| name.to_string())
    .collect()
}

pub fn maintenance(path: &Path, kind: &str) -> String {
    if matches!(kind, "Vue" | "Node.js") {
        let package = fs::read_to_string(path.join("package.json"))
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());
        if let Some(package) = package {
            let manager = if path.join("pnpm-lock.yaml").exists() {
                "pnpm"
            } else if path.join("yarn.lock").exists() {
                "yarn"
            } else if path.join("bun.lock").exists() || path.join("bun.lockb").exists() {
                "bun"
            } else {
                "npm"
            };
            for script in ["format:write", "format:fix", "format", "lint:fix"] {
                if let Some(command) = package["scripts"][script].as_str() {
                    if !command.contains("--check") {
                        return format!("{manager} run {script}");
                    }
                }
            }
            if let Some(command) = package["scripts"]["lint"].as_str() {
                if command.contains("--fix") || command.contains("vue-cli-service lint") {
                    return format!("{manager} run lint");
                }
                if command.contains("eslint") {
                    return format!("{manager} run lint -- --fix");
                }
            }
        }
    } else if matches!(kind, "Java" | "Kotlin") {
        for name in ["build.gradle.kts", "build.gradle", "pom.xml"] {
            if fs::read_to_string(path.join(name))
                .unwrap_or_default()
                .to_lowercase()
                .contains("spotless")
            {
                return if name == "pom.xml" {
                    format!(
                        "{} spotless:apply",
                        if path.join("mvnw.cmd").exists() {
                            ".\\mvnw.cmd"
                        } else {
                            "mvn"
                        }
                    )
                } else {
                    format!(
                        "{} spotlessApply --no-daemon",
                        if path.join("gradlew.bat").exists() {
                            ".\\gradlew.bat"
                        } else {
                            "gradle"
                        }
                    )
                };
            }
        }
        if kind == "Kotlin" {
            let source = [
                "build.gradle.kts",
                "build.gradle",
                "gradle/libs.versions.toml",
            ]
            .iter()
            .map(|name| fs::read_to_string(path.join(name)).unwrap_or_default())
            .collect::<Vec<_>>()
            .join("\n")
            .to_lowercase();
            let ktlint =
                source.contains("org.jlleitschuh.gradle.ktlint") || source.contains("ktlintformat");
            let detekt =
                source.contains("io.gitlab.arturbosch.detekt") || source.contains("dev.detekt");
            if ktlint || detekt {
                let gradle = if path.join("gradlew.bat").exists() {
                    ".\\gradlew.bat"
                } else {
                    "gradle"
                };
                let tasks = match (ktlint, detekt) {
                    (true, true) => "ktlintFormat detekt --auto-correct",
                    (true, false) => "ktlintFormat",
                    _ => "detekt --auto-correct",
                };
                return format!("{gradle} {tasks} --no-daemon");
            }
        }
    }
    String::new()
}

pub fn branch(path: &Path) -> Option<String> {
    for ancestor in path.ancestors() {
        let git = ancestor.join(".git");
        let dir = if git.is_dir() {
            git
        } else if git.is_file() {
            let text = fs::read_to_string(git).ok()?;
            ancestor.join(text.trim().strip_prefix("gitdir:")?.trim())
        } else {
            continue;
        };
        let head = fs::read_to_string(dir.join("HEAD")).ok()?;
        let head = head.trim();
        return if let Some(branch) = head.strip_prefix("ref: refs/heads/") {
            Some(branch.into())
        } else if !head.is_empty() && head.chars().all(|c| c.is_ascii_hexdigit()) {
            Some(format!("detached @ {}", &head[..head.len().min(8)]))
        } else {
            None
        };
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn detects_jvm_and_vue_test_commands_without_watch_mode() {
        let root = std::env::temp_dir().join(format!(
            "runquor-test-detect-{}-{}",
            std::process::id(),
            crate::process::now()
        ));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("build.gradle.kts"), "plugins {}").unwrap();
        fs::write(root.join("gradlew.bat"), "").unwrap();
        assert_eq!(
            test_command(&root, "Kotlin"),
            ".\\gradlew.bat test --no-daemon"
        );
        fs::remove_file(root.join("build.gradle.kts")).unwrap();
        fs::write(root.join("pom.xml"), "<project/>").unwrap();
        fs::write(root.join("mvnw.cmd"), "").unwrap();
        assert_eq!(test_command(&root, "Java"), ".\\mvnw.cmd test");
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"test":"vitest"}}"#,
        )
        .unwrap();
        assert_eq!(test_command(&root, "Vue"), "npm run test -- --run");
        fs::write(root.join("pnpm-lock.yaml"), "").unwrap();
        assert_eq!(test_command(&root, "Vue"), "pnpm run test --run");
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"test:unit":"vitest run","test":"echo ignored"}}"#,
        )
        .unwrap();
        assert_eq!(test_command(&root, "Vue"), "pnpm run test:unit");
        fs::remove_file(root.join("pnpm-lock.yaml")).unwrap();
        fs::write(root.join("yarn.lock"), "").unwrap();
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"test":"jest --watch"}}"#,
        )
        .unwrap();
        assert_eq!(
            test_command(&root, "Vue"),
            "yarn run test --watch=false --watchAll=false"
        );
        fs::remove_file(root.join("yarn.lock")).unwrap();
        fs::write(root.join("bun.lock"), "").unwrap();
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"test":"vitest"}}"#,
        )
        .unwrap();
        assert_eq!(test_command(&root, "Vue"), "bun run test --run");
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"test":"echo \"Error: no test specified\" && exit 1"}}"#,
        )
        .unwrap();
        assert_eq!(test_command(&root, "Vue"), "");
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn branch_handles_nested_worktrees_and_detached_heads() {
        let root = std::env::temp_dir().join(format!("runquor-git-{}", crate::process::now()));
        let worktree = root.join("worktree");
        let git = root.join("metadata");
        fs::create_dir_all(worktree.join("nested")).unwrap();
        fs::create_dir_all(&git).unwrap();
        fs::write(worktree.join(".git"), "gitdir: ../metadata").unwrap();
        fs::write(git.join("HEAD"), "ref: refs/heads/feature/ready\n").unwrap();
        assert_eq!(
            branch(&worktree.join("nested")),
            Some("feature/ready".into())
        );
        fs::write(git.join("HEAD"), "1234567890abcdef").unwrap();
        assert_eq!(branch(&worktree), Some("detached @ 12345678".into()));
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn detects_kotlin_formatters_and_combines_detekt_corrections() {
        let root =
            std::env::temp_dir().join(format!("runquor-kotlin-format-{}", crate::process::now()));
        fs::create_dir_all(root.join("gradle")).unwrap();
        fs::write(root.join("gradlew.bat"), "").unwrap();
        fs::write(
            root.join("build.gradle.kts"),
            "id(\"org.jlleitschuh.gradle.ktlint\")",
        )
        .unwrap();
        assert_eq!(
            maintenance(&root, "Kotlin"),
            ".\\gradlew.bat ktlintFormat --no-daemon"
        );
        fs::write(
            root.join("gradle/libs.versions.toml"),
            "detekt = { id = \"io.gitlab.arturbosch.detekt\" }",
        )
        .unwrap();
        assert_eq!(
            maintenance(&root, "Kotlin"),
            ".\\gradlew.bat ktlintFormat detekt --auto-correct --no-daemon"
        );
        fs::write(
            root.join("build.gradle.kts"),
            "plugins { alias(libs.plugins.detekt) }",
        )
        .unwrap();
        assert_eq!(
            maintenance(&root, "Kotlin"),
            ".\\gradlew.bat detekt --auto-correct --no-daemon"
        );
        fs::write(
            root.join("build.gradle.kts"),
            "id(\"com.diffplug.spotless\")",
        )
        .unwrap();
        assert_eq!(
            maintenance(&root, "Kotlin"),
            ".\\gradlew.bat spotlessApply --no-daemon"
        );
        fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn detects_spotless_and_vue_fix_script() {
        let root = std::env::temp_dir().join(format!("runquor-format-{}", crate::process::now()));
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join("build.gradle.kts"),
            "id(\"com.diffplug.spotless\")",
        )
        .unwrap();
        assert_eq!(
            maintenance(&root, "Kotlin"),
            "gradle spotlessApply --no-daemon"
        );
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"lint":"eslint .","format":"prettier --check ."}}"#,
        )
        .unwrap();
        assert_eq!(maintenance(&root, "Vue"), "npm run lint -- --fix");
        assert_eq!(
            maintenance_tools(&root, "Vue", "npm run lint -- --fix"),
            vec!["ESLint"]
        );
        assert_eq!(
            maintenance_tools(&root, "Vue", "npm run format"),
            vec!["Prettier"]
        );
        fs::remove_dir_all(root).unwrap();
    }
}
