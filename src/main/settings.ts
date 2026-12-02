import { EventEmitter } from 'node:events'
import { SettingsSchema, type Language, type Settings } from '@shared/types'
import { JsonFile } from './json-file'
import type { AppPaths } from './paths'

export type SettingsPatch = Partial<Omit<Settings, 'schemaVersion'>>

export class SettingsService extends EventEmitter<{ changed: [keys: (keyof Settings)[]] }> {
  private data: Settings
  private readonly file: JsonFile<typeof SettingsSchema>

  constructor(paths: AppPaths) {
    super()
    this.file = new JsonFile(paths.settingsFile, SettingsSchema, () => SettingsSchema.parse({ schemaVersion: 1 }))
    this.data = this.file.load()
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
      this.file.scheduleSave(() => this.data)
      this.emit('changed', keys)
    }
    return this.data
  }

  flush(): void {
    this.file.flush()
  }
}
