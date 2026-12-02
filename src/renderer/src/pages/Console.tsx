import { useEffect, useRef } from 'react'
import { cn } from 'cn'
import { LayoutSchema } from '@shared/types'
import { patchGroup, useStore } from '../lib/store'
import { NowPlaying } from '../components/NowPlaying'
import { SceneBar } from '../components/SceneBar'
import { SidePanel } from '../components/SidePanel'
import { Splitter, useSplitSize } from '../components/Splitter'
import { TabBar } from '../components/TabBar'
import { TabPanel } from '../components/TabPanel'

const CARD = 'min-h-0 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5'
const DEFAULTS = LayoutSchema.parse({})
const SFX_RANGE = { min: 15, max: 60 }
const PLAYER_RANGE = { min: 8, max: 45 }

export function Console() {
  const tabs = useStore((s) => s.library!.tabs)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const showHidden = useStore((s) => s.showHiddenTabs)
  const selectTab = useStore((s) => s.selectTab)
  const { sfxPanel, showScenes, sfxSize, playerSize } = useStore((s) => s.settings!.layout)
  const root = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const sfx = useSplitSize(sfxSize, (size) => patchGroup('layout', { sfxSize: size }))
  const player = useSplitSize(playerSize, (size) => patchGroup('layout', { playerSize: size }))

  // Keep a valid tab selected after deletes, hides or on first load.
  useEffect(() => {
    const visible = tabs.filter((tab) => showHidden || !tab.hidden)
    if (!visible.some((tab) => tab.id === selectedTabId)) selectTab(visible[0]?.id ?? null)
  }, [tabs, selectedTabId, showHidden, selectTab])

  const side = sfxPanel === 'left' || sfxPanel === 'right'
  const showSfx = sfxPanel !== 'hidden'

  return (
    <div ref={root} className="flex h-full flex-col">
      {showScenes && <SceneBar />}
      <TabBar />
      <div ref={body} className={cn('flex min-h-0 flex-1 px-3', sfxPanel === 'bottom' && 'flex-col', sfxPanel === 'left' && 'flex-row-reverse')}>
        <div className={cn(CARD, 'min-w-0 flex-1')}>
          <TabPanel />
        </div>
        {showSfx && (
          <>
            <Splitter
              edge={sfxPanel === 'bottom' ? 'bottom' : sfxPanel === 'left' ? 'left' : 'right'}
              container={body}
              size={sfx.size}
              {...SFX_RANGE}
              defaultSize={DEFAULTS.sfxSize}
              onLive={sfx.setLive}
              onCommit={sfx.commit}
            />
            <aside data-testid="sfx-panel" className={cn(CARD, 'shrink-0')} style={side ? { width: `${sfx.size}%` } : { height: `${sfx.size}%` }}>
              <SidePanel columns={side ? undefined : 'auto'} />
            </aside>
          </>
        )}
      </div>
      <Splitter
        edge="bottom"
        container={root}
        size={player.size}
        {...PLAYER_RANGE}
        defaultSize={DEFAULTS.playerSize}
        onLive={player.setLive}
        onCommit={player.commit}
        className="mx-3"
      />
      <NowPlaying size={player.size} />
    </div>
  )
}
