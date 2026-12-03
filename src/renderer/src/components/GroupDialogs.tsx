import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PlusIcon } from '@phosphor-icons/react'
import type { BoardGroup, BoardKind } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@renderer/components/ui/radio-group'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { attempt, useStore, type Dialog } from '../lib/store'
import { useRequired } from '../lib/required'
import { AppDialog } from './AppDialog'

const EMPTY: BoardGroup[] = []
/** The radio value for "in no group" (group ids are UUIDs or "group.*", so this never clashes). */
const NO_GROUP = '__none__'

function useGroups(kind: BoardKind): BoardGroup[] {
  const all = useStore((s) => s.library?.groups ?? EMPTY)
  return all.filter((g) => g.kind === kind)
}

/** The group one sound is in, or null. A sound is in one group at a time since 2.4. */
export function groupOf(groups: readonly BoardGroup[], kind: BoardKind, itemId: string): string | null {
  return groups.find((g) => g.kind === kind && g.itemIds.includes(itemId))?.id ?? null
}

/** Puts one sound in `groupId` (it leaves its old group), or in no group at all. */
export async function saveMembership(kind: BoardKind, itemId: string, groupId: string | null): Promise<void> {
  const holding = (useStore.getState().library?.groups ?? []).filter((g) => g.kind === kind && g.itemIds.includes(itemId))
  if (groupId) {
    if (holding.length === 1 && holding[0]!.id === groupId) return
    await attempt(call('groups.setItems', { id: groupId, add: [itemId], remove: [] }))
    return
  }
  for (const group of holding) await attempt(call('groups.setItems', { id: group.id, add: [], remove: [itemId] }))
}

/** One choice among the board's groups (or none), plus a field to make a new group right there (it gets chosen). */
export function GroupPicker({ kind, value, onChange }: { kind: BoardKind; value: string | null; onChange: (id: string | null) => void }) {
  const { t } = useTranslation()
  const groups = useGroups(kind)
  const [name, setName] = useState('')
  const required = useRequired()

  const create = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!required.check(!!trimmed)) return
    const group = await attempt(call('groups.create', { kind, name: trimmed }))
    if (!group) return
    setName('')
    onChange(group.id)
  }

  return (
    <div className="space-y-3">
      <RadioGroup value={value ?? NO_GROUP} onValueChange={(v) => onChange(v === NO_GROUP ? null : v)} className="grid-cols-2 gap-x-4 gap-y-2.5">
        {[{ id: NO_GROUP, name: t('groups.noGroup') }, ...groups].map((group) => (
          <Field key={group.id} orientation="horizontal" className="min-w-0">
            <RadioGroupItem id={`group-${group.id}`} value={group.id} />
            <FieldLabel htmlFor={`group-${group.id}`} className="min-w-0 truncate font-normal">
              {group.name}
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
      <Field data-invalid={required.mark(!name.trim())}>
        <div className="flex items-center gap-2">
          <Input
            value={name}
            maxLength={60}
            placeholder={t('groups.new')}
            aria-label={t('groups.new')}
            aria-invalid={required.mark(!name.trim())}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              // Enter makes the group here instead of saving the whole dialog.
              e.preventDefault()
              void create()
            }}
          />
          <Button variant="secondary" onClick={() => void create()}>
            <PlusIcon data-icon="inline-start" />
            {t('common.add')}
          </Button>
        </div>
        {required.mark(!name.trim()) && <FieldError>{t('required.name')}</FieldError>}
      </Field>
    </div>
  )
}

/** Make a group, or rename one. A group made from a sound's menu starts with that sound in it. */
export function GroupDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'group' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const group = useStore((s) => s.library?.groups.find((g) => g.id === dialog.groupId))
  const setBoardGroup = useStore((s) => s.setBoardGroup)
  const [name, setName] = useState(group?.name ?? '')
  const required = useRequired()
  if (dialog.groupId && !group) return null

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!required.check(!!trimmed)) return
    if (group) {
      await attempt(call('groups.rename', { id: group.id, name: trimmed }))
    } else {
      const created = await attempt(
        call('groups.create', { kind: dialog.kind, name: trimmed, ...(dialog.itemId ? { itemIds: [dialog.itemId] } : {}) })
      )
      // Open the new group, so the DM sees where it went.
      if (created) setBoardGroup(dialog.kind, created.id)
    }
    onClose()
  }

  return (
    <AppDialog
      title={group ? t('groups.rename') : t('groups.new')}
      onClose={onClose}
      className="sm:max-w-sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()}>{t('common.save')}</Button>
        </>
      }
    >
      <Field data-invalid={required.mark(!name.trim())}>
        <FieldLabel htmlFor="group-name">{t('groups.name')}</FieldLabel>
        <Input
          id="group-name"
          value={name}
          maxLength={60}
          autoFocus
          placeholder={t('groups.namePlaceholder')}
          aria-invalid={required.mark(!name.trim())}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
        {required.mark(!name.trim()) && <FieldError>{t('required.name')}</FieldError>}
      </Field>
    </AppDialog>
  )
}

/** Right-click a sound > Move to group: pick the one group it belongs in. */
export function GroupsDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'groups' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const [selected, setSelected] = useState(() => groupOf(library.groups, dialog.kind, dialog.itemId))
  const name =
    dialog.kind === 'sfx'
      ? text(library.sfxPads.find((p) => p.id === dialog.itemId)?.label ?? '')
      : (library.tracks.find((x) => x.id === dialog.itemId)?.title ?? '')

  const save = async (): Promise<void> => {
    await saveMembership(dialog.kind, dialog.itemId, selected)
    onClose()
  }

  return (
    <AppDialog
      title={t('groups.manageTitle', { name })}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button onClick={() => void save()}>{t('common.save')}</Button>
        </>
      }
    >
      <FieldGroup>
        <Field>
          <GroupPicker kind={dialog.kind} value={selected} onChange={setSelected} />
          <FieldDescription>{t('groups.manageHint')}</FieldDescription>
        </Field>
      </FieldGroup>
    </AppDialog>
  )
}
