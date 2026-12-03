import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowCounterClockwiseIcon, EyeIcon, EyeSlashIcon, TrashIcon } from '@phosphor-icons/react'
import { QUICK_SLOTS, TAB_COLORS, type Tab, type Track } from '@shared/types'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { Slider } from '@renderer/components/ui/slider'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { call } from '../lib/api'
import { acceleratorKeys, formatDuration, text } from '../lib/format'
import { TAB_ICON_LIST } from '../lib/icons'
import { attempt, useStore, type Dialog as DialogState } from '../lib/store'
import { useRequired } from '../lib/required'
import { AppDialog } from './AppDialog'
import { AddItemsDialog } from './AddItemsDialog'
import { GroupDialog, GroupPicker, GroupsDialog, groupOf, saveMembership } from './GroupDialogs'
import { ImportReview } from './ImportReview'
import { MoveDialog } from './MoveDialog'
import { SceneDialog } from './SceneDialog'

export function Dialogs() {
  const dialog = useStore((s) => s.dialog)
  const close = useStore((s) => s.closeDialog)
  if (!dialog) return null
  switch (dialog.type) {
    case 'import':
      return <ImportReview dialog={dialog} onClose={close} />
    case 'tab':
      return <TabDialog tabId={dialog.tabId} onClose={close} />
    case 'track':
      return <TrackDialog trackId={dialog.trackId} onClose={close} />
    case 'pad':
      return <PadDialog padId={dialog.padId} onClose={close} />
    case 'confirm':
      return <ConfirmDialog dialog={dialog} onClose={close} />
    case 'move':
      return <MoveDialog dialog={dialog} onClose={close} />
    case 'scene':
      return <SceneDialog sceneId={dialog.sceneId} onClose={close} />
    case 'group':
      return <GroupDialog dialog={dialog} onClose={close} />
    case 'groups':
      return <GroupsDialog dialog={dialog} onClose={close} />
    case 'addItems':
      return <AddItemsDialog dialog={dialog} onClose={close} />
  }
}

