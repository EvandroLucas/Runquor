use serde::Serialize;
use std::{fs, path::Path};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Support {
    pub mode: String,
    pub command: String,
    pub detail: String,
}
pub fn support(
    path: &Path,
    kind: &str,
    run_command: &str,
    configured_mode: &str,
    configured_command: &str,
) -> Support {
    let native = native_command(path, run_command);
    let gradle = path.join("build.gradle.kts").exists() || path.join("build.gradle").exists();
    let maven = path.join("pom.xml").exists();
    let declared = [
        "build.gradle.kts",
        "build.gradle",
        "pom.xml",
        "gradle/libs.versions.toml",
    ]
    .iter()
    .any(|file| {
        fs::read_to_string(path.join(file))
            .unwrap_or_default()
            .contains("spring-boot-devtools")
    });
    let lower = run_command.to_lowercase();
    let spring = matches!(kind, "Java" | "Kotlin")
        && (lower.contains("bootrun") || lower.contains("spring-boot:run"))
        && !lower.contains("spring.devtools.restart.enabled=false");
    let detected = if native {
        "native"
    } else if declared && spring {
        "compile"
    } else {
        "off"
    };
    let mode = if configured_mode.is_empty() || configured_mode == "auto" {
        detected
    } else {
        configured_mode
    };
    let command = if !configured_command.trim().is_empty() {
        configured_command.into()
    } else if gradle {
        format!(
            "{} classes --no-daemon",
            if path.join("gradlew.bat").exists() {
                ".\\gradlew.bat"
            } else {
                "gradle"
            }
        )
    } else if maven {
        format!(
            "{} compile",
            if path.join("mvnw.cmd").exists() {
                ".\\mvnw.cmd"
            } else {
                "mvn"
            }
        )
    } else {
        String::new()
    };
    let detail = match mode {
        "native" => "O comando de desenvolvimento monitora os arquivos; o Runquor não reinicia o processo.",
        "compile" if matches!(kind, "Java" | "Kotlin") => "Ao salvar, recompila classes e recursos. Spring DevTools deve estar ativo no classpath.",
        "compile" => "Executa o comando de recarga ao salvar, sem reiniciar o processo principal.",
        "restart" => "Ao salvar, encerra a execução e inicia uma nova. Não preserva o estado em memória.",
        _ => "Recarga automática não detectada. Configure um comando ou escolha reiniciar ao salvar.",
    };
    Support {
        mode: mode.into(),
        command,
        detail: detail.into(),
    }
}
fn native_command(path: &Path, command: &str) -> bool {
    fn watching(command: &str) -> bool {
        let c = command.to_lowercase();
        (c.split_whitespace().any(|t| {
            t.trim_matches(['\'', '"'])
                .rsplit(['/', '\\'])
                .next()
                .is_some_and(|name| name == "vite" || name == "vite.cmd")
        }) && !c.contains(" build")
            && !c.contains(" preview"))
            || c.contains("vue-cli-service serve")
            || c.contains("nuxt dev")
            || c.contains("nuxi dev")
            || c.contains("nodemon")
            || c.contains("tsx watch")
            || c.contains("node --watch")
            || c.contains("dotnet watch")
            || (c.contains("uvicorn") && c.contains("--reload"))
    }
    if watching(command) {
        return true;
    }
    let Some(package) = fs::read_to_string(path.join("package.json"))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    else {
        return false;
    };
    let tokens: Vec<&str> = command.split_whitespace().collect();
    let script = tokens
        .windows(2)
        .find(|pair| pair[0] == "run")
        .map(|pair| pair[1])
        .or_else(|| tokens.get(1).copied());
    script
        .and_then(|s| package["scripts"][s].as_str())
        .is_some_and(watching)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_recommends_devtools_for_development_launches() {
        let root = std::env::temp_dir().join(format!("runquor-reload-{}", crate::process::now()));
        fs::create_dir_all(&root).unwrap();
        fs::write(
            root.join("build.gradle.kts"),
            "developmentOnly(\"org.springframework.boot:spring-boot-devtools\")",
        )
        .unwrap();
        assert_eq!(
            support(&root, "Kotlin", "gradle bootRun", "auto", "").mode,
            "compile"
        );
        assert_eq!(
            support(&root, "Java", "java -jar api.jar", "auto", "").mode,
            "off"
        );
        assert_eq!(
            support(
                &root,
                "Kotlin",
                "gradle bootRun --spring.devtools.restart.enabled=false",
                "auto",
                ""
            )
            .mode,
            "off"
        );
        fs::write(
            root.join("package.json"),
            r#"{"scripts":{"dev":"vite","build":"vite build"}}"#,
        )
        .unwrap();
        assert_eq!(
            support(&root, "Vue", "npm run dev", "auto", "").mode,
            "native"
        );
        assert_eq!(
            support(&root, "Vue", "npm run build", "auto", "").mode,
            "off"
        );
        assert_eq!(
            support(&root, "Vue", "npm run dev", "restart", "").mode,
            "restart"
        );
        fs::remove_dir_all(root).unwrap();
    }
}
