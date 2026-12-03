import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { LightningIcon, PencilSimpleIcon, UploadSimpleIcon } from '@phosphor-icons/react'
import { SFX_CATEGORIES, type SfxCategory, type SfxPad } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@renderer/components/ui/context-menu'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia } from '@renderer/components/ui/empty'
import { Kbd } from '@renderer/components/ui/kbd'
import { ScrollArea, ScrollBar } from '@renderer/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { acceleratorKeys, text } from '../lib/format'
import { attempt, useStore } from '../lib/store'
import { IconButton } from './common'

function Pad({ pad }: { pad: SfxPad }) {
  const { t } = useTranslation()
  const active = useStore((s) => s.app!.playback.sfx.includes(pad.id))
  const openDialog = useStore((s) => s.openDialog)
  const edit = (): void => openDialog({ type: 'pad', padId: pad.id })

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="group/pad relative">
          <Button
            variant="secondary"
            onClick={() => void attempt(call('playback.triggerSfx', { padId: pad.id }))}
            className={cn(
              'relative h-[var(--pad-h)] w-full flex-col items-start justify-start rounded-2xl px-3 py-2.5 text-left whitespace-normal active:scale-[0.97]',
              active && 'bg-primary text-primary-foreground hover:bg-primary/90'
            )}
          >
            <span className="line-clamp-2 pr-5 text-[0.8125rem] leading-tight font-medium">{text(pad.label)}</span>
            {pad.slot !== null && (
              // In the corner, so a two-line name is never cut off.
              <Kbd
                className={cn(
                  'absolute right-2 bottom-2 h-4.5 min-w-4.5 text-[0.625rem]',
                  active && 'bg-primary-foreground/20 text-primary-foreground'
                )}
              >
                {pad.slot}
              </Kbd>
            )}
          </Button>
          <IconButton
            icon={PencilSimpleIcon}
            size="icon-xs"
            label={t('sfx.edit')}
            className="absolute top-1.5 right-1.5 opacity-0 group-hover/pad:opacity-100 focus-visible:opacity-100"
            onClick={edit}
          />
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={edit}>
          <PencilSimpleIcon />
          {t('sfx.edit')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}

/**
 * Grid of one-shot sound pads with a category filter. `columns` comes from Settings > Layout;
 * "auto" fills the width (used when the panel sits under the track list). `header` replaces the title row
 * (the side panel puts its SFX / ambience switch there).
 */
export function SfxBoard({ columns, header }: { columns?: number | 'auto'; header?: ReactNode }) {
  const { t } = useTranslation()
  // Select the stable array from the store and filter outside the selector (a new array per call would re-render forever).
  const allPads = useStore((s) => s.library!.sfxPads)
  const configured = useStore((s) => s.settings!.layout.sfxColumns)
  const sfxModifier = useStore((s) => s.settings!.hotkeys.sfxModifier)
  const openDialog = useStore((s) => s.openDialog)
  const [category, setCategory] = useState<SfxCategory | 'all'>('all')

  const pads = allPads.filter((p) => !p.hidden)
  const present = SFX_CATEGORIES.filter((c) => pads.some((p) => p.category === c))
  const current = category !== 'all' && !present.includes(category) ? 'all' : category
  const shown = current === 'all' ? pads : pads.filter((p) => p.category === current)
  const cols = columns ?? configured

  return (
    <section className="flex h-full min-h-0 flex-col">
      {header ?? (
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <h2 className="flex items-center gap-1.5 text-[0.9375rem] font-semibold">
                <LightningIcon weight="fill" className="size-4 text-primary" />
                {t('sfx.title')}
              </h2>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">{t('sfx.slotHintFor', { modifier: acceleratorKeys(sfxModifier).join('+') })}</TooltipContent>
          </Tooltip>
          <IconButton
            icon={UploadSimpleIcon}
            size="icon-sm"
            label={t('common.import')}
            className="ml-auto"
            onClick={() => openDialog({ type: 'import', paths: [], kind: 'sfx', tabId: null })}
          />
        </div>
      )}
      {present.length > 1 && (
        <ScrollArea className="shrink-0">
          <ToggleGroup
            type="single"
            size="sm"
            spacing={1}
            value={current}
            onValueChange={(v) => v && setCategory(v as SfxCategory | 'all')}
            className="px-4 pb-2"
          >
            {(['all', ...present] as const).map((c) => (
              <ToggleGroupItem
                key={c}
                value={c}
                className="h-7 rounded-full px-3 text-xs text-muted-foreground data-[state=on]:bg-primary/20 data-[state=on]:font-medium data-[state=on]:text-primary data-[state=on]:ring-1 data-[state=on]:ring-primary/50"
              >
                {t(`sfx.categories.${c}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ScrollBar orientation="horizontal" className="h-1.5" />
        </ScrollArea>
      )}
      <ScrollArea className="min-h-0 flex-1">
        {shown.length === 0 ? (
          <Empty className="py-10">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LightningIcon />
              </EmptyMedia>
              <EmptyDescription>{t('sfx.empty')}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div
            className="grid gap-[var(--gap)] px-4 pt-1 pb-4"
            style={{ gridTemplateColumns: cols === 'auto' ? 'repeat(auto-fill, minmax(8.5rem, 1fr))' : `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {shown.map((pad) => (
              <Pad key={pad.id} pad={pad} />
            ))}
          </div>
        )}
      </ScrollArea>
    </section>
  )
}
