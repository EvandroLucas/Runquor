const vscode = require('vscode');
const assert = require('node:assert/strict');
const path = require('node:path');

exports.run = async () => {
  const extension = vscode.extensions.getExtension('runquor-local.runquor');
  const api = await extension.activate();
  const phase = process.env.RUNQUOR_STATE_PHASE;
  assert.equal(path.basename(vscode.workspace.workspaceFolders[0].uri.fsPath), phase[0]);
  const read = () => api.invoke('get_selected_group');
  const select = group => api.invoke('set_selected_group', { group });
  if (phase === 'A-initial') {
    assert.equal(await read(), null);
    await api.invoke('change_group', { name: 'Workspace API' });
    await api.invoke('change_group', { name: 'Workspace Web' });
    await select('Workspace API');
    await vscode.commands.executeCommand('runquor.expand');
    for (let i=0;i<100&&!api.diagnostics().requests.includes('get_selected_group');i++) await new Promise(resolve=>setTimeout(resolve,100));
    assert.ok(api.diagnostics().requests.includes('get_selected_group'), 'Webview did not restore its workspace selection');
    api.closePanel();
    await vscode.commands.executeCommand('runquor.expand');
    assert.equal(await read(), 'Workspace API', 'Recreating a view discarded the selection');
  } else if (phase === 'B-initial') {
    assert.equal(await read(), null, 'Another folder inherited workspace A selection');
    await select('Workspace Web');
  } else if (phase === 'A-restored') {
    assert.equal(await read(), 'Workspace API', 'Workspace A did not persist across VS Code shutdown');
    await api.invoke('change_group', { oldName: 'Workspace API', name: 'Workspace API renamed' });
    assert.equal(await read(), 'Workspace API renamed');
    await api.invoke('change_group', { oldName: 'Workspace API renamed', name: null });
    assert.equal(await read(), null, 'Deleted group was not cleared');
  } else if (phase === 'B-restored') {
    assert.equal(await read(), 'Workspace Web', 'Workspace A changes replaced workspace B preference');
    await assert.rejects(select('Missing group'));
    await assert.rejects(select(37));
    assert.equal(await read(), 'Workspace Web', 'Invalid selection changed the stored value');
    await select(null);
    assert.equal(await read(), null);
  } else if (phase === 'B-all-restored') {
    assert.equal(await read(), null, 'All projects did not persist across shutdown');
  } else throw new Error('Unknown workspace-state phase');
  api.closePanel();
  if (phase === 'A-initial') assert.equal(await read(), 'Workspace API', 'The webview overwrote the stored selection');
  console.log(`WORKSPACE STATE PASS: ${phase}`);
};
