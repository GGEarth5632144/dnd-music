import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { Language } from '@shared/types'
import { cn } from 'cn'
import {
  ArrowSquareOutIcon,
  DiscordLogoIcon,
  GearSixIcon,
  GithubLogoIcon,
  HardDrivesIcon,
  InfoIcon,
  KeyboardIcon,
  KeyIcon,
  PaletteIcon,
  RobotIcon,
  ScrollIcon,
  SquaresFourIcon,
  UserPlusIcon,
  WaveformIcon,
  type Icon
} from '@phosphor-icons/react'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Label } from '@renderer/components/ui/label'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { call } from '../lib/api'
import { attempt, updateSettings, useStore } from '../lib/store'
import { SlidingIndicator, useEnterAnimation } from '../lib/motion'
import { Group, Row } from '../components/common'
import { AppearanceSection, LayoutSection } from './settings/Appearance'
import { HotkeysSection, PlaybackSection } from './settings/Playback'
import { StorageSection } from './settings/Storage'
import { SwitchRow } from './settings/controls'

const SECTIONS = ['general', 'appearance', 'layout', 'playback', 'hotkeys', 'bot', 'storage', 'about'] as const
type Section = (typeof SECTIONS)[number]

const SECTION_ICONS: Record<Section, Icon> = {
  general: GearSixIcon,
  appearance: PaletteIcon,
  layout: SquaresFourIcon,
  playback: WaveformIcon,
  hotkeys: KeyboardIcon,
  bot: DiscordLogoIcon,
  storage: HardDrivesIcon,
  about: InfoIcon
}

const AUTO_LEAVE = [0, 1, 2, 5, 10, 15, 30, 60, 120]

