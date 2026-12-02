import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, vi } from 'vitest'

vi.mock('../src/main/logger', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  redact: (s: string) => s
}))

import { Importer } from '../src/main/library/importer'
import { LibraryService } from '../src/main/library/service'

/**
 * Manual check of the auto-tagger against a real music folder (read only, nothing is copied).
 * Run with: DND_REAL_FOLDER="C:\path\to\folder" npx vitest run tests/real-folder.test.ts
 */
const folder = process.env.DND_REAL_FOLDER

describe.runIf(!!folder && existsSync(folder))('real folder scan', () => {
  it('prints the suggestions', async () => {
    const work = mkdtempSync(join(tmpdir(), 'dnd-real-'))
    const library = new LibraryService({
      userData: work,
      settingsFile: join(work, 's.json'),
      tokenFile: join(work, 't.bin'),
      logsDir: work,
      libraryRoot: work,
      libraryFile: join(work, 'library.json'),
      filesDir: join(work, 'files'),
      defaultLibrary: join(__dirname, '..', 'resources', 'default-library')
    })
    const scan = await new Importer(library, library as never).scan([folder!], { language: 'en', fallback: { type: 'none' } }, () => undefined)
    const tabName = (t: { type: string; tabId?: string; name?: string }) =>
      t.type === 'existing' ? t.tabId!.replace('builtin.', '') : t.type === 'new' ? `NEW:${t.name}` : '-'
    const lines = scan.items.map(
      (i) =>
        `${i.relPath.padEnd(58).slice(0, 58)} | ${i.suggestion.kind.padEnd(8)} | ${tabName(i.suggestion.tab).padEnd(22)} | ${i.suggestion.kind === 'sfx' ? i.suggestion.sfxCategory : ''} | ${i.suggestion.title} | ${i.errorCode ?? ''}${i.duplicateOf ? `DUP:${i.duplicateOf}` : ''}`
    )
    writeFileSync(process.env.DND_REAL_OUT ?? join(tmpdir(), 'dnd-real-scan.txt'), lines.join('\n'))
    const summary: Record<string, number> = {}
    for (const i of scan.items) summary[`${i.suggestion.kind}:${tabName(i.suggestion.tab)}`] = (summary[`${i.suggestion.kind}:${tabName(i.suggestion.tab)}`] ?? 0) + 1
    writeFileSync((process.env.DND_REAL_OUT ?? join(tmpdir(), 'dnd-real-scan.txt')) + '.summary.json', JSON.stringify(summary, null, 1))
    library.flush()
    rmSync(work, { recursive: true, force: true })
  }, 600_000)
})
