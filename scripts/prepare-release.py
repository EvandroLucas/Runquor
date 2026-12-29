"""Stage a versioned release; only files in this exact generated directory are written."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import zipfile

root=Path(__file__).resolve().parent.parent
def run(*args): return subprocess.check_output(args,cwd=root,text=True).strip()
subprocess.run(['node','scripts/check-release.mjs'],cwd=root,check=True)
version=json.loads((root/'package.json').read_text(encoding='utf-8'))['version']
tag=f'v{version}'
commit=run('git','rev-parse','HEAD')
if run('git','status','--porcelain','--untracked-files=normal'):
    raise SystemExit('Commit the reviewed source before staging a release. The source tree must be clean.')
out=root/'artifacts'/'release'/tag
out.mkdir(parents=True,exist_ok=True)
installer=f'Runquor_{version}_x64-setup.exe'
vsix=f'runquor-{version}-win32-x64.vsix'
docs=f'Runquor_{version}_docs.zip'
expected={installer,vsix,docs,'THIRD-PARTY-NOTICES.txt','SHA256SUMS.txt','release-manifest.json','release-notes.md'}
unexpected={p.name for p in out.iterdir()}-expected
if unexpected: raise SystemExit(f'Unexpected files in staging directory: {sorted(unexpected)}')
source_exe=root/'src-tauri'/'target'/'release'/'bundle'/'nsis'/installer
if source_exe.read_bytes()[:2]!=b'MZ': raise SystemExit('Invalid Windows installer')
source_vsix=root/'artifacts'/vsix
with zipfile.ZipFile(source_vsix) as package:
    metadata=json.loads(package.read('extension/package.json'))
    if metadata['version']!=version: raise SystemExit('VSIX version mismatch')
    if package.read('extension/bin/runquor-engine.exe')!=(root/'vscode/bin/runquor-engine.exe').read_bytes(): raise SystemExit('VSIX does not contain the current engine')
    if package.read('extension/dist/webview/index.html')!=(root/'vscode/dist/webview/index.html').read_bytes(): raise SystemExit('VSIX webview mismatch')
    if package.testzip(): raise SystemExit('Damaged VSIX')
shutil.copyfile(source_exe,out/installer)
shutil.copyfile(source_vsix,out/vsix)
shutil.copyfile(root/'vscode/dist/THIRD-PARTY-NOTICES.txt',out/'THIRD-PARTY-NOTICES.txt')
shutil.copyfile(root/'docs/releases'/f'{tag}.md',out/'release-notes.md')
guides=[root/name for name in ['README.md','LICENSE','CONTRIBUTING.md','SECURITY.md','CHANGELOG.md','vscode/MCP.md','vscode/README.md']]
guides.extend(sorted((root/'docs').rglob('*')))
with zipfile.ZipFile(out/docs,'w',compression=zipfile.ZIP_DEFLATED) as archive:
    for file in guides:
        if file.is_file(): archive.write(file,file.relative_to(root).as_posix())
files=[]
for name in sorted(expected-{'SHA256SUMS.txt','release-manifest.json'}):
    content=(out/name).read_bytes()
    files.append({'name':name,'bytes':len(content),'sha256':hashlib.sha256(content).hexdigest()})
manifest={'version':version,'tag':tag,'sourceCommit':commit,'platform':'win32-x64','authenticodeSigned':False,'documentationLanguages':['en','pt-BR','es','fr','de'],'files':files}
(out/'release-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
checksums=[]
for name in sorted(expected-{'SHA256SUMS.txt'}): checksums.append(f'{hashlib.sha256((out/name).read_bytes()).hexdigest()}  {name}')
(out/'SHA256SUMS.txt').write_text('\n'.join(checksums)+'\n',encoding='utf-8')
print(f'Release ready: {out}\nSource: {commit}\nAssets: {len(expected)}')