function GeneralSection() {
  const { t } = useTranslation()
  const settings = useStore((s) => s.settings)!
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])

  useEffect(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then((list) => setDevices(list.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications')))
      .catch(() => setDevices([]))
  }, [])

  return (
    <div className="space-y-8">
      <Group>
        <Row label={t('settings.language')}>
          <Select
            value={settings.language ?? 'en'}
            onValueChange={(v) => void updateSettings({ language: v as Language })}
          >
            <SelectTrigger size="sm" className="min-w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value="en">English</SelectItem>
              <SelectItem value="th">ไทย</SelectItem>
            </SelectContent>
          </Select>
        </Row>
        <SwitchRow label={t('settings.launchAtLogin')} checked={settings.launchAtLogin} onChange={(launchAtLogin) => void updateSettings({ launchAtLogin })} />
      </Group>

      <Group title={t('settings.audioTitle')}>
        <Row label={t('settings.previewDevice')} hint={t('settings.previewDeviceHint')}>
          <Select value={settings.previewDeviceId} onValueChange={(previewDeviceId) => void updateSettings({ previewDeviceId })}>
            <SelectTrigger size="sm" className="max-w-64 min-w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value="default">{t('settings.defaultDevice')}</SelectItem>
              {devices.map((d) => (
                <SelectItem key={d.deviceId} value={d.deviceId}>
                  {d.label || d.deviceId.slice(0, 12)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label={t('settings.autoLeave')} hint={t('settings.autoLeaveHint')}>
          <Select value={String(settings.autoLeaveMinutes)} onValueChange={(v) => void updateSettings({ autoLeaveMinutes: Number(v) })}>
            <SelectTrigger size="sm" className="min-w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {[...new Set([...AUTO_LEAVE, settings.autoLeaveMinutes])]
                .sort((a, b) => a - b)
                .map((m) => (
                  <SelectItem key={m} value={String(m)}>
                    {m === 0 ? t('settings.off') : t('settings.minutes', { count: m })}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </Row>
      </Group>
    </div>
  )
}

function BotSection({ onChangeToken }: { onChangeToken: () => void }) {
  const { t } = useTranslation()
  const settings = useStore((s) => s.settings)!
  const bot = useStore((s) => s.app!.bot)
  const openDialog = useStore((s) => s.openDialog)
  const roles = bot.guilds.flatMap((guild) => guild.roles.map((role) => ({ ...role, guild: guild.name })))

  return (
    <div className="space-y-8">
      <Group>
        <div className="flex items-center gap-4 px-4 py-4">
          {bot.info?.avatarUrl ? (
            <img src={bot.info.avatarUrl} alt="" className="size-14 rounded-full" />
          ) : (
            <div className="flex size-14 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <RobotIcon className="size-7" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold">{bot.info?.username ?? '-'}</div>
            <div className="text-[0.8125rem] text-muted-foreground">{t(`bot.${bot.status}`)}</div>
          </div>
        </div>
        <Row label={t('settings.inviteAgain')} hint={t('settings.inviteHint')}>
          <Button
            variant="secondary"
            size="sm"
            disabled={bot.status !== 'online'}
            onClick={() =>
              void attempt(call('setup.getInviteUrl')).then((url) => {
                if (url) void attempt(call('app.openExternal', { url }))
              })
            }
          >
            <UserPlusIcon data-icon="inline-start" />
            {t('settings.invite')}
          </Button>
        </Row>
        <Row label={t('settings.changeToken')} hint={t('settings.changeTokenHint')}>
          <Button
            variant="destructive"
            size="sm"
            onClick={() =>
              openDialog({
                type: 'confirm',
                danger: true,
                confirmLabel: t('settings.changeToken'),
                message: t('settings.changeTokenConfirm'),
                onConfirm: async () => {
                  await attempt(call('setup.clearToken'))
                  onChangeToken()
                }
              })
            }
          >
            <KeyIcon data-icon="inline-start" />
            {t('settings.change')}
          </Button>
        </Row>
      </Group>

      <Group title={t('settings.permissions')} footer={t('settings.permissionsHint')}>
        {roles.length === 0 ? (
          <Row label={<span className="text-muted-foreground">{t('settings.noRoles')}</span>} />
        ) : (
          roles.map((role) => {
            const checked = settings.dmRoleIds.includes(role.id)
            return (
              <div key={role.id} className="flex min-h-[var(--row-h)] items-center gap-3 px-4">
                <Checkbox
                  id={`role-${role.id}`}
                  checked={checked}
                  onCheckedChange={() =>
                    void updateSettings({
                      dmRoleIds: checked ? settings.dmRoleIds.filter((id) => id !== role.id) : [...settings.dmRoleIds, role.id]
                    })
                  }
                />
                <span className="size-2.5 shrink-0 rounded-full" style={{ background: role.color === '#000000' ? '#8e8e93' : role.color }} />
                <Label htmlFor={`role-${role.id}`} className="min-w-0 flex-1 truncate font-normal">
                  {role.name}
                </Label>
                <span className="truncate text-xs text-muted-foreground">{role.guild}</span>
              </div>
            )
          })
        )}
      </Group>
    </div>
  )
}

function AboutSection() {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)!
  const setView = useStore((s) => s.setView)
  const { update } = app

  let status: ReactNode = null
  if (update.status === 'available' || update.status === 'downloading') status = `${t('settings.updateAvailable', { version: update.version })} ${update.percent}%`
  else if (update.status === 'checking') status = t('update.checking')
  else if (update.status === 'error') status = t('update.failed')
  else if (update.status === 'downloaded') status = t('settings.updateDownloaded', { version: update.version })
  else if (update.status === 'none') status = t('settings.upToDate')

  return (
    <div className="space-y-8">
      <Group>
        <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
          <div className="flex size-16 items-center justify-center rounded-[1.25rem] bg-primary text-primary-foreground shadow-lg">
            <WaveformIcon weight="bold" className="size-9" />
          </div>
          <div className="mt-2 text-xl font-semibold tracking-tight">DND Music</div>
          <div className="text-[0.8125rem] text-muted-foreground">{t('settings.version', { version: app.appVersion })}</div>
          {status && <div className="text-xs text-muted-foreground">{status}</div>}
          {update.status === 'downloaded' && (
            <Button size="sm" className="mt-2" onClick={() => void attempt(call('app.installUpdate'))}>
              {t('settings.installNow')}
            </Button>
          )}
        </div>
      </Group>
      <Group>
        <Row label={t('nav.licenses')} hint={t('settings.licensesHint')}>
          <Button variant="secondary" size="sm" onClick={() => setView('licenses')}>
            <ScrollIcon data-icon="inline-start" />
            {t('common.open')}
          </Button>
        </Row>
        <Row label="GitHub" hint={t('settings.githubHint')}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void attempt(call('app.openExternal', { url: 'https://github.com/GGEarth5632144/dnd-music' }))}
          >
            <GithubLogoIcon data-icon="inline-start" />
            {t('common.open')}
            <ArrowSquareOutIcon data-icon="inline-end" />
          </Button>
        </Row>
      </Group>
    </div>
  )
}

/** macOS System Settings layout: a sidebar of sections on the left, grouped rows on the right. */
export function SettingsPage({ onChangeToken }: { onChangeToken: () => void }) {
  const { t } = useTranslation()
  const [section, setSection] = useState<Section>('general')
  const navRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  // The page slides in from the side the highlight moved toward (up or down the list).
  useEnterAnimation(bodyRef, section, SECTIONS, 'y')

  return (
    <div className="flex h-full gap-3 px-3 pb-3">
      <nav ref={navRef} className="relative flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto rounded-3xl bg-card p-2 ring-1 ring-foreground/5">
        <SlidingIndicator containerRef={navRef} watch={[section]} className="rounded-xl bg-primary shadow-sm" />
        {SECTIONS.map((s) => {
          const SectionIcon = SECTION_ICONS[s]
          const active = s === section
          return (
            <Button
              key={s}
              variant="ghost"
              data-testid={`settings-${s}`}
              data-active={active}
              onClick={() => setSection(s)}
              className={cn(
                // The sliding highlight behind the list marks the open section; the button itself stays clear.
                'pop relative z-10 h-9 justify-start gap-3 rounded-xl px-2.5 font-normal text-foreground/80',
                'hover:bg-transparent hover:text-foreground dark:hover:bg-transparent',
                active && 'text-primary-foreground hover:text-primary-foreground'
              )}
            >
              <span
                className={cn(
                  'flex size-6 items-center justify-center rounded-md transition-colors duration-300',
                  active ? 'bg-primary-foreground/20' : 'bg-secondary text-muted-foreground'
                )}
              >
                <SectionIcon weight={active ? 'fill' : undefined} className="size-3.5" />
              </span>
              {t(`settings.sections.${s}`)}
            </Button>
          )
        })}
      </nav>
      <div className="min-w-0 flex-1 overflow-hidden">
        <ScrollArea className="h-full">
          <div ref={bodyRef} className="mx-auto max-w-2xl space-y-6 px-8 py-8">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight">{t(`settings.sections.${section}`)}</h1>
            {section === 'general' && <GeneralSection />}
            {section === 'appearance' && <AppearanceSection />}
            {section === 'layout' && <LayoutSection />}
            {section === 'playback' && <PlaybackSection />}
            {section === 'hotkeys' && <HotkeysSection />}
            {section === 'bot' && <BotSection onChangeToken={onChangeToken} />}
            {section === 'storage' && <StorageSection />}
            {section === 'about' && <AboutSection />}
          </div>
        </ScrollArea>
      </div>
    </div>
  )
}
