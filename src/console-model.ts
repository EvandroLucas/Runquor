export interface ConsoleLine { seq: number; time: number; stream: string; text: string; isIgnoredError?: boolean; isWarning?: boolean; isError?: boolean }
export interface ConsoleEntry { key: number; header: ConsoleLine; lines: ConsoleLine[]; occurrences: number; error: boolean; ignoredError: boolean; foldable: boolean }
export function stripAnsi(text: string) { return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '') }
export function lineError(line: ConsoleLine) { return line.isIgnoredError ? false : line.isError ?? line.stream === 'stderr' }

function continuation(text: string) {
  const clean = stripAnsi(text)
  // A timestamped message starts a new entry, even when the logger indents it.
  if (/^\s*\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(clean)) return false
  return /^\s+\S/.test(clean) || /^(?:Caused by:|Suppressed:|\.{3} \d+ (?:more|common frames omitted)|[\w.$]+(?:Exception|Error)(?::|$))/.test(clean)
}
function signature(lines: ConsoleLine[]) {
  return lines.map(line => `${line.stream}:${lineError(line)}:${!!line.isIgnoredError}:${stripAnsi(line.text).replace(/^\s*\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\s*/, '')}`).join('\n')
}
export function groupConsole(lines: ConsoleLine[]): ConsoleEntry[] {
  const messages: ConsoleLine[][] = []
  for (const line of lines) {
    const previous = messages.at(-1)
    if (previous && line.stream !== 'system' && previous[0]!.stream !== 'system' && continuation(line.text)) previous.push(line)
    else messages.push([line])
  }
  const entries: ConsoleEntry[] = []
  let previousSignature = ''
  for (const message of messages) {
    const key = signature(message)
    const previous = entries.at(-1)
    if (previous && key === previousSignature) {
      previous.lines.push(...message); previous.occurrences++; previous.foldable = true
    } else {
      entries.push({ key: message[0]!.seq, header: message[0]!, lines: [...message], occurrences: 1, error: message.some(lineError), ignoredError: message.some(line => line.isIgnoredError) && !message.some(lineError), foldable: message.length > 1 })
    }
    previousSignature = key
  }
  return entries
}