function ConfirmDialog({ dialog, onClose }: { dialog: Extract<DialogState, { type: 'confirm' }>; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('common.confirm')}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line">{dialog.message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel variant="secondary">{t('common.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            variant={dialog.danger ? 'destructive' : 'default'}
            onClick={() => {
              onClose()
              void dialog.onConfirm()
            }}
          >
            {dialog.confirmLabel ?? t('common.continue')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function TabDialog({ tabId, onClose }: { tabId: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const globalCrossfade = useStore((s) => s.settings!.crossfadeMs)
  const openDialog = useStore((s) => s.openDialog)
  const tab: Tab | undefined = tabId ? library.tabs.find((x) => x.id === tabId) : undefined
  const [name, setName] = useState(tab ? text(tab.name) : '')
  const [icon, setIcon] = useState(tab?.icon ?? 'music')
  const [crossfade, setCrossfade] = useState<number | null>(tab?.crossfadeMs ?? null)
  const [ambienceIds, setAmbienceIds] = useState<string[]>(tab?.ambienceIds ?? [])
  const required = useRequired()
  const ambienceTracks = tab
    ? tab.trackIds.map((id) => library.tracks.find((x) => x.id === id)).filter((x): x is Track => !!x && x.kind === 'ambience' && !x.hidden)
    : []

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!required.check(!!trimmed)) return
    if (!tab) {
      // Tabs are monochrome now; the stored colour only keeps older libraries valid.
      const color = TAB_COLORS[library.tabs.length % TAB_COLORS.length]!
      const created = await attempt(call('tabs.create', { name: trimmed, icon, color }))
      if (created) useStore.getState().selectTab(created.id)
    } else {
      const nameChanged = trimmed !== text(tab.name)
      await attempt(
        call('tabs.update', { id: tab.id, ...(nameChanged ? { name: trimmed } : {}), icon, crossfadeMs: crossfade, ambienceIds })
      )
    }
    onClose()
  }

  const seconds = (crossfade ?? globalCrossfade) / 1000

  return (
    <AppDialog
      title={tab ? t('tabs.edit') : t('tabs.new')}
      onClose={onClose}
      footer={
        <>
          {tab && (
            <div className="mr-auto flex gap-1">
              {tab.source === 'builtin' ? (
                <Button
                  variant="ghost"
                  onClick={() =>
                    openDialog({
                      type: 'confirm',
                      confirmLabel: t('common.reset'),
                      message: t('tabs.resetConfirm', { name: text(tab.name) }),
                      onConfirm: () => void attempt(call('tabs.reset', { id: tab.id }))
                    })
                  }
                >
                  <ArrowCounterClockwiseIcon data-icon="inline-start" />
                  {t('common.reset')}
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  onClick={() =>
                    openDialog({
                      type: 'confirm',
                      danger: true,
                      confirmLabel: t('common.delete'),
                      message: t('tabs.deleteConfirm', { name: text(tab.name) }),
                      onConfirm: () => void attempt(call('tabs.delete', { id: tab.id }))
                    })
                  }
                >
                  <TrashIcon data-icon="inline-start" />
                  {t('common.delete')}
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() => {
                  void attempt(call('tabs.setHidden', { id: tab.id, hidden: !tab.hidden }))
                  onClose()
                }}
              >
                {tab.hidden ? <EyeIcon data-icon="inline-start" /> : <EyeSlashIcon data-icon="inline-start" />}
                {tab.hidden ? t('common.unhide') : t('common.hide')}
              </Button>
            </div>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()}>{t('common.save')}</Button>
        </>
      }
    >
      <FieldGroup>
        <Field data-invalid={required.mark(!name.trim())}>
          <FieldLabel htmlFor="tab-name">{t('tabs.name')}</FieldLabel>
          <Input
            id="tab-name"
            value={name}
            maxLength={60}
            autoFocus
            aria-invalid={required.mark(!name.trim())}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
          {required.mark(!name.trim()) && <FieldError>{t('required.name')}</FieldError>}
        </Field>
        <Field>
          <FieldLabel>{t('tabs.icon')}</FieldLabel>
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
        {tab && (
          <>
            <Field>
              <div className="flex items-center justify-between">
                <FieldLabel>{t('tabs.crossfade')}</FieldLabel>
                <div className="flex items-center gap-2">
                  <span className="text-sm tabular-nums">{seconds.toFixed(1)} s</span>
                  {crossfade !== null && (
                    <Button variant="ghost" size="xs" onClick={() => setCrossfade(null)}>
                      {t('common.reset')}
                    </Button>
                  )}
                </div>
              </div>
              <Slider min={0} max={15} step={0.5} value={[seconds]} onValueChange={([v]) => setCrossfade(Math.round((v ?? 0) * 1000))} />
              {crossfade === null && <FieldDescription>{t('tabs.crossfadeDefault')}</FieldDescription>}
            </Field>
            {ambienceTracks.length > 0 && (
              <Field>
                <FieldLabel>{t('tabs.defaultAmbience')}</FieldLabel>
                <div className="space-y-2">
                  {ambienceTracks.map((track) => {
                    const checked = ambienceIds.includes(track.id)
                    return (
                      <Field key={track.id} orientation="horizontal">
                        <Checkbox
                          id={`amb-${track.id}`}
                          checked={checked}
                          onCheckedChange={() =>
                            setAmbienceIds((prev) => (checked ? prev.filter((id) => id !== track.id) : [...prev, track.id]))
                          }
                        />
                        <FieldLabel htmlFor={`amb-${track.id}`} className="font-normal">
                          {track.title}
                        </FieldLabel>
                      </Field>
                    )
                  })}
                </div>
              </Field>
            )}
            {tab.source === 'builtin' && <FieldDescription>{t('tabs.builtinNote')}</FieldDescription>}
          </>
        )}
      </FieldGroup>
    </AppDialog>
  )
}

function TrackDialog({ trackId, onClose }: { trackId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const track = library.tracks.find((x) => x.id === trackId)
  const initialTabs = library.tabs.filter((tab) => tab.trackIds.includes(trackId)).map((tab) => tab.id)
  const [title, setTitle] = useState(track?.title ?? '')
  const [tags, setTags] = useState(track?.tags.join(', ') ?? '')
  const [volume, setVolume] = useState(track?.volume ?? 1)
  const [tabIds, setTabIds] = useState<string[]>(initialTabs)
  const required = useRequired()
  if (!track) return null

  const save = async (): Promise<void> => {
    if (!required.check(!!title.trim())) return
    await attempt(
      call('library.updateTrack', {
        id: track.id,
        title: title.trim(),
        tags: tags
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        volume
      })
    )
    for (const id of tabIds.filter((x) => !initialTabs.includes(x))) {
      await attempt(call('tabs.addTracks', { tabId: id, trackIds: [track.id] }))
    }
    for (const id of initialTabs.filter((x) => !tabIds.includes(x))) {
      await attempt(call('tabs.removeTrack', { tabId: id, trackId: track.id }))
    }
    onClose()
  }

  const meta = [t(`tracks.kinds.${track.kind}`), formatDuration(track.durationMs), t(`tracks.sources.${track.source}`)]
  if (track.author) meta.push(`${track.author}${track.license ? ` (${track.license})` : ''}`)

  return (
    <AppDialog
      title={t('tracks.edit')}
      description={meta.join(' · ')}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()}>{t('common.save')}</Button>
        </>
      }
    >
      <FieldGroup>
        <Field data-invalid={required.mark(!title.trim())}>
          <FieldLabel htmlFor="track-title">{t('tracks.title')}</FieldLabel>
          <Input
            id="track-title"
            value={title}
            maxLength={200}
            aria-invalid={required.mark(!title.trim())}
            onChange={(e) => setTitle(e.target.value)}
          />
          {required.mark(!title.trim()) && <FieldError>{t('required.name')}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor="track-tags">{t('tracks.tags')}</FieldLabel>
          <Input id="track-tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>{t('tracks.volume')}</FieldLabel>
            <span className="text-sm tabular-nums">{Math.round(volume * 100)}%</span>
          </div>
          <Slider min={0} max={200} step={1} value={[Math.round(volume * 100)]} onValueChange={([v]) => setVolume((v ?? 100) / 100)} />
        </Field>
        {track.kind !== 'sfx' && (
          <Field>
            <FieldLabel>{t('tracks.tabs')}</FieldLabel>
            <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
              {library.tabs.map((tab) => (
                <Field key={tab.id} orientation="horizontal" className="min-w-0">
                  <Checkbox
                    id={`track-tab-${tab.id}`}
                    checked={tabIds.includes(tab.id)}
                    onCheckedChange={(checked) =>
                      setTabIds((prev) => (checked === true ? [...prev, tab.id] : prev.filter((id) => id !== tab.id)))
                    }
                  />
                  <FieldLabel htmlFor={`track-tab-${tab.id}`} className="min-w-0 truncate font-normal">
                    {text(tab.name)}
                  </FieldLabel>
                </Field>
              ))}
            </div>
          </Field>
        )}
      </FieldGroup>
    </AppDialog>
  )
}

function PadDialog({ padId, onClose }: { padId: string; onClose: () => void }) {
  const { t } = useTranslation()
  const pad = useStore((s) => s.library!.sfxPads.find((p) => p.id === padId))
  const sfxModifier = useStore((s) => s.settings!.hotkeys.sfxModifier)
  const openDialog = useStore((s) => s.openDialog)
  const groups = useStore((s) => s.library!.groups)
  const [label, setLabel] = useState(pad ? text(pad.label) : '')
  const [slot, setSlot] = useState<number | null>(pad?.slot ?? null)
  const [volume, setVolume] = useState(pad?.volume ?? 1)
  const [repeat, setRepeat] = useState(pad?.repeat ?? 1)
  const [gapSec, setGapSec] = useState(pad?.repeatGapSec ?? 0)
  const [groupId, setGroupId] = useState(() => groupOf(groups, 'sfx', padId))
  const required = useRequired()
  if (!pad) return null
  // Once, a few times, or until stopped (0); a count set some other way stays offered.
  const repeatChoices = [...new Set([1, 2, 3, 5, 0, pad.repeat])].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b))

  const save = async (): Promise<void> => {
    const trimmed = label.trim()
    if (!required.check(!!trimmed)) return
    await attempt(
      call('sfx.updatePad', {
        id: pad.id,
        ...(trimmed !== text(pad.label) ? { label: trimmed } : {}),
        slot,
        volume,
        repeat,
        repeatGapSec: gapSec
      })
    )
    await saveMembership('sfx', pad.id, groupId)
    onClose()
  }

  return (
    <AppDialog
      title={t('sfx.edit')}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            onClick={() =>
              openDialog({
                type: 'confirm',
                danger: true,
                confirmLabel: t('common.delete'),
                message: t('sfx.deleteConfirm', { label: text(pad.label) }),
                onConfirm: () => void attempt(call('sfx.deletePad', { id: pad.id }))
              })
            }
          >
            <TrashIcon data-icon="inline-start" />
            {t('common.delete')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()}>{t('common.save')}</Button>
        </>
      }
    >
      <FieldGroup>
        <Field data-invalid={required.mark(!label.trim())}>
          <FieldLabel htmlFor="pad-label">{t('sfx.label')}</FieldLabel>
          <Input
            id="pad-label"
            value={label}
            maxLength={60}
            aria-invalid={required.mark(!label.trim())}
            onChange={(e) => setLabel(e.target.value)}
          />
          {required.mark(!label.trim()) && <FieldError>{t('required.name')}</FieldError>}
        </Field>
        <Field>
          <FieldLabel>{t('sfx.repeat')}</FieldLabel>
          <ToggleGroup
            type="single"
            spacing={1}
            value={String(repeat)}
            onValueChange={(v) => v && setRepeat(Number(v))}
            className="flex w-full flex-wrap"
            data-testid="pad-repeat"
          >
            {repeatChoices.map((n) => (
              <ToggleGroupItem
                key={n}
                value={String(n)}
                className="h-8 flex-1 rounded-full px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {n === 1 ? t('sfx.repeatOnce') : n === 0 ? t('sfx.repeatForever') : t('sfx.repeatTimes', { count: n })}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {repeat !== 1 && (
            <>
              <div className="mt-2 flex items-center justify-between">
                <FieldLabel>{t('sfx.repeatGap')}</FieldLabel>
                <span className="text-sm tabular-nums">{gapSec.toFixed(1)} s</span>
              </div>
              <Slider min={0} max={30} step={0.5} value={[Math.min(gapSec, 30)]} onValueChange={([v]) => setGapSec(v ?? 0)} />
            </>
          )}
          <FieldDescription>{t('sfx.repeatHint')}</FieldDescription>
        </Field>
        <Field>
          <FieldLabel>{t('sfx.slot')}</FieldLabel>
          <Select value={slot === null ? 'none' : String(slot)} onValueChange={(v) => setSlot(v === 'none' ? null : Number(v))}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t('sfx.noSlot')}</SelectItem>
              {Array.from({ length: QUICK_SLOTS }, (_, i) => i + 1).map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{t('sfx.slotHintFor', { modifier: acceleratorKeys(sfxModifier).join('+') })}</FieldDescription>
        </Field>
        <Field>
          <div className="flex items-center justify-between">
            <FieldLabel>{t('tracks.volume')}</FieldLabel>
            <span className="text-sm tabular-nums">{Math.round(volume * 100)}%</span>
          </div>
          <Slider min={0} max={200} step={1} value={[Math.round(volume * 100)]} onValueChange={([v]) => setVolume((v ?? 100) / 100)} />
        </Field>
        <Field>
          <FieldLabel>{t('groups.group')}</FieldLabel>
          <GroupPicker kind="sfx" value={groupId} onChange={setGroupId} />
        </Field>
      </FieldGroup>
    </AppDialog>
  )
}
