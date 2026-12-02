import { useEffect } from 'react'
import { cn } from 'cn'
import { useStore } from '../lib/store'
import { NowPlaying } from '../components/NowPlaying'
import { SceneBar } from '../components/SceneBar'
import { SfxBoard } from '../components/SfxBoard'
import { TabBar } from '../components/TabBar'
import { TabPanel } from '../components/TabPanel'

const CARD = 'min-h-0 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5'

export function Console() {
  const tabs = useStore((s) => s.library!.tabs)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const showHidden = useStore((s) => s.showHiddenTabs)
  const selectTab = useStore((s) => s.selectTab)
  const { sfxPanel, sfxColumns, showScenes } = useStore((s) => s.settings!.layout)

  // Keep a valid tab selected after deletes, hides or on first load.
  useEffect(() => {
    const visible = tabs.filter((tab) => showHidden || !tab.hidden)
    if (!visible.some((tab) => tab.id === selectedTabId)) selectTab(visible[0]?.id ?? null)
  }, [tabs, selectedTabId, showHidden, selectTab])

  const side = sfxPanel === 'left' || sfxPanel === 'right'
  // Each pad column is about 7rem wide, plus the panel's own padding.
  const sideWidth = `${sfxColumns * 7 + 2}rem`

  return (
    <div className="flex h-full flex-col">
      {showScenes && <SceneBar />}
      <TabBar />
      <div className={cn('flex min-h-0 flex-1 gap-3 px-3 pb-3', sfxPanel === 'bottom' && 'flex-col', sfxPanel === 'left' && 'flex-row-reverse')}>
        <div className={cn(CARD, 'min-w-0 flex-1')}>
          <TabPanel />
        </div>
        {side && (
          <aside className={cn(CARD, 'shrink-0')} style={{ width: sideWidth }}>
            <SfxBoard />
          </aside>
        )}
        {sfxPanel === 'bottom' && (
          <aside className={cn(CARD, 'h-[min(18rem,40%)] shrink-0')}>
            <SfxBoard columns="auto" />
          </aside>
        )}
      </div>
      <NowPlaying />
    </div>
  )
}
