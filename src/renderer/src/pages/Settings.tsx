import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink, FolderOpen, KeyRound, ScrollText, UserPlus } from 'lucide-react'
import { call } from '../lib/api'
import { attempt, updateSettings, useStore } from '../lib/store'
import { Button, Field, Toggle, inputClass } from '../components/ui'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-panel p-5">
      <h2 className="mb-4 text-sm font-semibold tracking-wide text-muted uppercase">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

export function SettingsPage({ onChangeToken }: { onChangeToken: () => void }) {
  const { t } = useTranslation()
  const settings = useStore((s) => s.settings)!
  const app = useStore((s) => s.app)!
  const openDialog = useStore((s) => s.openDialog)
  const setView = useStore((s) => s.setView)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')))
      .catch(() => setDevices([]))
  }, [])

  const roles = app.bot.guilds.flatMap((guild) => guild.roles.map((role) => ({ ...role, guild: guild.name })))
  const hotkeyList = t('settings.hotkeyList', { returnObjects: true }) as unknown as [string, string][]

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-5 p-6 lg:grid-cols-2">
        <Section title={t('settings.general')}>
          <Field label={t('settings.language')}>
            <select
              className={inputClass}
              value={settings.language ?? 'th'}
              onChange={(e) => void updateSettings({ language: e.target.value as 'th' | 'en' })}
            >
              <option value="th">ไทย</option>
              <option value="en">English</option>
            </select>
          </Field>
          <Field label={`${t('settings.crossfade')}: ${(settings.crossfadeMs / 1000).toFixed(1)}`}>
            <input
              type="range"
              className="range w-full"
              min={0}
              max={15}
              step={0.5}
              value={settings.crossfadeMs / 1000}
              onChange={(e) => void updateSettings({ crossfadeMs: Math.round(Number(e.target.value) * 1000) })}
            />
          </Field>
          <Field label={t('settings.autoLeave')} hint={t('settings.autoLeaveOff')}>
            <input
              type="number"
              className={inputClass}
              min={0}
              max={120}
              value={settings.autoLeaveMinutes}
              onChange={(e) => {
                const value = Math.max(0, Math.min(120, Math.round(Number(e.target.value) || 0)))
                void updateSettings({ autoLeaveMinutes: value })
              }}
            />
          </Field>
          <Field label={t('settings.previewDevice')}>
            <select
              className={inputClass}
              value={settings.previewDeviceId}
              onChange={(e) => void updateSettings({ previewDeviceId: e.target.value })}
            >
              <option value="default">{t('settings.defaultDevice')}</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId.slice(0, 12)}
                </option>
              ))}
            </select>
          </Field>
          <Toggle
            checked={settings.launchAtLogin}
            onChange={(v) => void updateSettings({ launchAtLogin: v })}
            label={t('settings.launchAtLogin')}
          />
        </Section>

        <Section title={t('settings.bot')}>
          <div className="flex items-center gap-3">
            {app.bot.info?.avatarUrl ? (
              <img src={app.bot.info.avatarUrl} alt="" className="size-10 rounded-full" />
            ) : (
              <div className="size-10 rounded-full bg-gold/20" />
            )}
            <div>
              <div className="font-medium">{app.bot.info?.username ?? '-'}</div>
              <div className="text-xs text-muted">{t(`bot.${app.bot.status}`)}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              icon={UserPlus}
              disabled={app.bot.status !== 'online'}
              onClick={() =>
                void attempt(call('setup.getInviteUrl')).then((url) => {
                  if (url) void attempt(call('app.openExternal', { url }))
                })
              }
            >
              {t('settings.inviteAgain')}
            </Button>
            <Button
              icon={KeyRound}
              onClick={() =>
                openDialog({
                  type: 'confirm',
                  danger: true,
                  message: t('settings.changeTokenConfirm'),
                  onConfirm: async () => {
                    await attempt(call('setup.clearToken'))
                    onChangeToken()
                  }
                })
              }
            >
              {t('settings.changeToken')}
            </Button>
          </div>
          <Field label={t('settings.permissions')} hint={t('settings.permissionsHint')}>
            <div className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line bg-bg p-2">
              {roles.length === 0 && <p className="text-xs text-muted">{t('settings.noRoles')}</p>}
              {roles.map((role) => {
                const checked = settings.dmRoleIds.includes(role.id)
                return (
                  <label key={role.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        void updateSettings({
                          dmRoleIds: checked ? settings.dmRoleIds.filter((id) => id !== role.id) : [...settings.dmRoleIds, role.id]
                        })
                      }
                    />
                    <span className="size-2.5 rounded-full" style={{ background: role.color === '#000000' ? '#9b97b8' : role.color }} />
                    <span className="truncate">{role.name}</span>
                    <span className="truncate text-xs text-muted">({role.guild})</span>
                  </label>
                )
              })}
            </div>
          </Field>
        </Section>

        <Section title={t('settings.hotkeys')}>
          <Toggle
            checked={settings.globalHotkeys}
            onChange={(v) => void updateSettings({ globalHotkeys: v })}
            label={t('settings.globalHotkeys')}
          />
          <table className="w-full text-sm">
            <tbody>
              {hotkeyList.map(([keys, action]) => (
                <tr key={keys} className="border-t border-line/60">
                  <td className="py-1.5 pr-3">
                    <kbd className="rounded bg-panel-2 px-1.5 py-0.5 text-xs">{keys}</kbd>
                  </td>
                  <td className="py-1.5 text-muted">{action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>

        <Section title={t('settings.data')}>
          <div className="flex flex-wrap gap-2">
            <Button icon={FolderOpen} onClick={() => void attempt(call('app.openFolder', { which: 'library' }))}>
              {t('settings.openLibrary')}
            </Button>
            <Button icon={ScrollText} onClick={() => void attempt(call('app.openFolder', { which: 'logs' }))}>
              {t('settings.openLogs')}
            </Button>
          </div>
          <p className="text-xs text-muted">{t('settings.backupHint')}</p>
        </Section>

        <Section title={t('settings.about')}>
          <p className="text-sm">{t('settings.version', { version: app.appVersion })}</p>
          <p className="text-sm text-muted">
            {(app.update.status === 'available' || app.update.status === 'downloading') &&
              `${t('settings.updateAvailable', { version: app.update.version })} ${app.update.percent}%`}
            {app.update.status === 'checking' && t('update.checking')}
            {app.update.status === 'error' && t('update.failed')}
            {app.update.status === 'downloaded' && t('settings.updateDownloaded', { version: app.update.version })}
            {app.update.status === 'none' && t('settings.upToDate')}
          </p>
          <div className="flex flex-wrap gap-2">
            {app.update.status === 'downloaded' && (
              <Button variant="primary" onClick={() => void attempt(call('app.installUpdate'))}>
                {t('settings.installNow')}
              </Button>
            )}
            <Button icon={ExternalLink} onClick={() => setView('licenses')}>
              {t('nav.licenses')}
            </Button>
            <Button
              icon={ExternalLink}
              onClick={() => void attempt(call('app.openExternal', { url: 'https://github.com/GGEarth5632144/dnd-music' }))}
            >
              GitHub
            </Button>
          </div>
        </Section>
      </div>
    </div>
  )
}
