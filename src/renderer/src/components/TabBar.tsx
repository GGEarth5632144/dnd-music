import type { TFunction } from 'i18next'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowCounterClockwiseIcon, DotsThreeIcon, EyeIcon, EyeSlashIcon, GearSixIcon, PlayIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import type { Tab } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from '@renderer/components/ui/dropdown-menu'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { edgeFadeMask, useHorizontalScroll } from '../lib/horizontal-scroll'
import { tabIcon } from '../lib/icons'
import { SlidingIndicator } from '../lib/motion'
import { TRACK_DRAG_TYPE, attempt, succeeded, useStore, type TrackDragPayload } from '../lib/store'
import { ContextActions, Equalizer, IconButton, type MenuAction } from './common'
import { announceMove } from './MoveDialog'

/** What right-clicking a tab offers: the same things as its settings dialog, without opening it first. */
function tabActions(tab: Tab, t: TFunction): MenuAction[] {
  const { openDialog } = useStore.getState()
  const name = text(tab.name)
  return [
    {
      label: t('tabs.playTab'),
      icon: PlayIcon,
      onSelect: () => void attempt(call('playback.playTab', { tabId: tab.id }))
    },
    {
      label: t('tabs.edit'),
      icon: GearSixIcon,
      onSelect: () => openDialog({ type: 'tab', tabId: tab.id })
    },
    {
      label: tab.hidden ? t('common.unhide') : t('common.hide'),
      icon: tab.hidden ? EyeIcon : EyeSlashIcon,
      onSelect: () => void attempt(call('tabs.setHidden', { id: tab.id, hidden: !tab.hidden }))
    },
    tab.source === 'builtin'
      ? {
          label: t('common.reset'),
          icon: ArrowCounterClockwiseIcon,
          separator: true,
          onSelect: () =>
            openDialog({
              type: 'confirm',
              confirmLabel: t('common.reset'),
              message: t('tabs.resetConfirm', { name }),
              onConfirm: () => void attempt(call('tabs.reset', { id: tab.id }))
            })
        }
      : {
          label: t('common.delete'),
          icon: TrashIcon,
          destructive: true,
          separator: true,
          onSelect: () =>
            openDialog({
              type: 'confirm',
              danger: true,
              confirmLabel: t('common.delete'),
              message: t('tabs.deleteConfirm', { name }),
              onConfirm: () => void attempt(call('tabs.delete', { id: tab.id }))
            })
        }
  ]
}

function SortableTab({ tab, selected, playing, reordering }: { tab: Tab; selected: boolean; playing: boolean; reordering: boolean }) {
  const { t } = useTranslation()
  const [dropping, setDropping] = useState(false)
  const paused = useStore((s) => s.app!.playback.paused)
  const showIcon = useStore((s) => s.settings!.layout.showTabIcons)
  const selectTab = useStore((s) => s.selectTab)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id })
  const TabIcon = tabIcon(tab.icon)

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <Button
          ref={setNodeRef}
          variant="ghost"
          size="sm"
          style={{ transform: CSS.Translate.toString(transform), transition }}
          {...attributes}
          {...listeners}
          // After the dnd-kit attributes, which would otherwise reset aria-pressed.
          aria-pressed={selected}
          data-active={selected}
          onClick={() => selectTab(tab.id)}
          // Tracks dragged from a list can be dropped on a tab: plain drop moves, Ctrl+drop also keeps them where they were.
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(TRACK_DRAG_TYPE)) return
            e.preventDefault()
            e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move'
            setDropping(true)
          }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => {
            setDropping(false)
            const raw = e.dataTransfer.getData(TRACK_DRAG_TYPE)
            if (!raw) return
            e.preventDefault()
            const payload = JSON.parse(raw) as TrackDragPayload
            if (payload.fromTabId === tab.id) return
            const mode = e.ctrlKey ? 'copy' : 'move'
            void succeeded(
              call('tabs.moveTracks', {
                trackIds: payload.trackIds,
                fromTabId: payload.fromTabId,
                toTabId: tab.id,
                mode
              })
            ).then((ok) => ok && announceMove(payload.trackIds.length, text(tab.name), mode))
          }}
          className={cn(
            'relative z-10 h-8 gap-2 rounded-full px-3.5 text-[0.8125rem] text-muted-foreground transition-colors duration-300 hover:bg-secondary/60 hover:text-foreground',
            // The accent-coloured highlight that slides behind the tabs marks the open one; the tab itself stays clear.
            selected && 'font-medium text-primary-foreground hover:bg-transparent hover:text-primary-foreground dark:hover:bg-transparent',
            // While tabs are being reordered the highlight is hidden, so the open tab fills itself.
            selected && reordering && 'bg-primary hover:bg-primary dark:hover:bg-primary',
            dropping && 'bg-primary/15 text-primary ring-2 ring-primary',
            isDragging && 'z-10 opacity-80 shadow-lg',
            tab.hidden && 'opacity-50'
          )}
        >
          {showIcon && <TabIcon weight={selected ? 'fill' : undefined} />}
          <span>{text(tab.name)}</span>
          {tab.hidden && <EyeSlashIcon className="size-3.5" />}
          {playing && <Equalizer paused={paused} className={cn('ml-0.5', selected && 'text-current')} />}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        <ContextActions items={tabActions(tab, t)} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** Horizontal, scrollable row of tab chips. Drag to reorder; drop tracks onto a chip to move them there. */
