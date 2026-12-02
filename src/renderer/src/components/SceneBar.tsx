import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowsClockwiseIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ImageIcon,
  MusicNotesIcon,
  PencilSimpleIcon,
  PlayIcon,
  PlusIcon,
  TrashIcon,
  WavesIcon
} from '@phosphor-icons/react'
import type { Scene } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { captureMusic, sceneImageUrl, sceneSummary } from '../lib/scenes'
import { edgeFadeMask, useHorizontalScroll } from '../lib/horizontal-scroll'
import { attempt, succeeded, useStore } from '../lib/store'
import { ContextActions, Equalizer, IconButton, Shortcut, type MenuAction } from './common'

function playScene(id: string): void {
  void attempt(call('playback.playScene', { sceneId: id }))
}

function SceneCard({ scene, compact }: { scene: Scene; compact?: boolean }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const lang = useStore((s) => s.app!.language)
  const playback = useStore((s) => s.app!.playback)
  const openDialog = useStore((s) => s.openDialog)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: scene.id })
  const active = playback.activeSceneId === scene.id
  const SceneIcon = tabIcon(scene.icon)
  const name = text(scene.name, lang)
  const summary = sceneSummary(scene, library, lang, t)
  const edit = (): void => openDialog({ type: 'scene', sceneId: scene.id })
  const image = sceneImageUrl(scene)

  const actions: MenuAction[] = [
    { label: t('scenes.play'), icon: PlayIcon, onSelect: () => playScene(scene.id) },
    { label: t('common.edit'), icon: PencilSimpleIcon, onSelect: edit },
    {
      label: t('scenes.capture'),
      icon: ArrowsClockwiseIcon,
      onSelect: () =>
        void attempt(call('scenes.update', { id: scene.id, ...captureMusic(playback, library), keepAmbience: false, ambienceIds: playback.ambience }))
    },
    {
      label: scene.image ? t('scenes.imageChange') : t('scenes.imageAdd'),
      icon: ImageIcon,
      onSelect: () => void attempt(call('scenes.pickImage', { id: scene.id }))
    },
    {
      label: t('common.delete'),
      icon: TrashIcon,
      destructive: true,
      separator: true,
      onSelect: () =>
        openDialog({
          type: 'confirm',
          danger: true,
          confirmLabel: t('common.delete'),
          message: t('scenes.deleteConfirm', { name }),
          onConfirm: () => void attempt(call('scenes.delete', { id: scene.id }))
        })
    }
  ]

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div ref={setNodeRef} style={{ transform: CSS.Translate.toString(transform), transition }} className={cn('group/scene relative shrink-0', isDragging && 'z-10')}>
          <Tooltip delayDuration={600}>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                {...attributes}
                {...listeners}
                aria-pressed={active}
                data-testid={`scene-${scene.id.replace(/\W/g, '-')}`}
                onClick={() => playScene(scene.id)}
                className={cn(
                  'relative h-auto justify-start gap-3 overflow-hidden rounded-2xl bg-card text-left ring-1 ring-foreground/5 hover:bg-secondary active:scale-[0.98]',
                  compact ? 'w-40 px-2.5 py-2' : 'w-52 px-3 py-2.5',
                  image && 'text-white hover:bg-card hover:text-white',
                  active && 'ring-2 ring-primary',
                  active && !image && 'bg-primary/15 hover:bg-primary/20',
                  isDragging && 'opacity-80 shadow-lg'
                )}
              >
                {image && (
                  <>
                    <img src={image} alt="" draggable={false} className="pointer-events-none absolute inset-0 size-full object-cover" />
                    {/* Darker on the text side so the name stays readable on any picture. */}
                    <span
                      className={cn(
                        'pointer-events-none absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/25 transition-colors',
                        active && 'from-black/75 via-black/45 to-primary/30'
                      )}
                    />
                  </>
                )}
                <span
                  className={cn(
                    'relative flex shrink-0 items-center justify-center rounded-xl',
                    compact ? 'size-8' : 'size-9',
                    image ? 'bg-white/15 text-white backdrop-blur-sm' : 'bg-secondary text-muted-foreground',
                    active && 'bg-primary text-primary-foreground'
                  )}
                >
                  <SceneIcon weight={active ? 'fill' : undefined} className="size-5" />
                </span>
                <span className="relative min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 pr-4">
                    <span className="truncate text-[0.8125rem] font-medium">{name}</span>
                    {active && <Equalizer paused={playback.paused} className="shrink-0" />}
                  </span>
                  <span
                    className={cn(
                      'flex items-center gap-1.5 text-[0.6875rem]',
                      image ? 'text-white/75' : 'text-muted-foreground',
                      active && !image && 'text-foreground/70'
                    )}
                  >
                    <span className="truncate">{summary.music}</span>
                    {summary.ambienceBadge && (
                      <span className="flex shrink-0 items-center gap-0.5">
                        <WavesIcon className="size-3" />
                        {summary.ambienceBadge}
                      </span>
                    )}
                  </span>
                </span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="max-w-72 space-y-1">
              <span className="flex items-start gap-1.5">
                <MusicNotesIcon className="mt-0.5 size-3 shrink-0" />
                {summary.music}
              </span>
              <span className="flex items-start gap-1.5">
                <WavesIcon className="mt-0.5 size-3 shrink-0" />
                {summary.ambience}
              </span>
              <span className="block opacity-70">{t('scenes.tooltip')}</span>
              {scene.hotkey && <Shortcut accelerator={scene.hotkey} />}
            </TooltipContent>
          </Tooltip>
          <IconButton
            icon={PencilSimpleIcon}
            size="icon-xs"
            label={t('scenes.edit')}
            className={cn(
              'absolute top-1.5 right-1.5 opacity-0 group-hover/scene:opacity-100 focus-visible:opacity-100',
              image && 'text-white hover:bg-white/20 hover:text-white'
            )}
            onClick={edit}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-64">
        <ContextActions items={actions} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Row of scene cards above the tabs. One click switches the whole mood (playlist, ambience, levels);
 * drag to reorder, right-click for more. The wheel scrolls the row; arrows appear when there is more to see.
 */
