import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from 'lucide-react'
import { TAB_COLORS } from '@shared/types'
import { call } from '../lib/api'
import { cx, text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, succeeded, useStore, type Dialog } from '../lib/store'
import { Button, Modal, inputClass } from './ui'

/** Shows a "moved to tab" toast; used by the dialog and by drag-and-drop onto a tab. */
export function announceMove(count: number, tabName: string, mode: 'move' | 'copy'): void {
  useStore
    .getState()
    .pushToast({ level: 'success', code: mode === 'move' ? 'ui.move.moved' : 'ui.move.copied', params: { count, tab: tabName } })
}

/** Moves (or also adds) one or many tracks to another tab, or to a tab created right here. */
export function MoveDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'move' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const tabs = useStore((s) => s.library!.tabs)
  const lang = useStore((s) => s.app!.language)
  const [mode, setMode] = useState<'move' | 'copy'>('move')
  const [newName, setNewName] = useState('')
  const count = dialog.trackIds.length

  const moveTo = async (tabId: string, tabName: string): Promise<void> => {
    onClose()
    const ok = await succeeded(call('tabs.moveTracks', { trackIds: dialog.trackIds, fromTabId: dialog.fromTabId, toTabId: tabId, mode }))
    if (ok) announceMove(count, tabName, mode)
  }

  const createAndMove = async (): Promise<void> => {
    const name = newName.trim().slice(0, 60)
    if (!name) return
    const color = TAB_COLORS[tabs.length % TAB_COLORS.length]!
    const tab = await attempt(call('tabs.create', { name, icon: 'music', color }))
    if (tab) await moveTo(tab.id, name)
  }

  return (
    <Modal title={t('move.title', { count })} onClose={onClose} width="max-w-xl">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {(['move', 'copy'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cx(
                'rounded-lg border px-3 py-2 text-left text-sm',
                mode === m ? 'border-gold bg-gold/15 text-gold' : 'border-line text-muted hover:text-text'
              )}
            >
              <div className="font-medium">{t(m === 'move' ? 'move.modeMove' : 'move.modeCopy')}</div>
              <div className="text-xs opacity-80">
                {t(m === 'move' ? (dialog.fromTabId ? 'move.modeMoveHint' : 'move.modeMoveAllHint') : 'move.modeCopyHint')}
              </div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tabs
            .filter((tab) => tab.id !== dialog.fromTabId)
            .map((tab) => {
              const Icon = tabIcon(tab.icon)
              const name = text(tab.name, lang)
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => void moveTo(tab.id, name)}
                  className="flex items-center gap-2 rounded-lg border border-line bg-panel-2 px-3 py-2 text-left text-sm hover:border-gold/60"
                >
                  <Icon className="size-4 shrink-0" style={{ color: tab.color }} />
                  <span className="truncate">{name}</span>
                </button>
              )
            })}
        </div>
        <div className="flex gap-2">
          <input
            className={inputClass}
            placeholder={t('move.newTab')}
            value={newName}
            maxLength={60}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void createAndMove()
            }}
          />
          <Button icon={Plus} className="shrink-0 whitespace-nowrap" disabled={!newName.trim()} onClick={() => void createAndMove()}>
            {t('move.create')}
          </Button>
        </div>
        <p className="text-xs text-muted">{t('move.dragHint')}</p>
      </div>
    </Modal>
  )
}
