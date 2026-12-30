<script setup lang="ts">
import GitDialog from './GitDialog.vue'
import { mdiOpenInNew as mdiProjectUrl } from '@mdi/js'
import { mdiSourceCommit, mdiUpload, mdiCheckboxMultipleMarkedOutline } from '@mdi/js'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { invoke, isTauri, isVSCode, isVSCodeSidebar, appVersion } from './platform'
import { groupConsole, lineError, stripAnsi, type ConsoleEntry, type ConsoleLine } from './console-model'
import { mdiTune, mdiTestTube, mdiBell, mdiBellOutline, mdiChevronDown, mdiChevronRight } from '@mdi/js'
import { useTheme } from 'vuetify'
import { mdiAlertCircleOutline, mdiFileSyncOutline, mdiDockRight, mdiOpenInNew, mdiImport, mdiRestart, mdiAutorenew } from '@mdi/js'
import { mdiPlay, mdiPause, mdiPlus, mdiMagnify, mdiConsole, mdiFolderOutline, mdiFolderOpenOutline, mdiDotsVertical, mdiPencilOutline, mdiDeleteOutline, mdiWeatherNight, mdiWhiteBalanceSunny, mdiClose, mdiContentCopy, mdiCheck, mdiCodeBraces, mdiLanguageJava, mdiLanguageKotlin, mdiVuejs, mdiNodejs, mdiInformationOutline, mdiArrowDown, mdiSourceBranch, mdiAutoFix, mdiImagePlusOutline, mdiStopCircleOutline } from '@mdi/js'

type Channel = 'app' | 'maintenance' | 'reload' | 'tests'
interface ActivityPoint { time: number; order: number; seq: number; isIgnoredError?: boolean; isError: boolean; isWarning?: boolean; characters: number; channel: Channel }
interface Activity { ignoredErrorCount?: number; generation?: number; totalLines: number; errorCount: number; points: ActivityPoint[] }
interface ProjectChanges { count: number; files: string[]; changedAt: number; status: string; needsRestart: boolean; reason: string }
interface Project { urlOverride?: string; url?: string | null; ignoredErrorSubstring?: string; logRevisions?: Partial<Record<Channel, number>>; testCommand?: string; testStatus?: string; testExitCode?: number | null; notificationsEnabled?: boolean; changes?: ProjectChanges | null; consoleActivity?: Activity; id: string; name: string; path: string; command: string; kind: string; group: string; photo: string; readyMarker: string; maintenanceTools?: string[]; maintenanceCommand: string; reloadMode: string; reloadCommand: string; reloadSupport: { mode: string; command: string; detail: string }; reloadStatus: string; reloadExitCode: number | null; running: boolean; status: string; readyAt: number | null; branch: string | null; maintenanceStatus: string; maintenanceExitCode: number | null; pid: number | null; startedAt: number | null; exitCode: number | null }
type LogLine = ConsoleLine
const theme = useTheme()
const projects = ref<Project[]>([])
async function openProjectUrl(p: Project) { try { await invoke('open_project_url', { id: p.id }) } catch (error) { notify(String(error)) } }
const selectingGit = ref(false)
const selectedGit = ref<string[]>([])
const gitDialog = ref<{ ids: string[]; action: 'commit' | 'push' } | null>(null)
function openGit(action: 'commit' | 'push', ids: string[]) { gitDialog.value = { action, ids: ids.filter(id => projects.value.some(p => p.id === id)) } }

const loading = ref(true)
const query = ref('')
const filter = ref('Todos')
const groups = ref<string[]>([])
const selectedGroup = ref<string | null>(null)
let groupPreferencesReady = false
let applyingGroupSelection = false
let groupSelectionRevision = 0
watch(selectedGroup, group => {
  if (isVSCode && groupPreferencesReady && !applyingGroupSelection) void invoke('set_selected_group', { group }).catch(notify)
}, { flush: 'sync' })
async function initializeGroups() {
  const revision = groupSelectionRevision
  const [knownGroups, selection] = await Promise.all([invoke<string[]>('list_groups'), isVSCode ? invoke<string | null>('get_selected_group') : Promise.resolve(null)])
  if (disposed) return
  groups.value = knownGroups
  if (revision === groupSelectionRevision) selectedGroup.value = typeof selection === 'string' && knownGroups.includes(selection) ? selection : null
  groupPreferencesReady = true
}
async function receiveGroupSelection(event: Event) {
  groupSelectionRevision++
  const group = (event as CustomEvent<string | null>).detail
  if (group !== null && !groups.value.includes(group)) await refreshGroups()
  if (disposed) return
  applyingGroupSelection = true
  selectedGroup.value = group === null || groups.value.includes(group) ? group : null
  applyingGroupSelection = false
}
const groupDialog = ref(false)
const groupName = ref('')
const groupOriginal = ref<string | null>(null)
const groupSaving = ref(false)
const groupDelete = ref(false)
const groupContext = ref<'tabs' | 'editor' | 'move'>('tabs')
const moveDialog = ref(false)
const moveIds = ref<string[]>([])
const moveGroup = ref('')
const moveSaving = ref(false)
const bulkGroup = ref(false)
const pulses = ref<Record<string, { key: string; error: boolean; ignored?: boolean }>>({})
const observed = new Map<string, Activity>()
function beginMove(p?: Project) { moveIds.value = p ? [p.id] : []; moveGroup.value = p ? p.group : selectedGroup.value || ''; bulkGroup.value = !p; moveDialog.value = true }
async function saveMove() {
  moveSaving.value = true
  try { await invoke('move_projects', { ids: moveIds.value, group: moveGroup.value }); await refresh(); moveDialog.value = false } catch(e) { notify(e) } finally { moveSaving.value = false }
}
function pointTitle(point: ActivityPoint) { return `${new Date(point.time).toLocaleTimeString('pt-BR')} · ${point.channel === 'app' ? 'Execução' : point.channel === 'reload' ? 'Recarga' : point.channel === 'tests' ? 'Testes' : 'Manutenção'} · linha ${point.seq} · ${point.characters} caracteres${point.isIgnoredError ? ' · erro ignorado' : point.isError ? ' · erro' : point.isWarning ? ' · aviso' : ''}` }
async function dockRight() { try { await invoke('dock_right') } catch(e) { notify(e) } }
const photoInput = ref<HTMLInputElement | null>(null)
const photoLoading = ref(false)
const consoleChannel = ref<'app' | 'maintenance' | 'reload' | 'tests'>('app')
const editor = ref(false)
const draft = ref<Project | null>(null)
const saving = ref(false)
const picking = ref(false)
const busy = ref(new Set<string>())
const notification = ref('')
const snackbar = ref(false)
const deleteTarget = ref<Project | null>(null)
const consoleId = ref<string | null>(null)
const lines = ref<LogLine[]>([])
const consoleEntries = computed(() => groupConsole(lines.value))
const storedConsoleSize = Number(localStorage.getItem('runquor-console-font-size'))
const consoleFontSize = ref<number | null>(storedConsoleSize >= 9 && storedConsoleSize <= 18 ? storedConsoleSize : null)
const consoleStyle = computed(() => ({ '--runquor-console-size': consoleFontSize.value ? `${consoleFontSize.value}px` : isVSCodeSidebar ? '11px' : 'var(--vscode-editor-font-size,12px)' }))
const showLogMetadata = ref(!isVSCodeSidebar)
const wrapConsole = ref(true)
const collapseLogs = ref(localStorage.getItem('runquor-console-collapse') === null ? isVSCodeSidebar : localStorage.getItem('runquor-console-collapse') === 'true')
const foldedEntries = ref(new Map<number, boolean>())
function entryCollapsed(entry: ConsoleEntry) { return entry.foldable && (foldedEntries.value.get(entry.key) ?? collapseLogs.value) }
function toggleEntry(entry: ConsoleEntry) { foldedEntries.value.set(entry.key, !entryCollapsed(entry)) }
function foldAll(collapsed: boolean) { collapseLogs.value = collapsed; foldedEntries.value.clear(); localStorage.setItem('runquor-console-collapse', String(collapsed)) }
function logTitle(line: LogLine) { return `${new Date(line.time).toLocaleTimeString('pt-BR')} · ${line.isIgnoredError ? 'IGN' : lineError(line) ? 'ERR' : line.stream === 'system' ? 'SYS' : 'OUT'} · ${stripAnsi(line.text)}` }
function adjustConsoleFont(delta: number) {
  const current = consoleFontSize.value ?? (consoleElement.value ? parseFloat(getComputedStyle(consoleElement.value).fontSize) : isVSCodeSidebar ? 11 : 12)
  consoleFontSize.value = Math.max(9, Math.min(18, Math.round(current) + delta))
  localStorage.setItem('runquor-console-font-size', String(consoleFontSize.value))
}

