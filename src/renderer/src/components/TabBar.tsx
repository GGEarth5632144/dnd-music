import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { DotsThreeIcon, EyeSlashIcon, PlusIcon } from '@phosphor-icons/react'
import type { Tab } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { edgeFadeMask, useHorizontalScroll } from '../lib/horizontal-scroll'
import { tabIcon } from '../lib/icons'
import { TRACK_DRAG_TYPE, succeeded, useStore, type TrackDragPayload } from '../lib/store'
import { Equalizer, IconButton } from './common'
import { announceMove } from './MoveDialog'

function SortableTab({ tab, selected, playing }: { tab: Tab; selected: boolean; playing: boolean }) {
  const [dropping, setDropping] = useState(false)
  const paused = useStore((s) => s.app!.playback.paused)
  const showIcon = useStore((s) => s.settings!.layout.showTabIcons)
  const selectTab = useStore((s) => s.selectTab)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id })
  const TabIcon = tabIcon(tab.icon)

  return (
    <Button
      ref={setNodeRef}
      variant="ghost"
      size="sm"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      // After the dnd-kit attributes, which would otherwise reset aria-pressed.
      aria-pressed={selected}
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
        void succeeded(call('tabs.moveTracks', { trackIds: payload.trackIds, fromTabId: payload.fromTabId, toTabId: tab.id, mode })).then(
          (ok) => ok && announceMove(payload.trackIds.length, text(tab.name), mode)
        )
      }}
      className={cn(
        'h-8 gap-2 rounded-full px-3.5 text-[0.8125rem] text-muted-foreground hover:bg-secondary/60 hover:text-foreground',
        // The open tab is filled with the accent colour, so it is never in doubt which one is showing.
        selected && 'bg-primary font-medium text-primary-foreground shadow-sm hover:bg-primary/90 hover:text-primary-foreground dark:hover:bg-primary/90',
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
  const mask = edgeFadeMask(scroll.canLeft, scroll.canRight)

  const visible = library.tabs.filter((tab) => showHidden || !tab.hidden)
  const ids = visible.map((tab) => tab.id)
  const hiddenCount = library.tabs.filter((tab) => tab.hidden).length

  const onDragEnd = (event: DragEndEvent): void => {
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
        <div className="flex w-max items-center gap-1 p-1">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
              {visible.map((tab) => (
                <SortableTab key={tab.id} tab={tab} selected={tab.id === selectedTabId} playing={tab.id === activeTabId} />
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
          <DropdownMenuCheckboxItem checked={showHidden} disabled={hiddenCount === 0 && !showHidden} onCheckedChange={(v) => setShowHidden(v === true)}>
            {t('tabs.showHidden')}
            {hiddenCount > 0 && <span className="ml-auto text-xs text-muted-foreground">{hiddenCount}</span>}
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
