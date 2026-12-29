<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { invoke } from './platform'
import { mdiClose, mdiSourceCommit, mdiUpload } from '@mdi/js'
const props = defineProps<{ ids: string[]; action: 'commit' | 'push' }>()
const emit = defineEmits<{ close: []; updated: [] }>()
interface GitFile { id: string; path: string; oldPath: string | null; status: string; untracked: boolean; blocked: boolean }
interface Review { id: string; projects: string[]; root: string; branch: string; remotes: string[]; remote: string; destinations?: Record<string, string>; targetBranch: string; ahead: number | null; behind: number | null; files: GitFile[]; error: string | null }
interface Result { repoId: string; commit: string | null; pushed: boolean; error: string | null; output: string }
interface View { id: string; phase: string; reviews: Review[]; results: Result[]; current: string | null }
const view = ref<View>(); const id = ref(''); const error = ref(''); const message = ref(''); const push = ref(false)
const enabled = ref<Record<string, boolean>>({}); const files = ref<Record<string, string[]>>({}); const remotes = ref<Record<string, string>>({})
const diff = ref<string | null>(null); const diffName = ref(''); const diffBusy = ref(false); const submitting = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined; let disposed = false; let initialized = false
const busy = computed(() => !view.value || ['preparing', 'working'].includes(view.value.phase) || submitting.value)
const sending = computed(() => props.action === 'push' || push.value)
const chosen = computed(() => view.value?.reviews.filter(r => enabled.value[r.id] && !r.error) || [])
const valid = computed(() => view.value?.phase === 'ready' && chosen.value.length > 0 && (props.action === 'push' || (message.value.trim() && chosen.value.every(r => files.value[r.id]?.length))) && (!sending.value || chosen.value.every(r => r.remotes.includes(remotes.value[r.id] || ''))))
async function poll() {
  try {
    const state = await invoke<View>('git_status', { id: id.value }); if (disposed) return; view.value = state
    if (state.phase === 'ready' && !initialized) {
      initialized = true
      for (const r of state.reviews) { enabled.value[r.id] = !r.error && (props.action === 'push' || r.files.some(f => !f.blocked)); files.value[r.id] = r.files.filter(f => !f.untracked && !f.blocked).map(f => f.id); remotes.value[r.id] = r.remote }
    }
    if (['preparing', 'working'].includes(state.phase)) timer = setTimeout(poll, 400)
    if (state.phase === 'done') emit('updated')
  } catch (e) { error.value = String(e) }
}
async function run() {
  if (!valid.value || submitting.value) return
  submitting.value = true; error.value = ''
  try { await invoke('git_execute', { id: id.value, action: props.action, message: message.value, push: push.value, requests: chosen.value.map(r => ({ repoId: r.id, files: files.value[r.id], remote: remotes.value[r.id] || '' })) }); await poll() } catch (e) { error.value = String(e) } finally { submitting.value = false }
}
async function showDiff(r: Review, f: GitFile) { diffName.value = f.path; diffBusy.value = true; diff.value = ''; try { diff.value = await invoke<string>('git_diff', { id: id.value, repoId: r.id, fileId: f.id }) || 'Sem diferenças de conteúdo.' } catch(e) { diff.value = String(e) } finally { diffBusy.value = false } }
async function cancel() { try { await invoke('git_cancel', { id: id.value }) } catch(e) { error.value = String(e) } }
async function close() { if (view.value?.phase === 'working' || submitting.value) return; if (id.value && busy.value) await cancel(); emit('close') }
onMounted(async () => { try { id.value = await invoke<string>('git_prepare', { ids: props.ids }); if (disposed) { await cancel(); return } await poll() } catch(e) { error.value = String(e) } })
onUnmounted(() => { disposed = true; clearTimeout(timer); if (id.value) { void invoke('git_cancel', { id: id.value }).then(() => invoke('git_forget', { id: id.value })).catch(() => {}) } })
</script>