const consoleElement = ref<HTMLElement | null>(null)
const autoScroll = ref(true)
const copied = ref(false)
const about = ref(false)
const clock = ref(Date.now())
let timer: ReturnType<typeof setTimeout> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined
let disposed = false
let logAfter = 0
let logFloor = 0
let consoleEpoch = 0
const native = isTauri()
const running = computed(() => projects.value.filter(p => p.running).length)
const ready = computed(() => projects.value.filter(p => isReady(p)).length)
const starting = computed(() => projects.value.filter(p => p.status === 'starting').length)
const visible = computed(() => projects.value.filter(p => {
  const text = `${p.name} ${p.path} ${p.kind}`.toLocaleLowerCase()
  return (selectedGroup.value === null || p.group === selectedGroup.value) && text.includes((query.value || '').toLocaleLowerCase()) && (filter.value === 'Todos' || (filter.value === 'Em execução' ? p.running : filter.value === 'Iniciando' ? p.status === 'starting' : filter.value === 'Prontos' ? p.status === 'ready' : !p.running))
}))
const consoleProject = computed(() => projects.value.find(p => p.id === consoleId.value))
const isDark = computed(() => theme.global.current.value.dark)
const draftValid = computed(() => !!draft.value?.name.trim() && !!draft.value?.path.trim() && !!draft.value?.command.trim())
function receiveProject(event: Event) { const project = (event as CustomEvent).detail; draft.value = { ...project, reloadMode: project.reloadMode || 'auto', reloadCommand: project.reloadCommand || '' }; editor.value = true }
function receiveRefresh() { void Promise.all([refresh(), refreshGroups()]).catch(notify) }
async function expand() { try { await invoke('expand') } catch(e) { notify(e) } }
async function importDesktop() { try { await invoke('import_desktop'); await refreshGroups(); await refresh() } catch(e) { notify(e) } }
function notify(message: unknown) { notification.value = String(message); snackbar.value = true }
function icon(kind: string) { return ({ Vue: mdiVuejs, Java: mdiLanguageJava, Kotlin: mdiLanguageKotlin, 'Node.js': mdiNodejs }[kind] ?? mdiCodeBraces) }
function isReady(p: Project) { return p.running && p.status === 'ready' }
function runColor(p: Project) { return isReady(p) ? 'success' : p.running ? 'warning' : 'primary' }
function toggleTheme() { const name = isDark.value ? 'light' : 'dark'; theme.change(name); localStorage.setItem('runquor-theme', name) }
function uptime(p: Project) {
  if (!p.running || !p.startedAt) return 'Parado'
  const seconds = Math.max(0, Math.floor((clock.value - p.startedAt) / 1000))
  const elapsed = seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}min` : `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}min`
  return p.status === 'starting' ? `${elapsed} · iniciando` : `${elapsed} em execução`
}
function changesTitle(p: Project) { const changes = p.changes; return changes ? `${changes.reason}\n${changes.count} arquivo(s) alterado(s) · ${new Date(changes.changedAt).toLocaleTimeString('pt-BR')}\n${changes.files.join('\n')}` : '' }
function changesLabel(p: Project) { return p.changes?.status === 'compile-error' ? 'Projeto alterado: erro na recarga' : p.changes?.needsRestart ? 'Projeto alterado: reinício recomendado' : p.changes?.status === 'pending' ? 'Projeto alterado: recarga pendente' : 'Projeto alterado: HMR ativo' }
function stateLabel(p: Project) { return p.status === 'external' ? 'Outra janela' : isReady(p) ? 'Pronto' : p.running ? 'Iniciando' : p.exitCode != null && p.exitCode !== 0 ? `Erro · código ${p.exitCode}` : 'Parado' }
async function refresh() {
  const updated = await invoke<Project[]>('list_projects')
  for (const p of updated) {
    const activity = p.consoleActivity
    const previous = observed.get(p.id)
    if (activity) {
      const changedRun = previous && activity.generation !== previous.generation
      if (changedRun) delete pulses.value[p.id]
      if (previous && (changedRun ? activity.totalLines > 0 : activity.totalLines > previous.totalLines)) {
        pulses.value[p.id] = { key: `${activity.generation ?? 0}:${activity.totalLines}`, error: changedRun ? activity.errorCount > 0 : activity.errorCount > previous.errorCount, ignored: changedRun ? (activity.ignoredErrorCount || 0) > 0 : (activity.ignoredErrorCount || 0) > (previous.ignoredErrorCount || 0) }
      }
      observed.set(p.id, activity)
    }
  }
  for (const id of observed.keys()) if (!updated.some(p => p.id === id)) { observed.delete(id); delete pulses.value[id] }
  if (consoleId.value) {
    const before = projects.value.find(p => p.id === consoleId.value)?.logRevisions?.[consoleChannel.value] || 0
    const after = updated.find(p => p.id === consoleId.value)?.logRevisions?.[consoleChannel.value] || 0
    if (before !== after) { consoleEpoch++; if (after < before) logFloor = 0; lines.value = []; logAfter = logFloor; foldedEntries.value.clear() }
  }
  projects.value = updated
}
async function refreshGroups() { groups.value = await invoke<string[]>('list_groups') }
function editGroup(rename = false, context: 'tabs' | 'editor' | 'move' = 'tabs') { groupContext.value = context; groupOriginal.value = rename ? selectedGroup.value : null; groupName.value = rename ? selectedGroup.value || '' : ''; groupDialog.value = true }
async function saveGroup() {
  if (!groupName.value.trim()) return
  groupSaving.value = true
  try { const name = groupName.value.trim(); await invoke('change_group', { oldName: groupOriginal.value, name }); await refreshGroups(); await nextTick(); if (groupContext.value === 'editor' && draft.value) draft.value.group = name; else if (groupContext.value === 'move') moveGroup.value = name; else selectedGroup.value = name; await refresh(); groupDialog.value = false }
  catch(e) { notify(e) } finally { groupSaving.value = false }
}
async function removeGroup() {
  try { await invoke('change_group', { oldName: selectedGroup.value, name: null }); selectedGroup.value = null; await refreshGroups(); await refresh(); groupDelete.value = false }
  catch(e) { notify(e) }
}
async function choosePhoto(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !draft.value) return
  photoLoading.value = true
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw new Error('Escolha uma imagem PNG, JPEG ou WebP de até 8 MB.')
    const image = await createImageBitmap(file)
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 192
    const context = canvas.getContext('2d')!
    const size = Math.min(image.width, image.height)
    context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 192, 192)
    image.close(); draft.value.photo = canvas.toDataURL('image/png')
  } catch(e) { notify(e) } finally { input.value = ''; photoLoading.value = false }
}
function taskTooltip(p: Project) {
  const command = p.maintenanceCommand || ''
  const lower = command.toLowerCase()
  const tools = p.maintenanceTools?.length ? p.maintenanceTools : [lower.includes('spotless') ? 'Spotless Apply' : '', lower.includes('ktlint') ? 'ktlint' : '', lower.includes('detekt') ? 'Detekt (autocorreção)' : ''].filter(Boolean)
  return `${tools.length ? tools.join(' + ') : 'Formatador / corretor configurado no projeto'}\n${command}`
}
function taskStatus(p: Project) { return p.maintenanceStatus === 'external' ? 'Em outra janela' : p.maintenanceStatus === 'running' ? 'Executando manutenção…' : p.maintenanceStatus === 'success' ? 'Concluído com sucesso' : p.maintenanceStatus === 'cancelled' ? 'Cancelado' : p.maintenanceStatus === 'error' ? `Falhou · código ${p.maintenanceExitCode}` : '' }
const testBusy = ref(new Set<string>())
function testLabel(p: Project) { return p.testStatus === 'running' ? 'Em teste…' : p.testStatus === 'success' ? 'Passou' : p.testStatus === 'error' ? `Falhou · código ${p.testExitCode}` : p.testStatus === 'cancelled' ? 'Cancelado' : p.testStatus === 'external' ? 'Em outra janela' : '' }
function testBlocked(p: Project) { if (p.testStatus === 'running') return testBusy.value.has(p.id); return testBusy.value.has(p.id) || p.testStatus === 'external' || p.maintenanceStatus === 'running' || p.maintenanceStatus === 'external' || p.reloadStatus === 'running' || !p.testCommand }
async function tests(p: Project) {
  testBusy.value.add(p.id)
  try { await invoke(p.testStatus === 'running' ? 'stop_tests' : 'start_tests', { id: p.id }); await refresh(); await openConsole(p, 'tests') }
  catch(e) { notify(e) } finally { testBusy.value.delete(p.id) }
}
async function maintenance(p: Project) {
  try { await invoke('start_maintenance', { id: p.id }); await refresh(); await openConsole(p, 'maintenance') } catch(e) { notify(e) }
}
async function stopMaintenance(p: Project) { try { await invoke('stop_maintenance', { id: p.id }); await refresh(); await readConsole() } catch(e) { notify(e) } }
function nativeReady(p: Project) { return isVSCode && isReady(p) && p.reloadSupport?.mode === 'native' }
function reloadLabel(p: Project) { return p.reloadStatus === 'running' ? 'Compilando…' : p.reloadStatus === 'error' ? `Recarga falhou · ${p.reloadExitCode}` : p.reloadSupport?.mode === 'native' ? 'HMR nativo' : p.reloadSupport?.mode === 'compile' ? 'Compilar ao salvar' : 'Reiniciar ao salvar' }
async function restart(p: Project) {
  if (!p.running || busy.value.has(p.id)) return
  busy.value.add(p.id)
  try { await invoke('restart_project', { id: p.id }); await refresh(); if (consoleId.value === p.id) await readConsole() } catch(e) { notify(e) } finally { busy.value.delete(p.id) }
}
async function reloadNow(p: Project) { try { await invoke(p.reloadStatus === 'running' ? 'stop_reload' : 'reload_project', { id: p.id }); await refresh(); await readConsole() } catch(e) { notify(e) } }
async function readConsole() {
  const id = consoleId.value
  if (!id) return
  const channel = consoleChannel.value
  const epoch = consoleEpoch
  const incoming = await invoke<LogLine[]>('read_logs', { id, after: logAfter, channel })
  if (consoleId.value !== id || consoleChannel.value !== channel || consoleEpoch !== epoch) return
  if (incoming.length) {
    logAfter = incoming[incoming.length - 1]!.seq
    const previousSeq = lines.value.at(-1)?.seq || 0
    lines.value = [...lines.value, ...incoming.filter(l => l.seq > previousSeq)].slice(-2000)
    const firstSeq = lines.value[0]?.seq ?? 0
    for (const seq of foldedEntries.value.keys()) if (seq < firstSeq) foldedEntries.value.delete(seq)
    if (autoScroll.value) { await nextTick(); scrollBottom() }
  }
}
async function poll() {
  if (disposed || !native) return
  try { await refresh(); await readConsole() } catch (e) { notify(e) }
  finally { loading.value = false; if (!disposed) timer = setTimeout(poll, document.hidden ? 2500 : 900) }
}
async function addProject() {
  if (!native) { notify('Abra o aplicativo instalado para escolher uma pasta.'); return }
  picking.value = true
  try {
    const project = await invoke<Project | null>('choose_folder')
    if (project) { draft.value = { ...project, group: selectedGroup.value || '', photo: project.photo || '', readyMarker: project.readyMarker || '', maintenanceCommand: project.maintenanceCommand || '', reloadMode: project.reloadMode || 'auto', reloadCommand: project.reloadCommand || '' }; editor.value = true }
  } catch (e) { notify(e) } finally { picking.value = false }
}
function editProject(p: Project) { draft.value = { ...p, reloadMode: p.reloadMode || 'auto', reloadCommand: p.reloadCommand || '' }; editor.value = true }
async function save() {
  if (!draft.value || !draftValid.value) return
  saving.value = true
  try {
    const { id, name, path, command, kind, group, photo, readyMarker, maintenanceCommand, reloadMode, reloadCommand, notificationsEnabled, testCommand, ignoredErrorSubstring, urlOverride } = draft.value
    await invoke('save_project', { project: { id, name, path, command, kind, group, photo, readyMarker, maintenanceCommand, reloadMode, reloadCommand, notificationsEnabled: !!notificationsEnabled, testCommand: testCommand || '', ignoredErrorSubstring: ignoredErrorSubstring || '', urlOverride: urlOverride || '' } })
    await refresh(); editor.value = false; notify('Projeto salvo.')
  } catch (e) { notify(e) } finally { saving.value = false }
}
const notificationBusy = ref(new Set<string>())
const errorFilterProject = ref<Project | null>(null)
const errorFilterSubstring = ref('')
const errorFilterSaving = ref(false)
function advancedProject(p: Project) { errorFilterProject.value = p; errorFilterSubstring.value = p.ignoredErrorSubstring || '' }
async function saveErrorFilter() {
  if (!errorFilterProject.value) return
  errorFilterSaving.value = true
  try { await invoke('set_error_filter', { id: errorFilterProject.value.id, substring: errorFilterSubstring.value || '' }); await refresh(); await readConsole(); errorFilterProject.value = null; notify('Filtro de erros salvo.') }
  catch(e) { notify(e) } finally { errorFilterSaving.value = false }
}
async function toggleNotifications(p: Project) {
  notificationBusy.value.add(p.id)
  try { await invoke('set_notifications', { id: p.id, enabled: !p.notificationsEnabled }); await refresh() }
  catch (e) { notify(e) } finally { notificationBusy.value.delete(p.id) }
}
async function toggle(p: Project) {
  if (busy.value.has(p.id)) return
  busy.value.add(p.id)
  try { await invoke(p.running ? 'stop_project' : 'start_project', { id: p.id }); await refresh(); if (consoleId.value === p.id) await readConsole() }
  catch (e) { notify(e) }
  finally { busy.value.delete(p.id) }
}
async function remove() {
  if (!deleteTarget.value) return
  try { const id = deleteTarget.value.id; await invoke('remove_project', { id }); if (consoleId.value === id) consoleId.value = null; deleteTarget.value = null; await refresh(); notify('Projeto removido da lista. Os arquivos foram preservados.') }
  catch (e) { notify(e) }
}
async function folder(p: Project) { try { await invoke('open_folder', { id: p.id }) } catch (e) { notify(e) } }
async function openConsole(p: Project, channel: 'app' | 'maintenance' | 'reload' | 'tests' = 'app') { consoleEpoch++; consoleId.value = p.id; consoleChannel.value = channel; lines.value = []; foldedEntries.value.clear(); logAfter = 0; logFloor = 0; autoScroll.value = true; try { await readConsole() } catch (e) { notify(e) } }
function scrollBottom() { if (consoleElement.value) consoleElement.value.scrollTop = consoleElement.value.scrollHeight }
async function copyConsole() {
  try { await navigator.clipboard.writeText(lines.value.map(l => `[${new Date(l.time).toLocaleTimeString('pt-BR')}] ${stripAnsi(l.text)}`).join('\n')); copied.value = true; setTimeout(() => { copied.value = false }, 1800) }
  catch (e) { notify(e) }
}
function clearConsole() { consoleEpoch++; logFloor = logAfter; lines.value = []; foldedEntries.value.clear() }
onMounted(() => { if (native) { void initializeGroups().catch(notify); void poll() } else loading.value = false; window.addEventListener('runquor-edit-project', receiveProject); window.addEventListener('runquor-refresh', receiveRefresh); window.addEventListener('runquor-group-selection', receiveGroupSelection); clockTimer = setInterval(() => { clock.value = Date.now() }, 1000) })
onUnmounted(() => { disposed = true; clearTimeout(timer); clearInterval(clockTimer); window.removeEventListener('runquor-edit-project', receiveProject); window.removeEventListener('runquor-refresh', receiveRefresh); window.removeEventListener('runquor-group-selection', receiveGroupSelection) })
</script>

<template>
  <v-app>
    <div class="workspace" :class="{ 'vscode-layout': isVSCode }">
      <header class="topbar">
        <a class="wordmark" href="#" @click.prevent="filter = 'Todos'; query = ''; selectedGroup = null"><v-icon :icon="mdiPlay" size="20" /><h1>Runquor</h1><span class="version-label">{{ appVersion }}</span></a>
        <div class="header-counts" aria-label="Resumo dos projetos"><span>{{ projects.length }} projetos</span><span v-if="starting" class="count-starting">{{ starting }} iniciando</span><span :class="{ 'count-ready': ready > 0 }">{{ ready }} prontos</span><span>{{ projects.length - running }} parados</span></div>
        <div class="header-actions"><v-btn v-if="isVSCode && !isVSCodeSidebar" :icon="mdiDockRight" variant="text" aria-label="Fixar à direita" title="Fixar à direita" @click="dockRight" /><v-btn v-if="isVSCode" :icon="mdiOpenInNew" variant="text" aria-label="Expandir painel" title="Expandir painel" @click="expand" /><v-btn color="primary" :prepend-icon="mdiPlus" :loading="picking" @click="addProject">Adicionar projeto</v-btn><v-btn v-if="!isVSCode" :icon="isDark ? mdiWhiteBalanceSunny : mdiWeatherNight" variant="text" :aria-label="isDark ? 'Ativar tema claro' : 'Ativar tema escuro'" :title="isDark ? 'Tema claro' : 'Tema escuro'" @click="toggleTheme" /><v-btn :icon="mdiInformationOutline" variant="text" aria-label="Sobre o Runquor" title="Sobre" @click="about = true" /></div>
      </header>
      <main>
        <section class="projects-section" aria-label="Projetos">
          <div class="groups-bar"><v-tabs v-model="selectedGroup" color="primary" class="group-tabs" show-arrows density="compact"><v-tab :value="null">Todos os projetos</v-tab><v-tab v-for="group in groups" :key="group" :value="group">{{ group }}</v-tab></v-tabs><div class="group-actions"><v-btn v-if="selectedGroup" :icon="mdiPencilOutline" size="small" variant="text" aria-label="Renomear grupo" @click="editGroup(true)" /><v-btn v-if="selectedGroup" :icon="mdiDeleteOutline" size="small" variant="text" aria-label="Remover grupo" @click="groupDelete = true" /><v-btn :prepend-icon="mdiPlus" class="new-group-button" size="small" variant="flat" color="primary" aria-label="Criar grupo" @click="editGroup()">Novo grupo</v-btn></div></div>
          <div v-if="selectedGroup" class="group-membership"><strong>{{ selectedGroup }}</strong><v-btn size="small" variant="text" :prepend-icon="mdiFolderOutline" @click="addProject">Adicionar pasta</v-btn><v-btn size="small" variant="text" :prepend-icon="mdiPlus" @click="beginMove()">Adicionar existentes</v-btn></div>
          <div class="git-selection-bar"><v-btn variant="text" size="small" :prepend-icon="mdiCheckboxMultipleMarkedOutline" @click="selectingGit = !selectingGit; selectedGit = []">{{ selectingGit ? 'Cancelar seleção' : 'Selecionar projetos' }}</v-btn><template v-if="selectingGit"><span>{{ selectedGit.length }} selecionados</span><v-btn size="small" variant="text" @click="selectedGit = visible.map(p => p.id)">Selecionar visíveis</v-btn><v-btn size="small" variant="text" :prepend-icon="mdiSourceCommit" :disabled="!selectedGit.length" @click="openGit('commit', selectedGit)">Commit</v-btn><v-btn size="small" variant="text" :prepend-icon="mdiUpload" :disabled="!selectedGit.length" @click="openGit('push', selectedGit)">Push</v-btn></template></div>
          <div class="project-toolbar">
            <div class="filters" role="group" aria-label="Filtrar projetos"><button v-for="option in ['Todos', 'Iniciando', 'Prontos', 'Em execução', 'Parados']" :key="option" :class="{ selected: filter === option }" :aria-pressed="filter === option" @click="filter = option">{{ option }}</button></div>
            <v-text-field v-model="query" class="search" :prepend-inner-icon="mdiMagnify" label="Buscar projeto" hide-details density="compact" clearable @click:clear="query = ''" />
          </div>
          <v-progress-linear v-if="loading" indeterminate color="primary" class="loading-bar" />
          <div v-if="!native" class="preview-notice">Prévia · execução disponível no aplicativo Windows.</div>
          <div v-if="visible.length" class="project-grid">
            <v-card v-for="p in visible" :key="p.id" class="project-card" :class="{ 'is-ready': isReady(p), 'is-starting': p.running && !isReady(p) }">
              <div class="card-top"><v-checkbox v-if="selectingGit" v-model="selectedGit" :value="p.id" class="git-project-check" :aria-label="`Selecionar ${p.name}`" density="compact" hide-details />
                <div class="technology-icon"><img v-if="p.photo" :src="p.photo" :alt="`Foto de ${p.name}`" /><v-icon v-else :icon="icon(p.kind)" size="24" /></div>
                <div class="card-title"><h3 :title="p.name">{{ p.name }}</h3><span class="kind-label">{{ p.kind }}</span></div>
                <div class="card-status"><span v-if="nativeReady(p)" class="native-badge" title="Hot Module Replacement/ Hot Reload ativo"><v-icon :icon="mdiAutorenew" size="12" />HMR nativo</span><span class="state-pill" :class="{ active: isReady(p), starting: p.running && !isReady(p), failed: p.exitCode != null && p.exitCode !== 0 && !p.running }"><v-progress-circular v-if="p.running && !isReady(p)" indeterminate size="10" width="1.5" /><span v-else class="status-dot" />{{ stateLabel(p) }}</span></div>
                <v-btn class="notification-bell" :class="{ 'is-enabled': p.notificationsEnabled }" :icon="p.notificationsEnabled ? mdiBell : mdiBellOutline" variant="text" size="x-small" :loading="notificationBusy.has(p.id)" :aria-pressed="!!p.notificationsEnabled" :aria-label="`${p.notificationsEnabled ? 'Desativar' : 'Ativar'} notificações de ${p.name}`" :title="p.notificationsEnabled ? 'Notificações do Windows ativas: pronto e erros' : 'Ativar notificações do Windows: pronto e erros'" @click="toggleNotifications(p)" />
                <v-menu location="bottom end"><template #activator="{ props }"><v-btn v-bind="props" :icon="mdiDotsVertical" size="x-small" variant="text" :aria-label="`Opções de ${p.name}`" /></template><v-list density="compact" rounded="lg"><v-list-item :prepend-icon="mdiPencilOutline" title="Editar projeto" :disabled="p.running || p.status === 'external' || (['running', 'external'].includes(p.maintenanceStatus) || ['running', 'external'].includes(p.testStatus || ''))" @click="editProject(p)" /><v-list-item :prepend-icon="mdiTune" title="Avançado" @click="advancedProject(p)" /><v-list-item :prepend-icon="mdiFolderOutline" title="Mover para grupo" @click="beginMove(p)" /><v-list-item :prepend-icon="mdiFolderOpenOutline" title="Abrir pasta" @click="folder(p)" /><v-divider /><v-list-item :prepend-icon="mdiDeleteOutline" title="Remover da lista" :disabled="p.running || p.status === 'external' || (['running', 'external'].includes(p.maintenanceStatus) || ['running', 'external'].includes(p.testStatus || ''))" base-color="error" @click="deleteTarget = p" /></v-list></v-menu>
              </div>
              <button class="project-path" :title="p.path" @click="folder(p)"><v-icon :icon="mdiFolderOutline" size="14" /><span>{{ p.path }}</span></button>
              <button class="project-group" :title="'Mover para grupo'" :aria-label="`Grupo de ${p.name}: ${p.group || 'Sem grupo'}`" @click="beginMove(p)"><v-icon :icon="mdiFolderOutline" size="12" />{{ p.group || 'Sem grupo' }}<v-icon :icon="mdiPencilOutline" size="11" /></button>
              <div class="command-line" :title="p.command"><span>›</span><code>{{ p.command }}</code></div>
              <a v-if="p.running && p.url" class="project-url" :href="p.url" :title="`Abrir no navegador: ${p.url}`" :aria-label="`Abrir ${p.name} no navegador`" rel="noopener noreferrer" @click.prevent="openProjectUrl(p)"><v-icon :icon="mdiProjectUrl" size="12" /><span>{{ p.url }}</span></a>
              <div class="project-meta"><div v-if="p.branch" class="branch-line" :title="`Branch atual: ${p.branch}`"><v-icon :icon="mdiSourceBranch" size="14" /><span>{{ p.branch }}</span></div><v-tooltip v-if="isVSCode && p.running && p.changes?.count" :text="changesTitle(p)" max-width="360" location="top"><template #activator="{ props }"><button v-bind="props" class="change-indicator" :class="{ 'needs-restart': p.changes.needsRestart, 'reload-error': p.changes.status === 'compile-error' }" :aria-label="changesLabel(p)" @click="notify(changesTitle(p))"><v-icon :icon="p.changes.needsRestart || p.changes.status === 'compile-error' ? mdiAlertCircleOutline : mdiFileSyncOutline" size="17" /></button></template></v-tooltip><div class="runtime" :title="uptime(p)"><span>{{ uptime(p) }}</span><span v-if="p.running">PID {{ p.pid }}</span><span v-else-if="p.exitCode != null">Saída {{ p.exitCode }}</span></div></div>
              <div v-if="p.consoleActivity?.totalLines" class="console-activity" :aria-label="`Atividade do console: ${p.consoleActivity.totalLines} linhas, ${p.consoleActivity.errorCount} erros`"><span v-if="pulses[p.id]" :key="pulses[p.id].key" class="console-pulse" :class="{ error: pulses[p.id].error, 'ignored-error': pulses[p.id].ignored && !pulses[p.id].error }" aria-hidden="true" /><div class="activity-bars"><button v-for="point in p.consoleActivity.points" :key="point.order" class="activity-bar" :class="{ error: point.isError && !point.isIgnoredError, warning: point.isWarning && !point.isError && !point.isIgnoredError, 'ignored-error': point.isIgnoredError }" :style="{ height: `${Math.min(20, 4 + Math.ceil(point.characters / 12))}px` }" :title="pointTitle(point)" :aria-label="pointTitle(point)" @click="openConsole(p, point.channel)" /></div></div>
              <div class="card-actions"><v-btn class="run-button" :color="runColor(p)" :variant="p.running ? 'tonal' : 'flat'" :prepend-icon="p.running ? mdiPause : mdiPlay" :loading="busy.has(p.id)" :disabled="p.status === 'external'" :title="p.running ? 'Encerrar o projeto e seus processos filhos' : 'Executar projeto'" @click="toggle(p)">{{ p.running ? 'Encerrar' : 'Executar' }}</v-btn><v-btn class="restart-button" :icon="mdiRestart" variant="outlined" :disabled="!p.running || busy.has(p.id)" :loading="busy.has(p.id)" aria-label="Reiniciar projeto" title="Reiniciar projeto" @click="restart(p)" /><v-btn class="console-button" variant="outlined" :prepend-icon="mdiConsole" @click="openConsole(p)">Console</v-btn></div>
              <div v-if="isVSCode && p.reloadSupport && ['compile', 'restart'].includes(p.reloadSupport.mode)" class="reload-row" :class="{ failed: p.reloadStatus === 'error' }" :title="p.reloadSupport.detail"><v-icon :icon="mdiAutorenew" size="13" /><span>{{ reloadLabel(p) }}</span><v-btn v-if="p.reloadSupport.mode === 'compile'" :icon="mdiConsole" size="x-small" variant="text" aria-label="Console de recarga" @click="openConsole(p, 'reload')" /></div>
              <div class="maintenance-row"><v-btn v-if="p.maintenanceCommand" variant="text" color="primary" size="small" :prepend-icon="mdiAutoFix" :title="taskTooltip(p)" :loading="p.maintenanceStatus === 'running'" :disabled="(['running', 'external'].includes(p.maintenanceStatus) || ['running', 'external'].includes(p.testStatus || ''))" @click="maintenance(p)">Formatar</v-btn><button v-if="p.maintenanceStatus && p.maintenanceStatus !== 'idle'" class="maintenance-result" :class="p.maintenanceStatus" @click="openConsole(p, 'maintenance')">{{ taskStatus(p) }}</button><v-btn v-if="p.maintenanceStatus && p.maintenanceStatus !== 'idle'" variant="text" size="x-small" :icon="mdiConsole" aria-label="Ver console de manutenção" @click="openConsole(p, 'maintenance')" /><span v-if="p.testCommand || ['Java', 'Kotlin', 'Vue', 'Node.js'].includes(p.kind)" class="test-action" :title="p.testCommand || 'Nenhum teste configurado. Defina o comando em Editar projeto.'"><v-btn variant="text" :color="p.testStatus === 'running' ? 'primary' : undefined" size="small" :prepend-icon="p.testStatus === 'running' ? mdiStopCircleOutline : mdiTestTube" :disabled="testBlocked(p)" @click="tests(p)">{{ p.testStatus === 'running' ? 'Cancelar testes' : 'Testar' }}</v-btn></span><button v-if="testLabel(p)" class="maintenance-result test-result" :class="p.testStatus" :aria-label="`Resultado dos testes: ${testLabel(p)}`" @click="openConsole(p, 'tests')">{{ testLabel(p) }}</button><v-spacer /><v-btn variant="text" size="small" :prepend-icon="mdiSourceCommit" :aria-label="`Commit de ${p.name}`" @click="openGit('commit', [p.id])">Commit</v-btn><v-btn variant="text" size="small" :prepend-icon="mdiUpload" :aria-label="`Push de ${p.name}`" @click="openGit('push', [p.id])">Push</v-btn></div>
            </v-card>
          </div>
          <div v-else-if="!loading" class="empty-state"><v-icon :icon="projects.length ? mdiMagnify : mdiFolderOutline" size="26" /><h2>{{ projects.length ? 'Nenhum projeto encontrado' : 'Nenhum projeto cadastrado' }}</h2><v-btn v-if="isVSCode && !projects.length" variant="text" color="primary" :prepend-icon="mdiImport" @click="importDesktop">Importar do aplicativo</v-btn><v-btn v-if="projects.length" variant="text" color="primary" @click="query = ''; filter = 'Todos'; selectedGroup = null">Mostrar todos os projetos</v-btn></div>
        </section>
      </main>
    </div>

    <GitDialog v-if="gitDialog?.ids.length" :ids="gitDialog.ids" :action="gitDialog.action" @close="gitDialog = null" @updated="refresh" />
    <v-dialog v-model="editor" max-width="600" :persistent="saving">
      <v-card v-if="draft" class="dialog-card"><div class="dialog-heading"><div class="dialog-symbol"><v-icon :icon="icon(draft.kind)" /></div><v-btn :icon="mdiClose" variant="text" aria-label="Fechar edição" :disabled="saving" @click="editor = false" /></div><h2>{{ projects.some(p => p.id === draft!.id) ? 'Editar projeto' : 'Adicionar projeto' }}</h2>
        <div class="photo-editor"><div class="technology-icon" ><img v-if="draft.photo" :src="draft.photo" alt="Foto do projeto" /><v-icon v-else :icon="icon(draft.kind)" size="30" /></div><v-btn :prepend-icon="mdiImagePlusOutline" variant="tonal" size="small" :loading="photoLoading" @click="photoInput?.click()">Adicionar foto</v-btn><v-btn v-if="draft.photo" variant="text" size="small" @click="draft.photo = ''">Remover foto</v-btn><input ref="photoInput" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Foto do projeto" hidden @change="choosePhoto" /></div>
        <v-form @submit.prevent="save"><v-text-field v-model="draft.name" label="Nome do projeto" autofocus maxlength="100" :rules="[v => !!v?.trim() || 'Informe um nome']" /><v-text-field v-model="draft.path" label="Pasta do projeto" :prepend-inner-icon="mdiFolderOutline" readonly /><v-select v-model="draft.kind" :items="['Vue', 'Java', 'Kotlin', 'Node.js', 'Outro']" label="Tecnologia" /><v-text-field v-model="draft.command" label="Comando de execução" :prepend-inner-icon="mdiConsole" placeholder="npm run dev" :rules="[v => !!v?.trim() || 'Informe o comando']" hint="Executado nesta pasta pelo cmd do Windows. Você pode ajustar livremente." persistent-hint />
          <v-select v-model="draft.group" :items="[{ title: 'Sem grupo', value: '' }, ...groups.map(g => ({ title: g, value: g }))]" label="Grupo" /><v-btn class="new-group-button" variant="flat" size="small" color="primary" :prepend-icon="mdiPlus" @click="editGroup(false, 'editor')">Novo grupo</v-btn>
          <v-text-field v-model="draft.readyMarker" label="Marcador de prontidão (opcional)" maxlength="500" placeholder="Ex.: SERVICE_READY" hint="Texto literal no log. Vazio: detectar Spring Boot, Vite, Vue CLI e Nuxt automaticamente." persistent-hint />
          <v-text-field v-model="draft.urlOverride" class="mt-3" label="URL do projeto (opcional)" placeholder="http://localhost:8080/api" hint="Vazio: detectar nos logs. Preencha para usar um endereço específico." persistent-hint />
          <v-text-field v-model="draft.testCommand" class="mt-5" label="Comando de testes (opcional)" :prepend-inner-icon="mdiTestTube" placeholder=".\gradlew.bat test --no-daemon" hint="Detectado automaticamente. Deixe vazio para usar Maven, Gradle ou o script de testes do package.json." persistent-hint />
          <v-text-field v-model="draft.maintenanceCommand" class="mt-5" label="Comando de manutenção (opcional)" :prepend-inner-icon="mdiAutoFix" placeholder=".\gradlew.bat spotlessApply --no-daemon" hint="Spotless Apply, script de formatação ou lint com correção. Ação manual, com console próprio." persistent-hint />
          <template v-if="isVSCode"><v-select v-model="draft.reloadMode" class="mt-5" label="Recarga ao salvar no VS Code" :items="[{ title: 'Automática (detectar suporte)', value: 'auto' }, { title: 'Desativada', value: 'off' }, { title: 'Nativa do projeto (HMR / watcher)', value: 'native' }, { title: 'Compilar / executar comando de recarga', value: 'compile' }, { title: 'Reiniciar processo ao salvar', value: 'restart' }]" hint="Atua somente em projetos já iniciados nesta janela." persistent-hint /><v-text-field v-if="['auto', 'compile'].includes(draft.reloadMode)" v-model="draft.reloadCommand" class="mt-3" label="Comando de recarga / compilação (opcional)" placeholder=".\gradlew.bat classes --no-daemon" hint="Vazio: detectar Gradle/Maven. Spring precisa de DevTools ativo." persistent-hint /></template>
          <div class="command-help"><v-icon :icon="mdiInformationOutline" size="19" /><span>Gradle: <code>.\gradlew.bat bootRun --no-daemon</code><br />Maven: <code>.\mvnw.cmd spring-boot:run</code><br />Vue: <code>npm run dev</code> · Manutenção: <code>npm run format</code></span></div>
          <div class="dialog-actions"><v-btn variant="text" :disabled="saving" @click="editor = false">Cancelar</v-btn><v-btn type="submit" color="primary" :disabled="!draftValid || photoLoading" :loading="saving" :prepend-icon="mdiCheck">Salvar projeto</v-btn></div>
        </v-form>
      </v-card>
    </v-dialog>

    <v-dialog v-model="moveDialog" max-width="500" :persistent="moveSaving"><v-card class="dialog-card"><h2>{{ bulkGroup ? 'Adicionar projetos ao grupo' : 'Mover para grupo' }}</h2><v-select v-model="moveGroup" :items="[{ title: 'Sem grupo', value: '' }, ...groups.map(g => ({ title: g, value: g }))]" label="Grupo de destino" /><v-btn class="new-group-button" size="small" variant="flat" color="primary" :prepend-icon="mdiPlus" @click="editGroup(false, 'move')">Novo grupo</v-btn><v-select v-if="bulkGroup" v-model="moveIds" :items="projects.filter(p => p.group !== moveGroup).map(p => ({ title: p.name, value: p.id, subtitle: p.path }))" label="Projetos existentes" multiple chips closable-chips /><div class="dialog-actions"><v-btn variant="text" :disabled="moveSaving" @click="moveDialog = false">Cancelar</v-btn><v-btn color="primary" :loading="moveSaving" :disabled="!moveIds.length" @click="saveMove">{{ bulkGroup ? 'Adicionar ao grupo' : 'Mover projeto' }}</v-btn></div></v-card></v-dialog>
    <v-dialog v-model="groupDialog" max-width="440" :persistent="groupSaving"><v-card class="dialog-card"><h2>{{ groupOriginal ? 'Renomear grupo' : 'Criar grupo' }}</h2><v-form @submit.prevent="saveGroup"><v-text-field v-model="groupName" label="Nome do grupo" maxlength="80" autofocus /><div class="dialog-actions"><v-btn variant="text" :disabled="groupSaving" @click="groupDialog = false">Cancelar</v-btn><v-btn type="submit" color="primary" :loading="groupSaving" :disabled="!groupName.trim()">Salvar grupo</v-btn></div></v-form></v-card></v-dialog>
    <v-dialog v-model="groupDelete" max-width="440"><v-card class="dialog-card"><h2>Remover o grupo?</h2><p class="dialog-description">Os projetos de {{ selectedGroup }} continuarão em “Todos os projetos”, sem vínculo com um grupo. Seus arquivos e suas execuções serão preservados.</p><div class="dialog-actions"><v-btn variant="text" @click="groupDelete = false">Cancelar</v-btn><v-btn color="error" @click="removeGroup">Remover grupo</v-btn></div></v-card></v-dialog>

    <v-dialog :model-value="!!deleteTarget" max-width="440" @update:model-value="!$event && (deleteTarget = null)"><v-card class="dialog-card"><v-icon :icon="mdiDeleteOutline" color="error" size="32" class="mb-4" /><h2>Remover projeto?</h2><p class="dialog-description">{{ deleteTarget?.name }} será removido da lista. A pasta e os arquivos do projeto serão preservados.</p><div class="dialog-actions"><v-btn variant="text" @click="deleteTarget = null">Cancelar</v-btn><v-btn color="error" @click="remove">Remover da lista</v-btn></div></v-card></v-dialog>

    <v-dialog :model-value="!!consoleId" :fullscreen="isVSCodeSidebar" max-width="1100" @update:model-value="!$event && (consoleId = null)">
      <v-card class="console-dialog" :class="{ 'console-sidebar': isVSCodeSidebar }" :style="consoleStyle"><div class="console-header"><div class="console-title"><div class="console-symbol"><v-icon :icon="consoleChannel === 'app' ? mdiConsole : consoleChannel === 'tests' ? mdiTestTube : mdiAutoFix" /></div><div><h2>{{ consoleProject?.name }}</h2><span>{{ consoleChannel === 'app' ? 'Console de execução' : consoleChannel === 'reload' ? 'Console de recarga' : consoleChannel === 'tests' ? 'Console de testes' : 'Console de manutenção' }} <span class="console-state">• {{ consoleProject ? consoleChannel === 'app' ? stateLabel(consoleProject) : consoleChannel === 'reload' ? reloadLabel(consoleProject) : consoleChannel === 'tests' ? testLabel(consoleProject) : taskStatus(consoleProject) || 'Aguardando' : '' }}</span></span></div></div><v-btn :icon="mdiClose" variant="text" aria-label="Fechar console" @click="consoleId = null" /></div>
        <div v-if="consoleProject" class="console-channel-tabs"><v-btn v-if="consoleProject.testCommand || consoleProject.testStatus && consoleProject.testStatus !== 'idle'" variant="text" :color="consoleChannel === 'tests' ? 'primary' : undefined" size="small" @click="openConsole(consoleProject!, 'tests')">Testes</v-btn><v-btn variant="text" :color="consoleChannel === 'app' ? 'primary' : undefined" size="small" @click="openConsole(consoleProject!, 'app')">Aplicação</v-btn><v-btn v-if="consoleProject.maintenanceCommand" variant="text" :color="consoleChannel === 'maintenance' ? 'primary' : undefined" size="small" @click="openConsole(consoleProject!, 'maintenance')">Manutenção</v-btn><v-btn v-if="isVSCode && consoleProject.reloadSupport?.mode === 'compile'" variant="text" :color="consoleChannel === 'reload' ? 'primary' : undefined" size="small" @click="openConsole(consoleProject!, 'reload')">Recarga</v-btn></div>
        <div class="console-toolbar"><code>› {{ consoleChannel === 'app' ? consoleProject?.command : consoleChannel === 'reload' ? consoleProject?.reloadSupport?.command : consoleChannel === 'tests' ? consoleProject?.testCommand : consoleProject?.maintenanceCommand }}</code><div><v-btn size="small" variant="text" :prepend-icon="copied ? mdiCheck : mdiContentCopy" @click="copyConsole">{{ copied ? 'Copiado' : 'Copiar' }}</v-btn><v-btn size="small" variant="text" @click="clearConsole">Limpar</v-btn></div></div>
        <div class="console-view-controls" aria-label="Visualização do console"><div class="console-font-controls"><v-btn size="x-small" variant="text" aria-label="Diminuir fonte do console" title="Diminuir fonte" @click="adjustConsoleFont(-1)">A−</v-btn><v-btn size="x-small" variant="text" aria-label="Aumentar fonte do console" title="Aumentar fonte" @click="adjustConsoleFont(1)">A+</v-btn></div><v-btn size="x-small" variant="text" :aria-pressed="showLogMetadata" title="Mostrar horário e canal de cada linha" @click="showLogMetadata = !showLogMetadata">Horários</v-btn><v-btn size="x-small" variant="text" :aria-pressed="wrapConsole" @click="wrapConsole = !wrapConsole">Quebrar linhas</v-btn><v-btn size="x-small" variant="text" title="Recolher mensagens repetidas e stack traces" @click="foldAll(true)">Recolher</v-btn><v-btn size="x-small" variant="text" title="Expandir mensagens repetidas e stack traces" @click="foldAll(false)">Expandir</v-btn></div>
        <div ref="consoleElement" class="console-output" :class="{ 'show-metadata': showLogMetadata, 'no-wrap': !wrapConsole }" role="log" aria-label="Saída do projeto" tabindex="0"><div v-if="!lines.length" class="console-empty"><v-icon :icon="mdiConsole" size="26" /><p>{{ consoleChannel === 'tests' ? 'Execute os testes para acompanhar a saída por aqui.' : consoleProject?.running ? 'Aguardando a saída do processo…' : 'Execute o projeto para acompanhar a saída por aqui.' }}</p></div>
          <div v-for="entry in consoleEntries" :key="entry.key" class="log-entry" :class="{ 'is-collapsed': entryCollapsed(entry), 'entry-error': entry.error, 'entry-ignored-error': entry.ignoredError }">
            <div class="log-line log-header" :class="[entry.header.stream, { 'log-error': entry.error, 'log-warning': entry.header.isWarning && !entry.error && !entry.ignoredError, 'log-ignored-error': entry.ignoredError }]">
              <button v-if="entry.foldable" class="log-fold" :aria-expanded="!entryCollapsed(entry)" :aria-label="`${entryCollapsed(entry) ? 'Expandir' : 'Recolher'} mensagem: ${entry.lines.length} linhas`" :title="`${entry.lines.length} linhas${entry.occurrences > 1 ? ` · ${entry.occurrences} ocorrências` : ''}`" @click="toggleEntry(entry)"><v-icon :icon="entryCollapsed(entry) ? mdiChevronRight : mdiChevronDown" size="13" /><span>{{ entry.occurrences > 1 ? `×${entry.occurrences}` : entry.lines.length }}</span></button><span v-else class="log-marker" aria-hidden="true" />
              <time v-if="showLogMetadata">{{ new Date(entry.header.time).toLocaleTimeString('pt-BR') }}</time><span v-if="showLogMetadata" class="log-stream">{{ entry.ignoredError ? 'IGN' : entry.error ? 'ERR' : entry.header.stream === 'system' ? 'SYS' : 'OUT' }}</span><span class="log-text" :title="logTitle(entry.header)">{{ stripAnsi(entry.header.text) }}</span>
            </div>
            <div v-if="entry.foldable && !entryCollapsed(entry)" class="log-details"><div v-for="line in entry.lines.slice(1)" :key="line.seq" class="log-line" :class="[line.stream, { 'log-error': lineError(line), 'log-warning': line.isWarning && !lineError(line) && !line.isIgnoredError, 'log-ignored-error': line.isIgnoredError }]"><time v-if="showLogMetadata">{{ new Date(line.time).toLocaleTimeString('pt-BR') }}</time><span v-if="showLogMetadata" class="log-stream">{{ line.isIgnoredError ? 'IGN' : lineError(line) ? 'ERR' : line.stream === 'system' ? 'SYS' : 'OUT' }}</span><span class="log-text" :title="logTitle(line)">{{ stripAnsi(line.text) }}</span></div></div>
          </div>
        </div>
        <div class="console-footer"><v-btn v-if="consoleProject && consoleChannel === 'tests'" :color="consoleProject.testStatus === 'running' ? 'primary' : undefined" :prepend-icon="consoleProject.testStatus === 'running' ? mdiStopCircleOutline : mdiTestTube" :disabled="testBlocked(consoleProject)" @click="tests(consoleProject)">{{ consoleProject.testStatus === 'running' ? 'Cancelar testes' : 'Executar testes' }}</v-btn><v-checkbox v-model="autoScroll" label="Acompanhar" aria-label="Acompanhar saída" hide-details density="compact" color="primary" @update:model-value="$event && scrollBottom()" /><span class="line-count">{{ lines.length }} / 2.000 linhas</span><v-btn :icon="mdiArrowDown" size="small" variant="text" aria-label="Ir para o final do console" @click="scrollBottom" /><v-btn v-if="consoleProject && consoleChannel === 'app'" :color="runColor(consoleProject)" :prepend-icon="consoleProject.running ? mdiPause : mdiPlay" :loading="busy.has(consoleProject.id)" :disabled="consoleProject.status === 'external'" @click="toggle(consoleProject)">{{ consoleProject.running ? 'Encerrar' : 'Executar' }}</v-btn><v-btn v-if="consoleProject && consoleChannel === 'app'" :icon="mdiRestart" variant="outlined" aria-label="Reiniciar projeto" title="Reiniciar projeto" :disabled="!consoleProject.running || busy.has(consoleProject.id)" @click="restart(consoleProject)" /><v-btn v-if="consoleProject && consoleChannel === 'reload'" color="primary" :prepend-icon="mdiAutorenew" :disabled="!consoleProject.running" @click="reloadNow(consoleProject)">{{ consoleProject.reloadStatus === 'running' ? 'Cancelar compilação' : 'Recompilar' }}</v-btn><v-btn v-if="consoleProject && consoleChannel === 'maintenance'" color="primary" :prepend-icon="consoleProject.maintenanceStatus === 'running' ? mdiPause : mdiAutoFix" @click="consoleProject.maintenanceStatus === 'running' ? stopMaintenance(consoleProject) : maintenance(consoleProject)">{{ consoleProject.maintenanceStatus === 'running' ? 'Cancelar tarefa' : 'Executar manutenção' }}</v-btn></div>
      </v-card>
    </v-dialog>

    <v-dialog :model-value="!!errorFilterProject" max-width="520" @update:model-value="!$event && !errorFilterSaving && (errorFilterProject = null)">
      <v-card class="dialog-card"><h2>Avançado</h2><p class="dialog-description">{{ errorFilterProject?.name }}</p><v-form @submit.prevent="saveErrorFilter"><v-text-field v-model="errorFilterSubstring" label="Ignorar erros que contenham" maxlength="500" clearable hint="Texto literal, sem diferenciar maiúsculas/minúsculas. Vazio desativa. Erros correspondentes ficam laranjas e não notificam." persistent-hint /><div class="dialog-actions"><v-btn variant="text" :disabled="errorFilterSaving" @click="errorFilterProject = null">Cancelar</v-btn><v-btn type="submit" color="primary" :loading="errorFilterSaving">Salvar filtro</v-btn></div></v-form></v-card>
    </v-dialog>
    <v-dialog v-model="about" max-width="470"><v-card class="dialog-card"><div class="dialog-symbol mb-5"><v-icon :icon="mdiPlay" /></div><h2>Runquor <span class="about-version">{{ appVersion }}</span></h2><p class="about-body">Organize suas pastas em abas e dê play. O estado “Pronto” depende do log de inicialização ou de um marcador configurado por você. Spotless e formatação têm console e resultado próprios.</p><p class="about-note"><v-icon :icon="mdiStopCircleOutline" size="19" /> Ao fechar o Runquor, os projetos e as tarefas iniciadas por ele são encerrados.</p><div class="dialog-actions"><v-btn color="primary" @click="about = false">Entendi</v-btn></div></v-card></v-dialog>
    <v-snackbar v-model="snackbar" :timeout="6500" color="surface" rounded="lg">{{ notification }}<template #actions><v-btn :icon="mdiClose" variant="text" size="small" aria-label="Fechar aviso" @click="snackbar = false" /></template></v-snackbar>
  </v-app>
</template>

<style scoped>
.git-selection-bar{display:flex;align-items:center;gap:4px;flex-wrap:wrap;margin:2px 0 6px;font-size:11px}.git-project-check{flex:0 0 26px}.git-project-check :deep(.v-selection-control){min-height:28px}.maintenance-row>.v-btn{font-size:10px;padding:0 4px;min-width:0;height:26px}
</style>

<style scoped>
.project-url{display:flex;align-items:center;gap:5px;font-size:11px;line-height:20px;margin-top:3px;color:var(--vscode-textLink-foreground,rgb(var(--v-theme-primary)));text-decoration:none;min-width:0}.project-url span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.project-url:hover{text-decoration:underline;color:var(--vscode-textLink-activeForeground,rgb(var(--v-theme-primary)))}
</style>
