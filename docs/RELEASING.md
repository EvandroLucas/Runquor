# Publishing a release / Publicar um release

## First publication

1. Review the source, repository visibility and chosen license.
2. Commit the prepared source and push `main` to `EvandroLucas/Runquor`. Do not commit `artifacts/`, `node_modules/`, local project registries or `.env` files.
3. Build and validate the packages using the commands below.
4. Tag the reviewed commit as `v0.15.0` and push the tag. The release workflow verifies that the tag matches all package versions, tests, rebuilds the packages and creates a **draft release** with all assets.
5. Review the draft's source commit, assets and multilingual notes, then publish it from GitHub Releases. No Marketplace token or external publishing credential is needed for GitHub Releases.

The workflow uses the repository's scoped `GITHUB_TOKEN` with write permission only in the final release job. Pull requests only receive read permissions. Workflow dispatch also requires an existing version tag; it does not publish an arbitrary branch under a version label.

## Local package preparation

Requires Windows x64, Node.js 24 LTS, Rust/MSVC, Python 3 and the prerequisites in [CONTRIBUTING.md](../CONTRIBUTING.md).

```powershell
npm ci
npm run check:release
npm run package:extension
python scripts/verify-vsix.py
npm run bundle
npm run prepare:release
```

The exact release bundle is written to `artifacts/release/v0.15.0/`:

- `Runquor_0.15.0_x64-setup.exe`
- `runquor-0.15.0-win32-x64.vsix`
- `Runquor_0.15.0_docs.zip` — offline user guides in all five languages
- `THIRD-PARTY-NOTICES.txt` — notices for bundled extension dependencies
- `SHA256SUMS.txt`
- `release-manifest.json` — versions, source commit, sizes and SHA-256 values
- `release-notes.md` — ready-to-paste notes

The staging script rejects stale versions, missing packages and mismatched VSIX metadata. Run `npm run prepare:release` again after a new build. Avoid editing files between the source commit and the release build.

An optional local publisher checks the clean source commit, package checksums and GitHub account before creating the repository, pushing `main` and the tag, and attaching the release assets:

```powershell
powershell -NoProfile -File scripts/publish-github.ps1 -Visibility Public -Check
powershell -NoProfile -File scripts/publish-github.ps1 -Visibility Public
```

Use `Private` instead if desired. Without `-Check`, this writes to GitHub and creates a draft; add `-PublishRelease` only when you intend to make the release available immediately. It never force-pushes or changes an existing repository's visibility. The tag also triggers the cloud workflow; an already published release is kept intact.

An unsigned installer can show a Windows publisher warning. Do not claim a trusted publisher or disable Windows security. Add Authenticode signing through a proper certificate service in a future release if desired.

## Future releases

Update `package.json`, root package-lock version fields, `vscode/package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json` and `src/platform.ts` to the same version. Update the user guides, changelog and add `docs/releases/v<version>.md`. `npm run check:release` detects inconsistent versions and missing release notes.

```powershell
git tag -a v0.15.0 -m "Runquor 0.15.0"
git push origin v0.15.0
```

For a later version, substitute its new tag. Never reuse or force-update a published release tag. On workflow failure, inspect its logs; no draft is published before all validation/build jobs pass. When retrying, an existing draft's matching assets can be replaced; an already published release is not overwritten.

## Em português

O código está preparado para `EvandroLucas/Runquor`. Os arquivos de instalação ficam nos anexos de **Releases**, separados do histórico Git. Português, inglês, espanhol, francês e alemão têm guias de instalação e uso; o instalador oferece esses idiomas. A interface do aplicativo continua em português.

O workflow cria um **rascunho** depois de validar e compilar o código da tag. Confira o commit, os anexos e as notas e clique em **Publish release**. Para entregar os pacotes compilados localmente, use exatamente os arquivos de `artifacts/release/v0.15.0/` e o texto de `release-notes.md`. O manifesto identifica o commit e os hashes dos anexos. Não publique builds com alterações de código posteriores ao commit registrado.

Para conferir um download no PowerShell:

```powershell
Get-FileHash .\Runquor_0.15.0_x64-setup.exe -Algorithm SHA256
```

Compare o resultado com a linha correspondente em `SHA256SUMS.txt`. Isso verifica integridade; os pacotes ainda não têm assinatura Authenticode.
