import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PlusIcon } from '@phosphor-icons/react'
import type { BoardGroup, BoardKind } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { attempt, useStore, type Dialog } from '../lib/store'
import { AppDialog } from './AppDialog'

const EMPTY: BoardGroup[] = []

function useGroups(kind: BoardKind): BoardGroup[] {
  const all = useStore((s) => s.library?.groups ?? EMPTY)
  return all.filter((g) => g.kind === kind)
}

/** Saves which groups one sound is in, touching only the groups that changed. */
export async function saveMembership(kind: BoardKind, itemId: string, wanted: string[]): Promise<void> {
  const groups = (useStore.getState().library?.groups ?? []).filter((g) => g.kind === kind)
  for (const group of groups) {
    const has = group.itemIds.includes(itemId)
    const want = wanted.includes(group.id)
    if (has !== want) {
      await attempt(call('groups.setItems', { id: group.id, add: want ? [itemId] : [], remove: want ? [] : [itemId] }))
    }
  }
}

/** Ticks for every group of a board, plus a field to make a new group right there (it starts ticked). */
export function GroupChecklist({
  kind,
  selected,
  onChange
}: {
  kind: BoardKind
  selected: string[]
  onChange: (ids: string[]) => void
}) {
  const { t } = useTranslation()
  const groups = useGroups(kind)
  const [name, setName] = useState('')

  const create = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) return
    const group = await attempt(call('groups.create', { kind, name: trimmed }))
    if (!group) return
    setName('')
    onChange([...selected, group.id])
  }

  return (
    <div className="space-y-3">
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('groups.none')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-2.5">
          {groups.map((group) => (
            <Field key={group.id} orientation="horizontal" className="min-w-0">
              <Checkbox
                id={`group-${group.id}`}
                checked={selected.includes(group.id)}
                onCheckedChange={(checked) =>
                  onChange(checked === true ? [...selected, group.id] : selected.filter((id) => id !== group.id))
                }
              />
              <FieldLabel htmlFor={`group-${group.id}`} className="min-w-0 truncate font-normal">
                {group.name}
              </FieldLabel>
            </Field>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <Input
          value={name}
          maxLength={60}
          placeholder={t('groups.new')}
          aria-label={t('groups.new')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Enter makes the group here instead of saving the whole dialog.
            e.preventDefault()
            void create()
          }}
        />
        <Button variant="secondary" disabled={!name.trim()} onClick={() => void create()}>
          <PlusIcon data-icon="inline-start" />
          {t('common.add')}
        </Button>
      </div>
    </div>
  )
}

/** Make a group, or rename one. A group made from a sound's menu starts with that sound in it. */
export function GroupDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'group' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const group = useStore((s) => s.library?.groups.find((g) => g.id === dialog.groupId))
  const setBoardGroup = useStore((s) => s.setBoardGroup)
  const [name, setName] = useState(group?.name ?? '')
  if (dialog.groupId && !group) return null

  const save = async (): Promise<void> => {
    const trimmed = name.trim()
    if (!trimmed) return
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
          <Button disabled={!name.trim()} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <Field>
        <FieldLabel htmlFor="group-name">{t('groups.name')}</FieldLabel>
        <Input
          id="group-name"
          value={name}
          maxLength={60}
          autoFocus
          placeholder={t('groups.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
      </Field>
    </AppDialog>
  )
}

/** Right-click a sound > Groups: tick the groups it belongs in. */
export function GroupsDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'groups' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const library = useStore((s) => s.library)!
  const initial = library.groups.filter((g) => g.kind === dialog.kind && g.itemIds.includes(dialog.itemId)).map((g) => g.id)
  const [selected, setSelected] = useState(initial)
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
          <GroupChecklist kind={dialog.kind} selected={selected} onChange={setSelected} />
          <FieldDescription>{t('groups.manageHint')}</FieldDescription>
        </Field>
      </FieldGroup>
    </AppDialog>
  )
}
