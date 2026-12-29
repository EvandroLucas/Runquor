import path from 'node:path'

const extensions = new Set(['.java', '.kt', '.kts', '.vue', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.css', '.scss', '.sass', '.less', '.html', '.json', '.xml', '.yaml', '.yml', '.properties', '.sql', '.graphql', '.py', '.cs', '.csproj', '.fs', '.rs', '.go', '.toml', '.gradle', '.dart', '.rb', '.php', '.c', '.cpp', '.h', '.hpp', '.ex', '.exs', '.clj', '.cljs', '.swift', '.svelte', '.astro', '.ejs', '.hbs', '.mustache', '.conf', '.ini', '.cfg', '.sh', '.bat', '.cmd', '.ps1', '.lua', '.r', '.jl', '.scala', '.groovy', '.svg', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.wasm', '.jar', '.lock', '.lockb'])
const ignored = new Set(['.git', '.gradle', '.kotlin', '.idea', '.vscode', 'node_modules', 'build', 'target', 'dist', 'out', '.nuxt', '.next', '.output', '.svelte-kit', '.turbo', '.cache', 'logs', 'tmp', 'temp', 'coverage', '.venv', 'venv', '__pycache__', 'bin', 'obj'])
const dependencyFiles = new Set(['requirements.txt', 'pipfile', 'pipfile.lock', 'pyproject.toml', 'poetry.lock', 'uv.lock', 'go.mod', 'go.sum', 'cargo.toml', 'cargo.lock', 'composer.json', 'composer.lock', 'gemfile', 'gemfile.lock'])
export function relativeFile(root: string, file: string) {
  const relative = path.relative(root, file)
  return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative) ? relative : null
}
export function ignoredProjectDirectory(name: string) { return ignored.has(name.toLowerCase()) }
export function relevantFile(root: string, file: string) {
  const relative = relativeFile(root, file)
  if (!relative || relative.split(path.sep).some(part => ignored.has(part.toLowerCase()))) return false
  const name = path.basename(file).toLowerCase()
  const extension = path.extname(file).toLowerCase()
  const source = /^(src|resources|templates|public|static)(?:[\\/]|$)/i.test(relative)
  return extensions.has(extension) || dependencyFiles.has(name) || name === '.env' || name.startsWith('.env.') || ['dockerfile', 'makefile'].includes(name) || (source && (extension === '.txt' || extension === ''))
}
export function restartFile(root: string, file: string) {
  const name = path.basename(file).toLowerCase()
  const relative = relativeFile(root, file)?.replaceAll('\\', '/').toLowerCase()
  return dependencyFiles.has(name) || name === '.env' || name.startsWith('.env.') || ['package.json', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts', 'gradle.properties', 'gradle-wrapper.properties', 'gradle-wrapper.jar', 'dockerfile'].includes(name) || relative === 'gradle/libs.versions.toml'
}