export function TabBar() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const selectedTabId = useStore((s) => s.selectedTabId)
  const activeTabId = useStore((s) => s.app!.playback.activeTabId)
  const showHidden = useStore((s) => s.showHiddenTabs)
  const setShowHidden = useStore((s) => s.setShowHiddenTabs)
  const openDialog = useStore((s) => s.openDialog)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const scroll = useHorizontalScroll<HTMLDivElement>()
  const rowRef = useRef<HTMLDivElement>(null)
  /** The highlight would stay behind while the open tab is dragged to a new place, so it hides until the drop. */
  const [dragging, setDragging] = useState(false)
  const mask = edgeFadeMask(scroll.canLeft, scroll.canRight)

  const visible = library.tabs.filter((tab) => showHidden || !tab.hidden)
  const ids = visible.map((tab) => tab.id)
  const hiddenCount = library.tabs.filter((tab) => tab.hidden).length

  const onDragEnd = (event: DragEndEvent): void => {
    setDragging(false)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const reordered = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    const hidden = library.tabs.filter((tab) => !reordered.includes(tab.id)).map((tab) => tab.id)
    const order = [...reordered, ...hidden]
    const byId = new Map(library.tabs.map((tab) => [tab.id, tab]))
    useStore.getState().setLibrary({ ...library, tabs: order.map((id) => byId.get(id)!) })
    void succeeded(call('tabs.reorder', { ids: order }))
  }

  return (
    <div className="flex shrink-0 items-center gap-1 px-3 pb-2">
      {/* A card-coloured strip so the tabs read as one control, not text floating on the background. */}
      <div
        ref={scroll.ref}
        data-testid="tab-bar"
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden rounded-full bg-card ring-1 ring-foreground/5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={mask ? { maskImage: mask } : undefined}
      >
        <div ref={rowRef} className="relative flex w-max items-center gap-1 p-1">
          <SlidingIndicator
            containerRef={rowRef}
            watch={[selectedTabId, ids.join(',')]}
            hidden={dragging}
            className="rounded-full bg-primary shadow-sm"
          />
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={() => setDragging(true)}
            onDragCancel={() => setDragging(false)}
            onDragEnd={onDragEnd}
          >
            <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
              {visible.map((tab) => (
                <SortableTab key={tab.id} tab={tab} selected={tab.id === selectedTabId} playing={tab.id === activeTabId} reordering={dragging} />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      </div>
      <IconButton icon={PlusIcon} size="icon-sm" label={t('tabs.new')} onClick={() => openDialog({ type: 'tab', tabId: null })} />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="rounded-full" aria-label={t('common.more')}>
            <DotsThreeIcon weight="bold" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuCheckboxItem
            checked={showHidden}
            disabled={hiddenCount === 0 && !showHidden}
            onCheckedChange={(v) => setShowHidden(v === true)}
          >
            {t('tabs.showHidden')}
            {hiddenCount > 0 && <span className="ml-auto text-xs text-muted-foreground">{hiddenCount}</span>}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
