[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)]
    [ValidateSet('Public','Private')]
    [string]$Visibility,
    [switch]$PublishRelease,
    [switch]$Check
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    $ErrorActionPreference = 'Continue'
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Command failed: $Program" }
}
function Get-Probe {
    param([string]$Program, [string[]]$Arguments)
    $ErrorActionPreference = 'Continue'
    $result = & $Program @Arguments 2>$null
    [pscustomobject]@{ ExitCode=$LASTEXITCODE; Output=($result -join [Environment]::NewLine) }
}
$version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
$tag = "v$version"
$repo = 'EvandroLucas/Runquor'
$releasePath = Join-Path $projectRoot "artifacts/release/$tag"
Invoke-Checked node @('scripts/check-release.mjs')
if (git status --porcelain) { throw 'Commit the reviewed source first.' }
$headCommit = git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'No source commit found.' }
$manifest = Get-Content -LiteralPath (Join-Path $releasePath 'release-manifest.json') -Raw | ConvertFrom-Json
if ($manifest.sourceCommit -ne $headCommit -or $manifest.tag -ne $tag) { throw 'Release packages do not match the current source commit.' }
$expectedAssets = @("Runquor_$($version)_x64-setup.exe", "runquor-$version-win32-x64.vsix", "Runquor_$($version)_docs.zip", 'THIRD-PARTY-NOTICES.txt', 'release-notes.md', 'release-manifest.json', 'SHA256SUMS.txt')
$actualAssets = @(Get-ChildItem -LiteralPath $releasePath -File | ForEach-Object Name)
if (Compare-Object $expectedAssets $actualAssets) { throw 'Unexpected or missing release assets.' }
foreach ($asset in $manifest.files) {
    if ($asset.name -notin $expectedAssets) { throw 'Unexpected manifest entry.' }
    $assetPath = Join-Path $releasePath $asset.name
    if ((Get-FileHash -LiteralPath $assetPath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $asset.sha256) { throw "Checksum mismatch: $($asset.name)" }
}
Invoke-Checked gh @('auth','status')
$account = gh api user --jq .login
if ($LASTEXITCODE -ne 0 -or $account -ne 'EvandroLucas') { throw 'The active GitHub account must be EvandroLucas.' }
if ($Check) { Write-Output "Ready to publish $repo $tag from $headCommit ($Visibility). No remote changes made."; return }
$existingProbe = Get-Probe gh @('repo','view',$repo,'--json','visibility,defaultBranchRef')
if ($existingProbe.ExitCode -eq 0) {
    $existing = $existingProbe.Output | ConvertFrom-Json
    if ($existing.visibility -ne $Visibility.ToUpperInvariant()) { throw 'Existing repository visibility differs. No visibility change was made.' }
    if ($existing.defaultBranchRef -and $existing.defaultBranchRef.name -ne 'main') { throw 'Existing repository has another default branch.' }
} else {
    Invoke-Checked gh @('repo','create',$repo,"--$($Visibility.ToLowerInvariant())",'--description','Run, restart and monitor local Java, Kotlin and Vue projects on Windows and VS Code.')
}
$originProbe = Get-Probe git @('remote','get-url','origin')
if ($originProbe.ExitCode -ne 0) {
    Invoke-Checked git @('remote','add','origin',"https://github.com/$repo.git")
} elseif ($originProbe.Output -notin @("https://github.com/$repo.git","https://github.com/$repo","git@github.com:$repo.git")) {
    throw 'The origin remote points to a different repository.'
}
if ((git branch --show-current) -ne 'main') { throw 'Publish from main.' }
$tagProbe = Get-Probe git @('rev-parse','--verify',"refs/tags/$tag^{commit}")
if ($tagProbe.ExitCode -eq 0) {
    if ($tagProbe.Output -ne $headCommit) { throw 'The version tag belongs to a different commit.' }
} else {
    Invoke-Checked git @('tag','-a',$tag,'-m',"Runquor $version")
}
Invoke-Checked git @('-c','credential.helper=','-c','credential.helper=!gh auth git-credential','push','--atomic','origin','main',"refs/tags/$tag")
$releaseProbe = Get-Probe gh @('release','view',$tag,'--repo',$repo,'--json','isDraft')
if ($releaseProbe.ExitCode -eq 0) {
    if (-not ($releaseProbe.Output | ConvertFrom-Json).isDraft) { throw 'This release is already published; no assets were overwritten.' }
} else {
    Invoke-Checked gh @('release','create',$tag,'--repo',$repo,'--verify-tag','--draft','--title',"Runquor $version",'--notes-file',(Join-Path $releasePath 'release-notes.md'))
}
$assets = @(Get-ChildItem -LiteralPath $releasePath -File | ForEach-Object FullName)
Invoke-Checked gh (@('release','upload',$tag,'--repo',$repo,'--clobber') + $assets)
if ($PublishRelease) { Invoke-Checked gh @('release','edit',$tag,'--repo',$repo,'--draft=false','--latest') }
Invoke-Checked gh @('release','view',$tag,'--repo',$repo,'--json','url,isDraft')
