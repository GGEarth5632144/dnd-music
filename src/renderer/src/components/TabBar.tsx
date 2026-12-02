import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Ellipsis, EyeOff, Plus } from 'lucide-react'
import type { Tab } from '@shared/types'
import { call } from '../lib/api'
import { cx, text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { TRACK_DRAG_TYPE, succeeded, useStore, type TrackDragPayload } from '../lib/store'
import { announceMove } from './MoveDialog'
import { IconButton, Menu } from './ui'

function SortableTab({ tab, selected, playing }: { tab: Tab; selected: boolean; playing: boolean }) {
  const [dropping, setDropping] = useState(false)
  const lang = useStore((s) => s.app!.language)
  const paused = useStore((s) => s.app!.playback.paused)
  const selectTab = useStore((s) => s.selectTab)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tab.id })
  const Icon = tabIcon(tab.icon)
  return (
    <button
      ref={setNodeRef}
      type="button"
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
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
          (ok) => ok && announceMove(payload.trackIds.length, text(tab.name, lang), mode)
        )
      }}
      className={cx(
        dropping && 'ring-2 ring-gold bg-gold/15 text-text',
        'group relative flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm whitespace-nowrap transition-colors',
        selected ? 'bg-panel-2 text-text' : 'text-muted hover:bg-panel-2/60 hover:text-text',
        isDragging && 'z-10 opacity-80 shadow-lg',
        tab.hidden && 'opacity-50'
      )}
    >
      <Icon className="size-4" style={{ color: tab.color }} />
      <span>{text(tab.name, lang)}</span>
      {tab.hidden && <EyeOff className="size-3.5" />}
      {playing && (
        <span className={cx('eq ml-1', paused && 'paused')} aria-label="playing">
          <span />
          <span />
          <span />
        </span>
      )}
      {selected && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full" style={{ background: tab.color }} />}
    </button>
  )
}

export function TabBar() {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const selectedTabId = useStore((s) => s.selectedTabId)
  const activeTabId = useStore((s) => s.app!.playback.activeTabId)
  const showHidden = useStore((s) => s.showHiddenTabs)
  const setShowHidden = useStore((s) => s.setShowHiddenTabs)
  const openDialog = useStore((s) => s.openDialog)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  const visible = library.tabs.filter((tab) => showHidden || !tab.hidden)
  const ids = visible.map((tab) => tab.id)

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
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line bg-panel px-3">
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto overflow-y-hidden py-1">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
            {visible.map((tab) => (
              <SortableTab key={tab.id} tab={tab} selected={tab.id === selectedTabId} playing={tab.id === activeTabId} />
            ))}
          </SortableContext>
        </DndContext>
      </div>
      <IconButton icon={Plus} label={t('tabs.new')} onClick={() => openDialog({ type: 'tab', tabId: null })} />
      <Menu
        trigger={<IconButton icon={Ellipsis} label={t('common.more')} />}
        items={[
          {
            label: showHidden ? t('tabs.hideHidden') : t('tabs.showHidden'),
            icon: EyeOff,
            onSelect: () => setShowHidden(!showHidden)
          }
        ]}
      />
    </div>
  )
}
