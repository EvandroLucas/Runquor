from pathlib import Path
import hashlib
import json
import re
import zipfile

version = json.loads(Path('vscode/package.json').read_text(encoding='utf-8'))['version']
artifact = Path(f'artifacts/runquor-{version}-win32-x64.vsix')
with zipfile.ZipFile(artifact) as archive:
    names = archive.namelist()
    package = json.loads(archive.read('extension/package.json'))
    assert package['name'] == 'runquor' and package['version'] == version
    assert package['license'] == 'MIT'
    assert archive.read('extension/LICENSE.txt') == Path('LICENSE').read_bytes()
    assert package['engines']['vscode'] == '^1.106.0'
    assert any(container['id'] == 'runquor-right' for container in package['contributes']['viewsContainers']['secondarySidebar'])
    assert any(command['command'] == 'runquor.openRight' for command in package['contributes']['commands'])
    assert package['contributes']['views']['runquor-right'][0]['id'] == 'runquor.projects'
    assert any(item['command'] == 'runquor.open' and item['group'].startswith('navigation') for item in package['contributes']['menus']['editor/title'])
    assert 'win32-x64' in archive.read('extension.vsixmanifest').decode('utf-8')
    required = ['bin/runquor-engine.exe', 'dist/extension.cjs', 'dist/mcp.cjs', 'dist/THIRD-PARTY-NOTICES.txt', 'dist/webview/index.html', 'dist/webview/licenses/Lexend.txt', 'media/activity.svg', 'media/icon.png']
    for name in required:
        assert 'extension/' + name in names, name
    assert hashlib.sha256(archive.read('extension/bin/runquor-engine.exe')).digest() == hashlib.sha256(Path('vscode/bin/runquor-engine.exe').read_bytes()).digest()
    assert archive.read('extension/dist/mcp.cjs') == Path('vscode/dist/mcp.cjs').read_bytes()
    assert any(command['command'] == 'runquor.configureMcp' for command in package['contributes']['commands'])
    assert 'onStartupFinished' in package['activationEvents']
    index = archive.read('extension/dist/webview/index.html').decode('utf-8')
    for resource in re.findall(r'(?:src|href)="\./([^"<>]+)"', index):
        assert 'extension/dist/webview/' + resource in names, resource
    assert len([name for name in names if name.startswith('extension/dist/webview/assets/') and name.endswith('.js')]) == 1
    assert not any('/tests/' in name or '/src/' in name or name.endswith('.ts') for name in names)
    assert archive.testzip() is None
print(f'VSIX verificado: {artifact.name} ({artifact.stat().st_size:,} bytes), motor correto, recursos completos e sem fontes/testes no pacote.')
