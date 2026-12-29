import { createApp } from 'vue'
import { createVuetify } from 'vuetify'
import { aliases, mdi } from 'vuetify/iconsets/mdi-svg'
import { pt } from 'vuetify/locale'
import 'vuetify/styles'
import '@fontsource-variable/lexend'
import App from './App.vue'
import './style.css'
import './vscode.css'
import './console.css'
import { isVSCode, isVSCodeSidebar } from './platform'

const savedTheme = localStorage.getItem('runquor-theme')
const dark = isVSCode ? !!window.__RUNQUOR_ENV__?.dark : savedTheme ? savedTheme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
const vuetify = createVuetify({
  locale: { locale: 'pt', messages: { pt } },
  icons: { defaultSet: 'mdi', aliases, sets: { mdi } },
  theme: {
    defaultTheme: dark ? 'dark' : 'light',
    themes: {
      dark: { dark: true, colors: { primary: '#b2a0ff', background: '#14151b', surface: '#1d1e27', 'surface-variant': '#292a36', secondary: '#b2a0ff', success: '#35d575', warning: '#eab957', error: '#ff959d' } },
      light: { dark: false, colors: { primary: '#6951cc', background: '#f5f5fa', surface: '#ffffff', 'surface-variant': '#ebeaf4', secondary: '#6951cc', success: '#16a34a', warning: '#a66b12', error: '#c5384a' } },
    },
  },
  defaults: {
    VBtn: { rounded: 'lg', elevation: 0, style: 'text-transform: none; letter-spacing: 0' },
    VTextField: { variant: 'outlined', rounded: 'lg', color: 'primary', density: 'compact' },
    VSelect: { variant: 'outlined', rounded: 'lg', color: 'primary', density: 'compact' },
    VCard: { rounded: 'xl', elevation: 0 },
  },
})
if (isVSCode) {
  const syncTheme = () => {
    const name = window.__RUNQUOR_ENV__?.dark ? 'dark' : 'light'
    const styles = getComputedStyle(document.body)
    const variables: Record<string, string[]> = {
      background: [isVSCodeSidebar ? '--vscode-sideBar-background' : '--vscode-editor-background'],
      surface: [isVSCodeSidebar ? '--vscode-sideBar-background' : '--vscode-editor-background'],
      'surface-variant': ['--vscode-editorWidget-background'],
      'on-background': [isVSCodeSidebar ? '--vscode-sideBar-foreground' : '--vscode-editor-foreground', '--vscode-foreground'],
      'on-surface': [isVSCodeSidebar ? '--vscode-sideBar-foreground' : '--vscode-editor-foreground', '--vscode-foreground'],
      'on-surface-variant': ['--vscode-editorWidget-foreground', '--vscode-foreground'],
      // Text accents must stay readable even when the theme uses dark button fills.
      primary: ['--vscode-textLink-foreground', '--vscode-focusBorder'],
      'on-primary': ['--vscode-button-foreground'],
      success: ['--vscode-testing-iconPassed', '--vscode-terminal-ansiGreen'],
      warning: ['--vscode-editorWarning-foreground', '--vscode-terminal-ansiYellow'],
      error: ['--vscode-errorForeground', '--vscode-editorError-foreground'],
    }
    for (const [color, candidates] of Object.entries(variables)) {
      const value = candidates.map(variable => styles.getPropertyValue(variable).trim()).find(Boolean)
      if (value) vuetify.theme.themes.value[name]!.colors[color] = value
    }
    vuetify.theme.change(name)
  }
  syncTheme()
  let frame = 0
  const scheduleTheme = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(syncTheme) }
  window.addEventListener('runquor-theme', scheduleTheme)
  // VS Code injects CSS variables and body theme attributes independently of our bridge.
  new MutationObserver(scheduleTheme).observe(document.body, { attributes: true, attributeFilter: ['class', 'style', 'data-vscode-theme-id', 'data-vscode-theme-kind'] })
  new MutationObserver(scheduleTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  const hostStyle = (node: Node) => {
    const element = node instanceof Element ? node : node.parentElement
    return element?.closest('style')?.textContent?.includes('--vscode-')
  }
  new MutationObserver(records => {
    if (records.some(record => hostStyle(record.target) || [...record.addedNodes].some(hostStyle))) scheduleTheme()
  }).observe(document.head, { childList: true, subtree: true, characterData: true })
  document.documentElement.classList.add('runquor-vscode')
}
createApp(App).use(vuetify).mount('#app')
