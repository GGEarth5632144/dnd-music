import { useEffect, useState, type ComponentProps, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  DiceFiveIcon,
  DotsSixVerticalIcon,
  HeadphonesIcon,
  ImageIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  PauseIcon,
  PlusIcon,
  RepeatIcon,
  ShuffleIcon,
  StopIcon,
  TrashIcon,
  XIcon
} from '@phosphor-icons/react'
import { MAX_LIST_AMBIENCE, MAX_RANDOM_SFX, MAX_SCENE_SONGS, type Scene, type SceneThen, type TrackKind } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@renderer/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@renderer/components/ui/select'
import { Slider } from '@renderer/components/ui/slider'
import { Switch } from '@renderer/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { TAB_ICON_LIST, tabIcon } from '../lib/icons'
import { togglePreview } from '../lib/preview'
import { draftFromPlayback, playableCount, sceneImageUrl, usesPlaylist, type SceneDraft } from '../lib/scenes'
import { attempt, useStore } from '../lib/store'
import { useRequired } from '../lib/required'
import { AppDialog } from './AppDialog'
import { IconButton } from './common'
import { HotkeyRecorder, hotkeysInUse } from './HotkeyRecorder'

/** Empty "+" slots shown under the songs: three to start with, then always one more. */
const MIN_SONG_SLOTS = 3
const RANDOM_RANGE = { min: 5, max: 300, step: 5 }
const THEN_ICONS: Record<SceneThen, typeof ShuffleIcon> = {
  shuffle: ShuffleIcon,
  sequential: ListNumbersIcon,
  repeat: RepeatIcon,
  stop: StopIcon
}

/**
 * A list of library tracks of one kind, opened from a "+" slot: narrowed by playlist and by search. It opens on
 * the scene's own playlist when the scene has one, since that is usually where the songs come from.
 */