export function SceneBar({ compact }: { compact?: boolean }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const openDialog = useStore((s) => s.openDialog)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const scroll = useHorizontalScroll<HTMLDivElement>()
  const scenes = library.scenes
  const ids = scenes.map((s) => s.id)
  const newScene = (): void => openDialog({ type: 'scene', sceneId: null })

  const onDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const order = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    const byId = new Map(scenes.map((s) => [s.id, s]))
    useStore.getState().setLibrary({ ...library, scenes: order.map((id) => byId.get(id)!) })
    void succeeded(call('scenes.reorder', { ids: order }))
  }

  const mask = edgeFadeMask(scroll.canLeft, scroll.canRight)

  return (
    <div className={cn('flex shrink-0 items-center gap-1', compact ? '' : 'px-3 pb-2')} data-testid="scene-bar">
      <IconButton
        icon={CaretLeftIcon}
        size="icon-sm"
        label={t('scenes.scrollLeft')}
        disabled={!scroll.canLeft}
        className={cn(!scroll.canLeft && !scroll.canRight && 'hidden')}
        onClick={() => scroll.scrollBy(-1)}
      />
      <div
        ref={scroll.ref}
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={mask ? { maskImage: mask } : undefined}
      >
        <div className="flex w-max items-stretch gap-2 px-0.5 py-1">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
              {scenes.map((scene) => (
                <SceneCard key={scene.id} scene={scene} compact={compact} />
              ))}
            </SortableContext>
          </DndContext>
          {scenes.length === 0 && (
            // With no scenes yet, a full-size card explains what the row is for.
            <Button
              variant="ghost"
              data-testid="scene-first"
              onClick={newScene}
              className="h-auto shrink-0 justify-start gap-3 rounded-2xl border border-dashed border-foreground/15 px-3 py-2.5 text-left text-muted-foreground hover:text-foreground"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-secondary">
                <PlusIcon className="size-4" />
              </span>
              <span>
                <span className="block text-[0.8125rem] font-medium">{t('scenes.new')}</span>
                <span className="block text-[0.6875rem]">{t('scenes.emptyHint')}</span>
              </span>
            </Button>
          )}
        </div>
      </div>
      <IconButton
        icon={CaretRightIcon}
        size="icon-sm"
        label={t('scenes.scrollRight')}
        disabled={!scroll.canRight}
        className={cn(!scroll.canLeft && !scroll.canRight && 'hidden')}
        onClick={() => scroll.scrollBy(1)}
      />
      {scenes.length > 0 && (
        // Outside the scrolling row so it stays in reach however many scenes there are.
        <IconButton data-testid="scene-new" icon={PlusIcon} size="icon-sm" label={`${t('scenes.new')} (${t('scenes.newHint')})`} onClick={newScene} />
      )}
    </div>
  )
}
