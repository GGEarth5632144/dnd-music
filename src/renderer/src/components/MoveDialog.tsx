import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowsLeftRightIcon, CopyIcon, PlusIcon } from '@phosphor-icons/react'
import { TAB_COLORS } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renderer/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@renderer/components/ui/input-group'
import { ToggleGroup, ToggleGroupItem } from '@renderer/components/ui/toggle-group'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { tabIcon } from '../lib/icons'
import { attempt, succeeded, useStore, type Dialog } from '../lib/store'
import { useRequired } from '../lib/required'
import { AppDialog } from './AppDialog'

/** Shows a "moved to tab" toast; used by the dialog and by drag-and-drop onto a tab. */
export function announceMove(count: number, tabName: string, mode: 'move' | 'copy'): void {
  useStore.getState().pushToast({ level: 'success', code: mode === 'move' ? 'ui.move.moved' : 'ui.move.copied', params: { count, tab: tabName } })
}

/** Moves (or also adds) one or many tracks to another tab, or to a tab created right here. */
export function MoveDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'move' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const tabs = useStore((s) => s.library!.tabs)
  const [mode, setMode] = useState<'move' | 'copy'>('move')
  const [newName, setNewName] = useState('')
  const required = useRequired()
  const count = dialog.trackIds.length

  const moveTo = async (tabId: string, tabName: string): Promise<void> => {
    onClose()
    const ok = await succeeded(call('tabs.moveTracks', { trackIds: dialog.trackIds, fromTabId: dialog.fromTabId, toTabId: tabId, mode }))
    if (ok) announceMove(count, tabName, mode)
  }

  const createAndMove = async (): Promise<void> => {
    const name = newName.trim().slice(0, 60)
    if (!required.check(!!name)) return
    const color = TAB_COLORS[tabs.length % TAB_COLORS.length]!
    const tab = await attempt(call('tabs.create', { name, icon: 'music', color }))
    if (tab) await moveTo(tab.id, name)
  }

  const modeHint = mode === 'move' ? (dialog.fromTabId ? 'move.modeMoveHint' : 'move.modeMoveAllHint') : 'move.modeCopyHint'

  return (
    <AppDialog title={t('move.title', { count })} description={t('move.dragHint')} onClose={onClose} className="sm:max-w-xl">
      <FieldGroup>
        <Field>
          <ToggleGroup
            type="single"
            variant="outline"
            spacing={0}
            value={mode}
            onValueChange={(v) => v && setMode(v as 'move' | 'copy')}
            className="w-full"
          >
            <ToggleGroupItem value="move" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
              <ArrowsLeftRightIcon />
              {t('move.modeMove')}
            </ToggleGroupItem>
            <ToggleGroupItem value="copy" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
              <CopyIcon />
              {t('move.modeCopy')}
            </ToggleGroupItem>
          </ToggleGroup>
          <FieldDescription>{t(modeHint)}</FieldDescription>
        </Field>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tabs
            .filter((tab) => tab.id !== dialog.fromTabId)
            .map((tab) => {
              const TabIcon = tabIcon(tab.icon)
              const name = text(tab.name)
              return (
                <Button key={tab.id} variant="secondary" className="h-11 justify-start rounded-2xl" onClick={() => void moveTo(tab.id, name)}>
                  <TabIcon data-icon="inline-start" />
                  <span className="truncate">{name}</span>
                </Button>
              )
            })}
        </div>
        <Field data-invalid={required.mark(!newName.trim())}>
          <FieldLabel htmlFor="move-new-tab">{t('move.newTab')}</FieldLabel>
          <InputGroup>
            <InputGroupInput
              id="move-new-tab"
              value={newName}
              aria-invalid={required.mark(!newName.trim())}
              maxLength={60}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void createAndMove()}
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton variant="default" size="xs" onClick={() => void createAndMove()}>
                <PlusIcon />
                {t('move.create')}
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
          {required.mark(!newName.trim()) && <FieldError>{t('required.name')}</FieldError>}
        </Field>
      </FieldGroup>
    </AppDialog>
  )
}
