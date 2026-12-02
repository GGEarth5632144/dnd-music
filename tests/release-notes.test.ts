import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false }, net: {} }))
vi.mock('electron-updater', () => ({ autoUpdater: {} }))
vi.mock('../src/main/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

const { markdownNotesText, releaseNotesText } = await import('../src/main/updater')

/*
 * Versions 2.0.1 and 2.1.0 show the release notes in a box that cannot scroll: longer notes spill over the
 * "later" and "update now" buttons and nobody can get past the update screen. Those versions show the notes of
 * whatever release is newest, so every release from now on has to fit their box: about 10 lines of 50 characters.
 * The estimate below is on the safe side (40 characters a line, a blank line between every markdown line).
 */
const CHARS_PER_LINE = 40
const MAX_LINES = 8

function screenLines(markdown: string): number {
  const blocks = markdown
    .split('\n')
    .map((line) =>
      line
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/[*_`#>]/g, '')
        .trim()
    )
    .filter(Boolean)
  return blocks.reduce((sum, block) => sum + Math.ceil([...block].length / CHARS_PER_LINE), 0) + Math.max(0, blocks.length - 1)
}

describe('release notes', () => {
  const dir = join(__dirname, '..', 'release-notes')

  // `<tag>.full.md` is only read by versions after 2.1.0, which scroll; the short `<tag>.md` is the GitHub body.
  it.each(readdirSync(dir).filter((f) => f.endsWith('.md') && !f.endsWith('.full.md')))('%s fits the update screen of 2.0.1 and 2.1.0', (file) => {
    expect(screenLines(readFileSync(join(dir, file), 'utf8'))).toBeLessThanOrEqual(MAX_LINES)
  })

  it('turns GitHub HTML into compact text', () => {
    const html = '<h2>New</h2>\n<p><strong>Scenes</strong></p>\n<ul>\n<li>One &amp; two</li>\n<li>Three</li>\n</ul>\n<p>End<br>line</p>'
    expect(releaseNotesText(html)).toBe('New\n\nScenes\n\n- One & two\n- Three\n\nEnd\nline')
  })

  it('turns the full markdown notes into plain text', () => {
    const md = '## Hotfix\r\n\r\n**Fixed**\r\n* The `update` screen\r\n- [Details](https://example.com)\r\n\r\n\r\n\r\nEnd'
    expect(markdownNotesText(md)).toBe('Hotfix\n\nFixed\n- The update screen\n- Details\n\nEnd')
  })

  it('treats a missing body as no notes', () => {
    expect(releaseNotesText(null)).toBe('')
  })
})
