import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { HeadphonesIcon, MusicNotesIcon, PauseIcon, PlaylistIcon, StopIcon, TrashIcon } from '@phosphor-icons/react'
import { MAX_AMBIENCE_LAYERS, type SceneMusic, type Track } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { Slider } from '@renderer/components/ui/slider'
import { Switch } from '@renderer/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { TAB_ICON_LIST } from '../lib/icons'
import { togglePreview } from '../lib/preview'
import { draftFromPlayback, playableCount, type SceneDraft } from '../lib/scenes'
import { attempt, useStore } from '../lib/store'
import { Segmented } from '../pages/settings/controls'
import { AppDialog } from './AppDialog'
import { IconButton } from './common'
import { HotkeyRecorder, hotkeysInUse } from './HotkeyRecorder'

const AUTO = 'auto'

/** Create or edit a scene. A new scene is pre-filled with what is playing now. */
export function SceneDialog({ sceneId, onClose }: { sceneId: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const settings = useStore((s) => s.settings)!
  const playback = useStore((s) => s.app!.playback)
  const lang = useStore((s) => s.app!.language)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const previewTrackId = useStore((s) => s.previewTrackId)
  const openDialog = useStore((s) => s.openDialog)
  const scene = sceneId ? library.scenes.find((s) => s.id === sceneId) : undefined

  const [initial] = useState<SceneDraft>(() => scene ?? draftFromPlayback(playback, library, selectedTabId))
  const [name, setName] = useState(scene ? text(scene.name, lang) : '')
  const [icon, setIcon] = useState(initial.icon)
  const [music, setMusic] = useState<SceneMusic>(initial.music)
  const [tabId, setTabId] = useState<string | null>(initial.tabId)
  const [startTrackId, setStartTrackId] = useState<string | null>(initial.startTrackId)
  const [keepAmbience, setKeepAmbience] = useState(initial.keepAmbience)
  const [ambienceIds, setAmbienceIds] = useState<string[]>(initial.ambienceIds)
  const [volumes, setVolumes] = useState(initial.volumes)
  const [hotkey, setHotkey] = useState(initial.hotkey)

  // The scene was deleted elsewhere (another window action, an undo) while this dialog was open.
  const missing = sceneId !== null && !scene
  useEffect(() => {
    if (missing) onClose()
  }, [missing, onClose])
  if (missing) return null

  const tab = tabId ? library.tabs.find((x) => x.id === tabId) : undefined
  const tabMusic = tab
    ? tab.trackIds.map((id) => library.tracks.find((x) => x.id === id)).filter((x): x is Track => !!x && x.kind === 'music' && !x.hidden)
    : []
  const ambienceTracks = library.tracks.filter((x) => x.kind === 'ambience' && (!x.hidden || ambienceIds.includes(x.id)))
  const needsTab = music === 'tab' && !tab
  const canSave = name.trim().length > 0 && !needsTab

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!canSave) return
    const fields = {
      icon,
      music,
      tabId: music === 'tab' ? tabId : null,
      startTrackId: music === 'tab' ? startTrackId : null,
      keepAmbience,
      ambienceIds,
      volumes,
      hotkey
    }
    if (scene) {
      // Built-in scenes have a Thai and an English name; only replace them when the DM renamed the scene.
      const renamed = trimmed !== text(scene.name, lang)
      await attempt(call('scenes.update', { id: scene.id, ...(renamed ? { name: trimmed } : {}), ...fields }))
    } else {
      await attempt(call('scenes.create', { name: trimmed, ...fields }))
    }
    onClose()
  }

  const toggleAmbience = (id: string): void =>
    setAmbienceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id].slice(0, MAX_AMBIENCE_LAYERS)))

  const tabsForSelect = library.tabs.filter((x) => !x.hidden || x.id === tabId)

  return (
    <AppDialog
      title={scene ? t('scenes.edit') : t('scenes.new')}
      description={scene ? undefined : t('scenes.newDescription')}
      onClose={onClose}
      footer={
        <>
          {scene && (
            <Button
              variant="ghost"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={() =>
                openDialog({
                  type: 'confirm',
                  danger: true,
                  confirmLabel: t('common.delete'),
                  message: t('scenes.deleteConfirm', { name: text(scene.name, lang) }),
                  onConfirm: () => void attempt(call('scenes.delete', { id: scene.id }))
                })
              }
            >
              <TrashIcon data-icon="inline-start" />
              {t('common.delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button data-testid="scene-save" disabled={!canSave} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="scene-name">{t('scenes.name')}</FieldLabel>
          <Input
            id="scene-name"
            value={name}
            maxLength={60}
            autoFocus
            placeholder={t('scenes.namePlaceholder')}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
        </Field>

        <Field>
          <FieldLabel>{t('scenes.icon')}</FieldLabel>
          <ToggleGroup type="single" spacing={1} value={icon} onValueChange={(v) => v && setIcon(v)} className="grid w-full grid-cols-10">
            {TAB_ICON_LIST.map(({ name: iconName, Icon }) => (
              <ToggleGroupItem
                key={iconName}
                value={iconName}
                aria-label={iconName}
                className="aspect-square h-auto min-w-0 rounded-xl data-[state=on]:bg-primary/15 data-[state=on]:text-primary"
              >
                <Icon className="size-5" weight={icon === iconName ? 'fill' : undefined} />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>

        <FieldSet>
          <FieldLegend variant="label">{t('scenes.musicLabel')}</FieldLegend>
          <Segmented
            value={music}
            onChange={setMusic}
            className="w-fit"
            options={[
              { value: 'tab', label: t('scenes.music.tab'), icon: PlaylistIcon },
              { value: 'keep', label: t('scenes.music.keep'), icon: MusicNotesIcon },
              { value: 'stop', label: t('scenes.music.stop'), icon: StopIcon }
            ]}
          />
          {music === 'tab' && (
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <FieldLabel className="text-xs text-muted-foreground">{t('scenes.playlist')}</FieldLabel>
                <Select
                  value={tabId ?? undefined}
                  onValueChange={(v) => {
                    setTabId(v)
                    setStartTrackId(null)
                  }}
                >
                  <SelectTrigger className={cn('w-full', needsTab && 'ring-1 ring-destructive')}>
                    <SelectValue placeholder={t('scenes.pickPlaylist')} />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {tabsForSelect.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {text(x.name, lang)}
                        <span className="text-xs text-muted-foreground">{t('scenes.songCount', { count: playableCount(library, x.id) })}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel className="text-xs text-muted-foreground">{t('scenes.startWith')}</FieldLabel>
                <Select value={startTrackId ?? AUTO} onValueChange={(v) => setStartTrackId(v === AUTO ? null : v)} disabled={tabMusic.length === 0}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectItem value={AUTO}>{t('scenes.startAuto', { mode: tab ? t(`tabs.modes.${tab.mode}`) : '' })}</SelectItem>
                    {tabMusic.length > 0 && <SelectSeparator />}
                    {tabMusic.map((x) => (
                      <SelectItem key={x.id} value={x.id}>
                        {x.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
          )}
          {music === 'tab' && tab && tabMusic.length === 0 && <FieldDescription className="text-warning">{t('scenes.emptyPlaylistHint')}</FieldDescription>}
        </FieldSet>

        <FieldSet>
          <div className="flex items-center justify-between gap-4">
            <FieldLegend variant="label" className="mb-0">
              {t('scenes.ambienceLabel')}
            </FieldLegend>
            {!keepAmbience && (
              <span className="text-xs text-muted-foreground tabular-nums">
                {t('scenes.ambienceCount', { count: ambienceIds.length, max: MAX_AMBIENCE_LAYERS })}
              </span>
            )}
          </div>
          <Field orientation="horizontal">
            <Switch id="scene-keep-ambience" checked={keepAmbience} onCheckedChange={setKeepAmbience} />
            <div>
              <FieldLabel htmlFor="scene-keep-ambience" className="font-normal">
                {t('scenes.keepAmbience')}
              </FieldLabel>
              <FieldDescription className="text-xs">{t('scenes.keepAmbienceHint')}</FieldDescription>
            </div>
          </Field>
          {!keepAmbience &&
            (ambienceTracks.length === 0 ? (
              <FieldDescription>{t('scenes.noAmbience')}</FieldDescription>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-2xl bg-muted/40 p-1.5">
                {ambienceTracks.map((track) => {
                  const checked = ambienceIds.includes(track.id)
                  const full = !checked && ambienceIds.length >= MAX_AMBIENCE_LAYERS
                  const previewing = previewTrackId === track.id
                  return (
                    <div key={track.id} className={cn('flex items-center gap-2.5 rounded-xl px-2 py-1', checked && 'bg-primary/10')}>
                      <Checkbox id={`scene-amb-${track.id}`} checked={checked} disabled={full} onCheckedChange={() => toggleAmbience(track.id)} />
                      <label htmlFor={`scene-amb-${track.id}`} className={cn('min-w-0 flex-1 truncate text-sm', full && 'opacity-50')}>
                        {track.title}
                      </label>
                      <IconButton
                        icon={previewing ? PauseIcon : HeadphonesIcon}
                        size="icon-xs"
                        label={previewing ? t('common.stopPreview') : t('common.preview')}
                        active={previewing}
                        onClick={() => void togglePreview(track.id)}
                      />
                    </div>
                  )
                })}
              </div>
            ))}
        </FieldSet>

        <FieldSet>
          <Field orientation="horizontal">
            <Switch
              id="scene-volumes"
              checked={volumes !== null}
              onCheckedChange={(on) => setVolumes(on ? { music: playback.volumes.music, ambience: playback.volumes.ambience } : null)}
            />
            <div>
              <FieldLabel htmlFor="scene-volumes" className="font-normal">
                {t('scenes.setVolumes')}
              </FieldLabel>
              <FieldDescription className="text-xs">{t('scenes.setVolumesHint')}</FieldDescription>
            </div>
          </Field>
          {volumes && (
            <div className="space-y-3 rounded-2xl bg-muted/40 px-4 py-3">
              {(['music', 'ambience'] as const).map((bus) => (
                <div key={bus} className="grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm">
                  <span>{t(`player.${bus}`)}</span>
                  <Slider
                    min={0}
                    max={100}
                    step={1}
                    value={[Math.round(volumes[bus] * 100)]}
                    onValueChange={([v]) => setVolumes({ ...volumes, [bus]: (v ?? 0) / 100 })}
                  />
                  <span className="text-right text-muted-foreground tabular-nums">{Math.round(volumes[bus] * 100)}%</span>
                </div>
              ))}
            </div>
          )}
        </FieldSet>

        <Field orientation="horizontal" className="items-start justify-between">
          <div>
            <FieldLabel>{t('scenes.hotkey')}</FieldLabel>
            <FieldDescription className={cn('text-xs', !settings.globalHotkeys && 'text-warning')}>
              {settings.globalHotkeys ? t('scenes.hotkeyHint') : t('scenes.hotkeysOff')}
            </FieldDescription>
          </div>
          <HotkeyRecorder value={hotkey} onChange={setHotkey} conflicts={hotkeysInUse(settings, library.scenes, { sceneId: scene?.id ?? '' })} />
        </Field>
      </FieldGroup>
    </AppDialog>
  )
}
