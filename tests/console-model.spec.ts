import { expect, test } from '@playwright/test'
import { groupConsole, type ConsoleLine } from '../src/console-model'

function lines(texts: string[]): ConsoleLine[] { return texts.map((text, seq) => ({ seq: seq + 1, time: seq * 1000, stream: 'stdout', text })) }
test('agrupa stack trace com causa e repetições consecutivas, preservando todas as linhas', () => {
  const input = lines(['2026-12-21T11:00:00.000-03:00 ERROR Database unavailable', 'java.sql.SQLException: unavailable', '    at example.Database.connect(Database.kt:8)', 'Caused by: java.io.IOException: timeout', '2026-12-21T11:00:01.000-03:00 ERROR Database unavailable', 'java.sql.SQLException: unavailable', '    at example.Database.connect(Database.kt:8)', 'Caused by: java.io.IOException: timeout'])
  const entries = groupConsole(input)
  expect(entries).toHaveLength(1)
  expect(entries[0]!.occurrences).toBe(2)
  expect(entries[0]!.lines).toEqual(input)
  expect(entries[0]!.foldable).toBe(true)
  expect(entries[0]!.key).toBe(1)
})
test('não mistura mensagens distintas, repetições separadas ou eventos de sistema', () => {
  const input = lines(['INFO request 200', 'INFO request 400', 'INFO request 200', '    continuation', '    system event', 'INFO request 200'])
  input[4]!.stream = 'system'
  const entries = groupConsole(input)
  expect(entries).toHaveLength(5)
  expect(entries.map(entry => entry.occurrences)).toEqual([1, 1, 1, 1, 1])
  expect(entries[2]!.lines).toHaveLength(2)
  expect(entries[3]!.header.stream).toBe('system')
  expect(entries.flatMap(entry => entry.lines)).toEqual(input)
})
test('erros ignorados preservam o bloco e não assumem aparência de erro ativo', () => {
  const input = lines(['2026-12-29T12:00:00 ERROR Expected timeout', '    at example.Api.run(Api.kt:1)', '2026-12-29T12:00:01 ERROR Genuine failure'])
  input[0] = { ...input[0]!, isIgnoredError: true, isError: false }
  input[1] = { ...input[1]!, isIgnoredError: true, isError: false }
  input[2] = { ...input[2]!, isError: true }
  const entries = groupConsole(input)
  expect(entries).toHaveLength(2)
  expect(entries[0]!.ignoredError).toBe(true)
  expect(entries[0]!.error).toBe(false)
  expect(entries[0]!.lines).toHaveLength(2)
  expect(entries[1]!.ignoredError).toBe(false)
  expect(entries[1]!.error).toBe(true)
})