<template>
  <v-dialog :model-value="true" max-width="760" persistent scrollable>
    <v-card class="git-dialog">
      <div class="git-heading"><h2>{{ action === 'commit' ? 'Commit' : 'Push' }} <span v-if="ids.length > 1">· {{ ids.length }} projetos</span></h2><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Fechar Git" :disabled="view?.phase === 'working' || submitting" @click="close" /></div>
      <v-card-text>
        <v-alert v-if="error" type="error" density="compact" class="mb-3">{{ error }}</v-alert>
        <v-progress-linear v-if="busy && !error" indeterminate class="mb-3" />
        <p v-if="view?.phase === 'preparing'">Lendo repositórios…</p>
        <template v-if="view?.phase === 'ready'">
          <v-textarea v-if="action === 'commit'" v-model="message" label="Mensagem do commit" rows="2" auto-grow hide-details maxlength="10000" class="mb-2" />
          <v-checkbox v-if="action === 'commit'" v-model="push" label="Fazer push após o commit" density="compact" hide-details />
          <p class="git-hint">{{ action === 'commit' ? 'O conteúdo completo dos arquivos marcados será incluído. Arquivos novos começam desmarcados. A mensagem vale para cada repositório selecionado.' : 'Envia os commits da branch ao destino indicado, incluindo commits anteriores.' }}</p>
        </template>
        <section v-for="r in view?.reviews || []" :key="r.id" class="git-repo">
          <div class="git-repo-heading"><v-checkbox v-if="view?.phase === 'ready'" v-model="enabled[r.id]" :disabled="!!r.error" :label="r.projects.join(', ')" density="compact" hide-details /><strong v-else>{{ r.projects.join(', ') }}</strong><code>{{ r.branch }}</code></div>
          <div class="git-root" :title="r.root">{{ r.root }}</div>
          <v-alert v-if="r.error" type="error" density="compact">{{ r.error }}</v-alert>
          <template v-else-if="view?.phase === 'ready' && enabled[r.id]">
            <div v-if="r.ahead != null" class="git-hint">{{ r.ahead }} commit(s) à frente · {{ r.behind }} atrás (referência local)</div>
            <div v-if="sending" class="git-remote"><v-select v-model="remotes[r.id]" :items="r.remotes" label="Remote" density="compact" hide-details /><span>→ {{ remotes[r.id] === r.remote ? r.targetBranch : r.branch }}</span></div>
            <p v-if="sending && remotes[r.id]" class="git-hint">{{ r.destinations?.[remotes[r.id]!] }}</p>
            <p v-if="sending && !r.remotes.length" class="text-error">Configure um remote no Git antes de fazer push.</p>
            <template v-if="action === 'commit'">
              <div class="git-file-tools"><span>{{ files[r.id]?.length || 0 }}/{{ r.files.length }} arquivos</span><v-btn size="x-small" variant="text" @click="files[r.id] = r.files.filter(f => !f.blocked).map(f => f.id)">Marcar todos</v-btn><v-btn size="x-small" variant="text" @click="files[r.id] = []">Limpar</v-btn></div>
              <p v-if="!r.files.length" class="git-hint">Sem alterações nesta pasta.</p>
              <div class="git-files"><div v-for="f in r.files" :key="f.id" class="git-file"><v-checkbox v-model="files[r.id]" :value="f.id" :disabled="f.blocked" :aria-label="`Incluir ${f.path}`" density="compact" hide-details /><code>{{ f.status }}</code><button :disabled="f.blocked || diffBusy" :title="f.path" @click="showDiff(r, f)">{{ f.oldPath ? `${f.oldPath} → ` : '' }}{{ f.path }}{{ f.blocked ? ' (submódulo indisponível)' : '' }}</button></div></div>
            </template>
          </template>
          <span v-if="view?.current === r.id" class="git-hint">Executando…</span>
          <template v-for="result in view?.results.filter(x => x.repoId === r.id) || []" :key="result.repoId"><p :class="result.error ? 'text-error' : 'text-success'">{{ result.commit ? `Commit ${result.commit.slice(0, 8)} criado. ` : '' }}{{ result.pushed ? 'Push concluído. ' : '' }}{{ result.error || '' }}</p><details v-if="result.output"><summary>Saída do Git</summary><pre class="git-output">{{ result.output }}</pre></details></template>
        </section>
      </v-card-text>
      <v-card-actions><v-spacer /><v-btn v-if="view?.phase === 'working'" variant="text" @click="cancel">Cancelar operação</v-btn><v-btn v-else variant="text" @click="close">{{ view?.phase === 'done' ? 'Fechar' : 'Cancelar' }}</v-btn><v-btn v-if="view?.phase === 'ready'" color="primary" variant="flat" :prepend-icon="action === 'commit' ? mdiSourceCommit : mdiUpload" :disabled="!valid" :loading="submitting" @click="run">{{ action === 'commit' ? (push ? 'Commit e push' : 'Commitar') : 'Fazer push' }} · {{ chosen.length }}</v-btn></v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog :model-value="diff !== null" max-width="900" @update:model-value="diff = null"><v-card><div class="git-heading"><strong>{{ diffName }}</strong><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Fechar diferenças" @click="diff = null" /></div><v-progress-linear v-if="diffBusy" indeterminate /><pre class="git-output git-diff">{{ diff }}</pre></v-card></v-dialog>
</template>

<style scoped>
.git-dialog{max-height:90vh}.git-heading{display:flex;align-items:center;justify-content:space-between;padding:10px 16px;gap:8px}.git-heading h2{font-size:18px}.git-heading h2 span{font-size:12px;font-weight:400}.git-dialog :deep(.v-card-text){padding:4px 16px 12px}.git-repo{border:1px solid rgba(var(--v-theme-on-surface),.18);border-radius:6px;padding:6px 10px;margin-top:10px}.git-repo-heading{display:flex;align-items:center;justify-content:space-between;gap:6px}.git-repo-heading :deep(.v-label){font-size:13px}.git-root{font-size:10px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.git-hint{font-size:11px;opacity:.8;margin:8px 0}.git-remote{display:flex;align-items:center;gap:8px;margin:8px 0;font-size:12px}.git-remote :deep(.v-input){max-width:230px}.git-file-tools{display:flex;align-items:center;gap:4px;font-size:11px;margin-top:6px}.git-files{max-height:230px;overflow:auto}.git-file{display:flex;align-items:center;gap:6px;min-height:28px}.git-file :deep(.v-input){flex:0 0 28px}.git-file :deep(.v-selection-control){min-height:28px}.git-file code{font-size:10px;white-space:pre;min-width:20px}.git-file button{text-align:left;overflow-wrap:anywhere;font-size:11px;color:rgb(var(--v-theme-on-surface));text-decoration:underline;text-underline-offset:3px}.git-output{font-family:var(--vscode-editor-font-family,monospace);font-size:11px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;margin:8px 0}.git-diff{padding:12px;max-height:70vh}.git-repo p{font-size:12px;margin:6px 0}.git-repo summary{font-size:11px;cursor:pointer}
</style>
