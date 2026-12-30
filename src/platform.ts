import { invoke as tauriInvoke, isTauri as tauriAvailable } from '@tauri-apps/api/core'

declare global {
  interface Window {
    __RUNQUOR_ENV__?: { platform: string; dark: boolean; compact: boolean; version?: string }
    acquireVsCodeApi?: () => { postMessage(message: unknown): void }
  }
}
export const isVSCode = window.__RUNQUOR_ENV__?.platform === 'vscode'
export const isVSCodeSidebar = isVSCode && window.__RUNQUOR_ENV__?.compact === true
export const appVersion = isVSCode ? window.__RUNQUOR_ENV__?.version || '0.16.1' : '0.16.1'
const api = isVSCode ? window.acquireVsCodeApi?.() : undefined
let sequence = 0
const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
window.addEventListener('message', event => {
  const message = event.data
  if (message?.type === 'runquor:edit-project') window.dispatchEvent(new CustomEvent('runquor-edit-project', { detail: message.project }))
  if (message?.type === 'runquor:refresh') window.dispatchEvent(new CustomEvent('runquor-refresh'))
  if (message?.type === 'runquor:group-selection' && (message.group === null || typeof message.group === 'string')) window.dispatchEvent(new CustomEvent('runquor-group-selection', { detail: message.group }))
  if (message?.type === 'runquor:theme') {
    if (window.__RUNQUOR_ENV__) window.__RUNQUOR_ENV__.dark = message.dark
    window.dispatchEvent(new CustomEvent('runquor-theme', { detail: message.dark }))
  }
  if (message?.type !== 'runquor:response') return
  const request = pending.get(message.id)
  if (!request) return
  clearTimeout(request.timer); pending.delete(message.id)
  if (message.error) request.reject(new Error(message.error))
  else request.resolve(message.result)
})
export function isTauri() { return isVSCode || tauriAvailable() }
export function invoke<T = unknown>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (!isVSCode) return tauriInvoke<T>(command, args)
  return new Promise<T>((resolve, reject) => {
    if (!api) { reject(new Error('A ponte do VS Code não está disponível.')); return }
    const id = ++sequence
    // Vue may supply reactive proxies, which MessagePort cannot structured-clone.
    // The host protocol accepts JSON data only; normalize before registering a request.
    const message = JSON.parse(JSON.stringify({ type: 'runquor:request', id, command, args }))
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('A operação demorou mais que o esperado.')); }, 120_000)
    pending.set(id, { resolve: resolve as (value: unknown) => void, reject, timer })
    try { api.postMessage(message) }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error) }
  })
}
