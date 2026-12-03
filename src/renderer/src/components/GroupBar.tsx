import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import type { BoardGroup, BoardKind } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { call } from '../lib/api'
import { edgeFadeMask, useHorizontalScroll } from '../lib/horizontal-scroll'
import { SlidingIndicator } from '../lib/motion'
import { attempt, succeeded, useStore } from '../lib/store'
import { ContextActions, IconButton } from './common'

/** A chip's own look; the tinted highlight that marks the chosen one slides behind the chips. */
const CHIP = cn(
  'relative z-10 h-7 shrink-0 rounded-full px-3 text-xs font-normal text-muted-foreground transition-colors duration-300',
  'hover:bg-secondary/60 hover:text-foreground data-[active=true]:font-medium data-[active=true]:text-primary',
  'data-[active=true]:hover:bg-transparent data-[active=true]:hover:text-primary'
)

const EMPTY: BoardGroup[] = []

/**
 * The groups of one board (SFX or ambience) and the chip chosen on it. A chosen group that was deleted falls
 * back to "All".
 */
export function useBoardGroup(kind: BoardKind): { groups: BoardGroup[]; current: BoardGroup | null } {
  // Select the stable array and filter outside the selector (a new array per call would re-render forever).
  const all = useStore((s) => s.library?.groups ?? EMPTY)
  const chosen = useStore((s) => s.boardGroup[kind])
  const groups = all.filter((g) => g.kind === kind)
  return { groups, current: groups.find((g) => g.id === chosen) ?? null }
}

function SortableChip({ group, active, kind }: { group: BoardGroup; active: boolean; kind: BoardKind }) {
  const { t } = useTranslation()
  const setBoardGroup = useStore((s) => s.setBoardGroup)
  const openDialog = useStore((s) => s.openDialog)
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: group.id })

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
          aria-pressed={active}
          data-active={active}
          onClick={() => setBoardGroup(kind, group.id)}
          className={cn(CHIP, isDragging && 'z-20 bg-secondary opacity-90 shadow-md')}
        >
          {group.name}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-48">
        <ContextActions
          items={[
            {
              label: t('groups.rename'),
              icon: PencilSimpleIcon,
              onSelect: () => openDialog({ type: 'group', kind, groupId: group.id })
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
                  message: t('groups.deleteConfirm', { name: group.name }),
                  onConfirm: () => void attempt(call('groups.delete', { id: group.id }))
                })
            }
          ]}
        />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * The chips above a board: "All", then the DM's own groups (drag to reorder, right-click to rename or delete),
 * then "+" to make a new group, like the playlist tabs above the songs.
 */
export function GroupBar({ kind }: { kind: BoardKind }) {
  const { t } = useTranslation()
  const { groups, current } = useBoardGroup(kind)
  const setBoardGroup = useStore((s) => s.setBoardGroup)
  const openDialog = useStore((s) => s.openDialog)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const scroll = useHorizontalScroll<HTMLDivElement>()
  const rowRef = useRef<HTMLDivElement>(null)
  /** The highlight would stay behind while the chosen chip is dragged, so it hides until the drop. */
  const [dragging, setDragging] = useState(false)
  const mask = edgeFadeMask(scroll.canLeft, scroll.canRight)
  const ids = groups.map((g) => g.id)
  const value = current?.id ?? 'all'

  const onDragEnd = (event: DragEndEvent): void => {
    setDragging(false)
    const { active, over } = event
    if (!over || active.id === over.id) return
    const order = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    // Show the new order at once; the library confirms it a moment later.
    const library = useStore.getState().library
    if (library) {
      const byId = new Map(library.groups.map((g) => [g.id, g]))
      const others = library.groups.filter((g) => g.kind !== kind)
      useStore.getState().setLibrary({ ...library, groups: [...others, ...order.map((id) => byId.get(id)!)] })
    }
    void succeeded(call('groups.reorder', { kind, ids: order }))
  }

  return (
    <div className="flex shrink-0 items-center gap-1.5 px-4 pb-3" data-testid={`group-bar-${kind}`}>
      <div
        ref={scroll.ref}
        className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={mask ? { maskImage: mask } : undefined}
      >
        <div ref={rowRef} className="relative flex w-max items-center gap-1.5 py-0.5">
          <SlidingIndicator
            containerRef={rowRef}
            watch={[value, ids.join(',')]}
            hidden={dragging}
            className="rounded-full bg-primary/15 ring-1 ring-primary/45"
          />
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={value === 'all'}
            data-active={value === 'all'}
            onClick={() => setBoardGroup(kind, 'all')}
            className={CHIP}
          >
            {t('groups.all')}
          </Button>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragStart={() => setDragging(true)}
            onDragCancel={() => setDragging(false)}
            onDragEnd={onDragEnd}
          >
            <SortableContext items={ids} strategy={horizontalListSortingStrategy}>
              {groups.map((group) => (
                <SortableChip key={group.id} group={group} active={group.id === value} kind={kind} />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      </div>
      <IconButton
        icon={PlusIcon}
        size="icon-xs"
        label={t('groups.new')}
        data-testid={`group-new-${kind}`}
        className="shrink-0 rounded-full"
        onClick={() => openDialog({ type: 'group', kind, groupId: null })}
      />
    </div>
  )
}