function TrackPicker({
  kind,
  exclude,
  preferTabId,
  onPick,
  children
}: {
  kind: Extract<TrackKind, 'music' | 'ambience'>
  exclude: string[]
  preferTabId?: string | null
  onPick: (id: string) => void
  children: ReactElement
}) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [tabFilter, setTabFilter] = useState('all')
  const q = query.trim().toLowerCase()

  const ofKind = library.tracks.filter((x) => x.kind === kind && !x.hidden)
  const kindIds = new Set(ofKind.map((x) => x.id))
  const tabTracks = (tab: (typeof library.tabs)[number]): string[] =>
    [...new Set([...tab.trackIds, ...tab.ambienceIds])].filter((id) => kindIds.has(id))
  const playlists = library.tabs
    .filter((tab) => !tab.hidden || tab.id === preferTabId)
    .map((tab) => ({ tab, ids: new Set(tabTracks(tab)) }))
    .filter((p) => p.ids.size > 0)
  const chosen = playlists.find((p) => p.tab.id === tabFilter)
  const inTab = new Set(preferTabId ? (library.tabs.find((x) => x.id === preferTabId)?.trackIds ?? []) : [])
  const tracks = ofKind
    .filter((x) => !exclude.includes(x.id) && (!chosen || chosen.ids.has(x.id)))
    .filter((x) => !q || x.title.toLowerCase().includes(q) || x.tags.some((tag) => tag.toLowerCase().includes(q)))
    .sort((a, b) => Number(inTab.has(b.id)) - Number(inTab.has(a.id)))
    .slice(0, 200)

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) setTabFilter(preferTabId && playlists.some((p) => p.tab.id === preferTabId) ? preferTabId : 'all')
        else setQuery('')
      }}
    >
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-2 p-2">
        <Input autoFocus value={query} placeholder={t('scenes.pickerSearch')} onChange={(e) => setQuery(e.target.value)} />
        {playlists.length > 0 && (
          <Select value={chosen ? chosen.tab.id : 'all'} onValueChange={setTabFilter}>
            <SelectTrigger size="sm" className="w-full" aria-label={t('scenes.pickerPlaylist')} data-testid="picker-playlist">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" className="max-h-72">
              <SelectItem value="all">
                <ListBulletsIcon />
                {t('scenes.pickerAllPlaylists')}
                <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{ofKind.length}</span>
              </SelectItem>
              {playlists.map(({ tab, ids }) => {
                const TabIcon = tabIcon(tab.icon)
                return (
                  <SelectItem key={tab.id} value={tab.id}>
                    <TabIcon />
                    {text(tab.name)}
                    <span className="ml-auto pl-3 text-xs text-muted-foreground tabular-nums">{ids.size}</span>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        )}
        <div className="max-h-64 overflow-y-auto">
          {tracks.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-muted-foreground">{t('scenes.pickerEmpty')}</p>
          ) : (
            tracks.map((track) => (
              <button
                key={track.id}
                type="button"
                className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                onClick={() => {
                  onPick(track.id)
                  setOpen(false)
                  setQuery('')
                }}
              >
                <span className="min-w-0 flex-1 truncate">{track.title}</span>
                {!chosen && inTab.has(track.id) && <span className="shrink-0 text-[0.6875rem] text-muted-foreground">{t('scenes.inPlaylist')}</span>}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** A dashed box with a plus: the empty slot the DM clicks to add something. */
function EmptySlot({ label, ...rest }: { label: string } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-foreground/20 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground focus-visible:border-primary focus-visible:outline-none aria-invalid:border-destructive aria-invalid:bg-destructive/10 aria-invalid:text-destructive"
      {...rest}
    >
      <PlusIcon className="size-4" />
      {label}
    </button>
  )
}

/** A filled slot: the track name, a headphone preview and a remove button. Songs also get a number and a drag handle. */
function FilledSlot({
  trackId,
  index,
  onRemove,
  handle,
  className,
  ...rest
}: { trackId: string; index?: number; onRemove: () => void; handle?: ComponentProps<'span'> } & ComponentProps<'div'>) {
  const { t } = useTranslation()
  const track = useStore((s) => s.library!.tracks.find((x) => x.id === trackId))
  const previewing = useStore((s) => s.previewTrackId === trackId)
  return (
    <div className={cn('flex h-10 items-center gap-1.5 rounded-xl bg-secondary pr-1 pl-1.5', className)} {...rest}>
      {handle ? (
        <span
          {...handle}
          aria-label={t('scenes.dragToReorder')}
          className="flex h-8 w-5 shrink-0 cursor-grab items-center justify-center text-muted-foreground active:cursor-grabbing"
        >
          <DotsSixVerticalIcon className="size-4" weight="bold" />
        </span>
      ) : (
        <span className="w-1" />
      )}
      {index !== undefined && <span className="w-4 shrink-0 text-center text-xs text-muted-foreground tabular-nums">{index + 1}</span>}
      <span className="min-w-0 flex-1 truncate text-sm">{track?.title ?? '?'}</span>
      <IconButton
        icon={previewing ? PauseIcon : HeadphonesIcon}
        size="icon-xs"
        label={previewing ? t('common.stopPreview') : t('common.preview')}
        active={previewing}
        onClick={() => void togglePreview(trackId)}
      />
      <IconButton icon={XIcon} size="icon-xs" label={t('common.remove')} onClick={onRemove} />
    </div>
  )
}

function SortableSongSlot({ trackId, index, onRemove }: { trackId: string; index: number; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: trackId })
  return (
    <FilledSlot
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(isDragging && 'relative z-10 shadow-lg')}
      trackId={trackId}
      index={index}
      onRemove={onRemove}
      handle={{ ...attributes, ...listeners }}
    />
  )
}

function SongSlots({
  queue,
  onChange,
  preferTabId,
  invalid = false
}: {
  queue: string[]
  onChange: (queue: string[]) => void
  preferTabId: string | null
  /** Save was pressed while "repeat these songs" has none: the first empty slot turns red. */
  invalid?: boolean
}) {
  const { t } = useTranslation()
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const empty = queue.length >= MAX_SCENE_SONGS ? 0 : Math.max(1, MIN_SONG_SLOTS - queue.length)
  const onDragEnd = ({ active, over }: DragEndEvent): void => {
    if (!over || active.id === over.id) return
    onChange(arrayMove(queue, queue.indexOf(String(active.id)), queue.indexOf(String(over.id))))
  }
  return (
    <div className="flex flex-col gap-1.5" data-testid="scene-songs">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={queue} strategy={verticalListSortingStrategy}>
          {queue.map((id, index) => (
            <SortableSongSlot key={id} trackId={id} index={index} onRemove={() => onChange(queue.filter((x) => x !== id))} />
          ))}
        </SortableContext>
      </DndContext>
      {Array.from({ length: empty }, (_, i) => (
        <TrackPicker key={`empty-${i}`} kind="music" exclude={queue} preferTabId={preferTabId} onPick={(id) => onChange([...queue, id])}>
          <EmptySlot data-testid="scene-add-song" aria-invalid={invalid && i === 0} label={t('scenes.addSong')} />
        </TrackPicker>
      ))}
    </div>
  )
}

/** The scene's picture: chosen and stored at once (it does not wait for Save), so only an existing scene has one. */
function SceneImage({ scene }: { scene: Scene }) {
  const { t } = useTranslation()
  const url = sceneImageUrl(scene)
  const pick = (): void => void attempt(call('scenes.pickImage', { id: scene.id }))
  return url ? (
    <div className="relative overflow-hidden rounded-2xl">
      <img src={url} alt="" className="aspect-[16/5] w-full object-cover" draggable={false} />
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
      <div className="absolute right-2 bottom-2 flex gap-1.5">
        <Button size="sm" variant="secondary" onClick={pick}>
          <ImageIcon data-icon="inline-start" />
          {t('scenes.imageChange')}
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void attempt(call('scenes.clearImage', { id: scene.id }))}>
          <TrashIcon data-icon="inline-start" />
          {t('common.remove')}
        </Button>
      </div>
    </div>
  ) : (
    <button
      type="button"
      onClick={pick}
      className="flex aspect-[16/5] w-full flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-foreground/20 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
    >
      <ImageIcon className="size-6" />
      {t('scenes.imageAdd')}
      <span className="text-[0.6875rem]">{t('scenes.imageHint')}</span>
    </button>
  )
}

/** Create or edit a scene. A new scene is pre-filled with what is playing now. */
export function SceneDialog({ sceneId, onClose }: { sceneId: string | null; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const settings = useStore((s) => s.settings)!
  const playback = useStore((s) => s.app!.playback)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const openDialog = useStore((s) => s.openDialog)
  const scene = sceneId ? library.scenes.find((s) => s.id === sceneId) : undefined

  const [initial] = useState<SceneDraft>(() => scene ?? draftFromPlayback(playback, library, selectedTabId))
  const [name, setName] = useState(scene ? text(scene.name) : '')
  const [icon, setIcon] = useState(initial.icon)
  const [keepMusic, setKeepMusic] = useState(initial.musicMode === 'keep')
  const [queue, setQueue] = useState<string[]>(initial.queue)
  const [then, setThen] = useState<SceneThen>(initial.then)
  const [tabId, setTabId] = useState<string | null>(initial.tabId)
  const [keepAmbience, setKeepAmbience] = useState(initial.keepAmbience)
  const [ambienceIds, setAmbienceIds] = useState<string[]>(initial.ambienceIds)
  const [randomSfx, setRandomSfx] = useState(initial.randomSfx)
  const [volumes, setVolumes] = useState(initial.volumes)
  const [hotkey, setHotkey] = useState(initial.hotkey)
  const required = useRequired()

  // The scene was deleted elsewhere (another window action, an undo) while this dialog was open.
  const missing = sceneId !== null && !scene
  useEffect(() => {
    if (missing) onClose()
  }, [missing, onClose])
  if (missing) return null

  const playlist = usesPlaylist(then)
  const tab = tabId ? library.tabs.find((x) => x.id === tabId) : undefined
  const needsTab = !keepMusic && playlist && !tab
  const needsSongs = !keepMusic && then === 'repeat' && queue.length === 0
  const canSave = name.trim().length > 0 && !needsTab && !needsSongs
  const tabsForSelect = library.tabs.filter((x) => !x.hidden || x.id === tabId)
  const pads = library.sfxPads.filter((p) => !p.hidden || randomSfx.padIds.includes(p.id))
  const freePads = pads.filter((p) => !randomSfx.padIds.includes(p.id))

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!required.check(canSave)) return
    const fields = {
      icon,
      musicMode: keepMusic ? ('keep' as const) : ('set' as const),
      queue,
      then,
      tabId: playlist ? tabId : null,
      keepAmbience,
      ambienceIds,
      randomSfx,
      volumes,
      hotkey
    }
    // Built-in scenes have a Thai and an English name; only replace them when the DM renamed the scene.
    const saved = scene
      ? await attempt(call('scenes.update', { id: scene.id, ...(trimmed !== text(scene.name) ? { name: trimmed } : {}), ...fields }))
      : await attempt(call('scenes.create', { name: trimmed, ...fields }))
    // On failure the error toast shows and the dialog stays open, so the edits are not lost.
    if (saved) onClose()
  }

  return (
    <AppDialog
      title={scene ? t('scenes.edit') : t('scenes.new')}
      description={scene ? undefined : t('scenes.newDescription')}
      onClose={onClose}
      className="sm:max-w-xl"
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
                  message: t('scenes.deleteConfirm', { name: text(scene.name) }),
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
          <Button data-testid="scene-save" onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <FieldGroup>
        <Field data-invalid={required.mark(!name.trim())}>
          <FieldLabel htmlFor="scene-name">{t('scenes.name')}</FieldLabel>
          <Input
            id="scene-name"
            value={name}
            maxLength={60}
            autoFocus
            placeholder={t('scenes.namePlaceholder')}
            aria-invalid={required.mark(!name.trim())}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
          {required.mark(!name.trim()) && <FieldError>{t('required.name')}</FieldError>}
        </Field>

        {scene && (
          // Only a saved scene can hold a picture; a new one gets it from its card's right-click menu afterwards.
          <Field>
            <FieldLabel>{t('scenes.image')}</FieldLabel>
            <SceneImage scene={scene} />
          </Field>
        )}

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

        <FieldSet data-testid="scene-music">
          <FieldLegend variant="label">{t('scenes.musicLabel')}</FieldLegend>
          <Field orientation="horizontal">
            <Switch id="scene-keep-music" checked={keepMusic} onCheckedChange={setKeepMusic} />
            <div>
              <FieldLabel htmlFor="scene-keep-music" className="font-normal">
                {t('scenes.keepMusic')}
              </FieldLabel>
              <FieldDescription className="text-xs">{t('scenes.keepMusicHint')}</FieldDescription>
            </div>
          </Field>
          {!keepMusic && (
            <>
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-xs text-muted-foreground">{t('scenes.songsFirst')}</span>
                {queue.length > 1 && <span className="text-[0.6875rem] text-muted-foreground">{t('scenes.dragToReorder')}</span>}
              </div>
              <SongSlots queue={queue} onChange={setQueue} preferTabId={playlist ? tabId : null} invalid={required.mark(needsSongs)} />
              <div className="grid grid-cols-2 gap-3">
                <Field>
                  <FieldLabel className="text-xs text-muted-foreground">{t('scenes.thenLabel')}</FieldLabel>
                  <Select value={then} onValueChange={(v) => setThen(v as SceneThen)}>
                    <SelectTrigger className="w-full" data-testid="scene-then">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent position="popper">
                      {(['shuffle', 'sequential', 'repeat', 'stop'] as const).map((value) => {
                        const ThenIcon = THEN_ICONS[value]
                        return (
                          <SelectItem key={value} value={value}>
                            <ThenIcon />
                            {t(`scenes.then.${value}`)}
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                </Field>
                {playlist && (
                  <Field data-invalid={required.mark(needsTab)}>
                    <FieldLabel className={cn('text-xs', !required.mark(needsTab) && 'text-muted-foreground')}>{t('scenes.playlist')}</FieldLabel>
                    <Select value={tabId ?? undefined} onValueChange={setTabId}>
                      <SelectTrigger className="w-full" aria-invalid={required.mark(needsTab)}>
                        <SelectValue placeholder={t('scenes.pickPlaylist')} />
                      </SelectTrigger>
                      <SelectContent position="popper">
                        {tabsForSelect.map((x) => (
                          <SelectItem key={x.id} value={x.id}>
                            {text(x.name)}
                            <span className="text-xs text-muted-foreground">{t('scenes.songCount', { count: playableCount(library, x.id) })}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>
              {needsTab && required.mark(true) && <FieldError className="text-xs">{t('required.playlist')}</FieldError>}
              {needsSongs &&
                (required.mark(true) ? (
                  <FieldError className="text-xs">{t('scenes.repeatNeedsSongs')}</FieldError>
                ) : (
                  <FieldDescription className="text-xs text-warning">{t('scenes.repeatNeedsSongs')}</FieldDescription>
                ))}
              {playlist && tab && playableCount(library, tab.id) === 0 && (
                <FieldDescription className="text-xs text-warning">{t('scenes.emptyPlaylistHint')}</FieldDescription>
              )}
              {then === 'stop' && <FieldDescription className="text-xs">{t(queue.length > 0 ? 'scenes.stopHint' : 'scenes.silenceHint')}</FieldDescription>}
            </>
          )}
        </FieldSet>

        <FieldSet>
          <FieldLegend variant="label">{t('scenes.ambienceLabel')}</FieldLegend>
          <Field orientation="horizontal">
            <Switch id="scene-keep-ambience" checked={keepAmbience} onCheckedChange={setKeepAmbience} />
            <div>
              <FieldLabel htmlFor="scene-keep-ambience" className="font-normal">
                {t('scenes.keepAmbience')}
              </FieldLabel>
              <FieldDescription className="text-xs">{t('scenes.keepAmbienceHint')}</FieldDescription>
            </div>
          </Field>
          {!keepAmbience && (
            <div className="flex flex-col gap-1.5" data-testid="scene-ambience">
              {/* Any number of loops: the chosen ones, then one empty slot to add another. */}
              {ambienceIds.map((id) => (
                <FilledSlot key={id} trackId={id} onRemove={() => setAmbienceIds(ambienceIds.filter((x) => x !== id))} />
              ))}
              {ambienceIds.length < MAX_LIST_AMBIENCE && (
                <TrackPicker kind="ambience" exclude={ambienceIds} onPick={(pick) => setAmbienceIds([...ambienceIds, pick])}>
                  <EmptySlot label={t('scenes.addAmbience')} />
                </TrackPicker>
              )}
            </div>
          )}
        </FieldSet>

        <FieldSet>
          <FieldLegend variant="label">{t('scenes.randomLabel')}</FieldLegend>
          <FieldDescription className="text-xs">{t('scenes.randomHint')}</FieldDescription>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="scene-random">
            {randomSfx.padIds.map((padId) => {
              const pad = library.sfxPads.find((p) => p.id === padId)
              return (
                <span key={padId} className="flex h-8 items-center gap-1 rounded-full bg-secondary pr-1 pl-3 text-sm">
                  <DiceFiveIcon className="size-3.5 text-muted-foreground" />
                  <span className="max-w-40 truncate">{pad ? text(pad.label) : '?'}</span>
                  <IconButton
                    icon={XIcon}
                    size="icon-xs"
                    label={t('common.remove')}
                    onClick={() => setRandomSfx({ ...randomSfx, padIds: randomSfx.padIds.filter((x) => x !== padId) })}
                  />
                </span>
              )
            })}
            {randomSfx.padIds.length < MAX_RANDOM_SFX &&
              (freePads.length === 0 ? (
                randomSfx.padIds.length === 0 && <FieldDescription className="text-xs">{t('scenes.noPads')}</FieldDescription>
              ) : (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex h-8 items-center gap-1 rounded-full border border-dashed border-foreground/20 px-3 text-sm text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
                    >
                      <PlusIcon className="size-3.5" />
                      {t('scenes.addRandom')}
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64 gap-0 p-1.5">
                    <div className="max-h-64 overflow-y-auto">
                      {freePads.map((pad) => (
                        <button
                          key={pad.id}
                          type="button"
                          className="flex w-full items-center rounded-lg px-2 py-1.5 text-left text-sm hover:bg-accent"
                          onClick={() => setRandomSfx({ ...randomSfx, padIds: [...randomSfx.padIds, pad.id] })}
                        >
                          <span className="truncate">{text(pad.label)}</span>
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
              ))}
          </div>
          {randomSfx.padIds.length > 0 && (
            <div className="grid grid-cols-[1fr_auto] items-center gap-4 rounded-2xl px-4 py-3 text-sm ring-1 ring-foreground/10">
              <Slider
                min={RANDOM_RANGE.min}
                max={RANDOM_RANGE.max}
                step={RANDOM_RANGE.step}
                minStepsBetweenThumbs={0}
                value={[Math.min(randomSfx.minSec, RANDOM_RANGE.max), Math.min(randomSfx.maxSec, RANDOM_RANGE.max)]}
                onValueChange={([min, max]) => setRandomSfx({ ...randomSfx, minSec: min ?? RANDOM_RANGE.min, maxSec: max ?? RANDOM_RANGE.max })}
              />
              <span className="min-w-28 text-right text-muted-foreground tabular-nums">
                {t('scenes.randomEvery', { min: randomSfx.minSec, max: randomSfx.maxSec })}
              </span>
            </div>
          )}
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
            <div className="space-y-3 rounded-2xl px-4 py-3 ring-1 ring-foreground/10">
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
