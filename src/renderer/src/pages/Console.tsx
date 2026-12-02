import { useEffect } from 'react'
import { useStore } from '../lib/store'
import { AmbiencePanel } from '../components/AmbiencePanel'
import { NowPlaying } from '../components/NowPlaying'
import { SfxBoard } from '../components/SfxBoard'
import { TabBar } from '../components/TabBar'
import { TabPanel } from '../components/TabPanel'

export function Console() {
  const tabs = useStore((s) => s.library!.tabs)
  const selectedTabId = useStore((s) => s.selectedTabId)
  const showHidden = useStore((s) => s.showHiddenTabs)
  const selectTab = useStore((s) => s.selectTab)

  // Keep a valid tab selected after deletes, hides or on first load.
  useEffect(() => {
    const visible = tabs.filter((tab) => showHidden || !tab.hidden)
    if (!visible.some((tab) => tab.id === selectedTabId)) selectTab(visible[0]?.id ?? null)
  }, [tabs, selectedTabId, showHidden, selectTab])

  return (
    <div className="flex h-full flex-col">
      <TabBar />
      <div className="flex min-h-0 flex-1">
        <div className="min-w-0 flex-1">
          <TabPanel />
        </div>
        <aside className="flex w-[22rem] shrink-0 flex-col border-l border-line bg-panel/40">
          <AmbiencePanel />
          <SfxBoard />
        </aside>
      </div>
      <NowPlaying />
    </div>
  )
}
