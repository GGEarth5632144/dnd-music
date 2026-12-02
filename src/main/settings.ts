import { EventEmitter } from 'node:events'
import { SettingsSchema, type Language, type Settings } from '@shared/types'
import { JsonFile, type LoadIssue } from './json-file'
import { salvageSettings } from './migrate'
import type { AppPaths } from './paths'

export type SettingsPatch = Partial<Omit<Settings, 'schemaVersion'>>

export class SettingsService extends EventEmitter<{ changed: [keys: (keyof Settings)[]] }> {
  private data: Settings
  private readonly file: JsonFile<typeof SettingsSchema>
  private frozen = false
  readonly loadIssue: LoadIssue | null

  constructor(paths: Pick<AppPaths, 'settingsFile'>) {
    super()
    this.file = new JsonFile(paths.settingsFile, SettingsSchema, () => SettingsSchema.parse({ schemaVersion: 1 }), {
      salvage: salvageSettings
    })
    this.data = this.file.load()
    this.loadIssue = this.file.issue
    // Write the recovered settings back (the original was kept aside), so the notice and the copy happen once.
    if (this.loadIssue) this.file.save(this.data)
  }

  /** Writes now and stops all further writes (before a restore or import replaces the file on disk). */
  freeze(): void {
    if (this.frozen) return
    this.file.save(this.data)
    this.frozen = true
  }

  unfreeze(): void {
    this.frozen = false
  }

  get(): Settings {
    return this.data
  }

  /** Thai by default: the app is made for Thai tables, many of which run Windows in English. */
  language(): Language {
    return this.data.language ?? 'th'
  }

  update(patch: SettingsPatch): Settings {
    const next = SettingsSchema.parse({ ...this.data, ...patch, schemaVersion: 1 })
    const keys = (Object.keys(patch) as (keyof Settings)[]).filter(
      (k) => JSON.stringify(this.data[k]) !== JSON.stringify(next[k])
    )
    this.data = next
    if (keys.length > 0) {
      if (!this.frozen) this.file.scheduleSave(() => this.data)
      this.emit('changed', keys)
    }
    return this.data
  }

  flush(): void {
    if (!this.frozen) this.file.flush()
  }
}
