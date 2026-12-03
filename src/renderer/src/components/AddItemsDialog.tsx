import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { FolderSimpleIcon, MagnifyingGlassIcon, MusicNotesIcon } from '@phosphor-icons/react'
import type { Library } from '@shared/types'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@renderer/components/ui/alert-dialog'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { Checkbox } from '@renderer/components/ui/checkbox'
import { FieldError } from '@renderer/components/ui/field'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@renderer/components/ui/input-group'
import { ScrollArea } from '@renderer/components/ui/scroll-area'
import { call } from '../lib/api'
import { text } from '../lib/format'
import { attempt, useStore, type AddTarget, type Dialog } from '../lib/store'
import { useRequired } from '../lib/required'
import { AppDialog } from './AppDialog'

interface Candidate {
  id: string
  name: string
  tags: string[]
  /** Where it is now: its group, or the other playlists holding the song. Empty when it is nowhere yet. */
  homes: string[]
}

/** Everything that can still go into the target, by name, with where each one is now. */
function candidatesFor(target: AddTarget, library: Pick<Library, 'sfxPads' | 'tracks' | 'tabs' | 'groups'>): Candidate[] {
  const byName = (a: Candidate, b: Candidate): number => a.name.localeCompare(b.name)
  if (target.kind === 'music') {
    const tab = library.tabs.find((x) => x.id === target.tabId)
    const here = new Set(tab?.trackIds)
    return library.tracks
      .filter((x) => x.kind === 'music' && !x.hidden && !here.has(x.id))
      .map((x) => ({
        id: x.id,
        name: x.title,
        tags: x.tags,
        homes: library.tabs.filter((other) => other.id !== target.tabId && other.trackIds.includes(x.id)).map((other) => text(other.name))
      }))
      .sort(byName)
  }
  const groups = library.groups.filter((g) => g.kind === target.kind)
  const here = new Set(groups.find((g) => g.id === target.groupId)?.itemIds)
  const homes = (id: string): string[] => groups.filter((g) => g.id !== target.groupId && g.itemIds.includes(id)).map((g) => g.name)
  const items =
    target.kind === 'sfx'
      ? library.sfxPads.filter((p) => !p.hidden && !here.has(p.id)).map((p) => ({ id: p.id, name: text(p.label), tags: [] as string[] }))
      : library.tracks.filter((x) => x.kind === 'ambience' && !x.hidden && !here.has(x.id)).map((x) => ({ id: x.id, name: x.title, tags: x.tags }))
  return items.map((item) => ({ ...item, homes: homes(item.id) })).sort(byName)
}

/**
 * The "+" of an SFX or ambience group, and "Add from library" of a playlist: tick sounds (or songs) and add them.
 * A sound is in one group at a time, so picking one that already has a group asks first, then moves it. A song
 * may be in several playlists, so for songs the DM can also keep them where they are.
 */
export function AddItemsDialog({ dialog, onClose }: { dialog: Extract<Dialog, { type: 'addItems' }>; onClose: () => void }) {
  const { t } = useTranslation()
  const { target } = dialog
  const sfxPads = useStore((s) => s.library!.sfxPads)
  const tracks = useStore((s) => s.library!.tracks)
  const tabs = useStore((s) => s.library!.tabs)
  const groups = useStore((s) => s.library!.groups)
  const pushToast = useStore((s) => s.pushToast)
  const required = useRequired()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [confirming, setConfirming] = useState(false)

  const music = target.kind === 'music'
  const targetName = music
    ? (() => {
        const tab = tabs.find((x) => x.id === target.tabId)
        return tab ? text(tab.name) : null
      })()
    : (groups.find((g) => g.id === target.groupId)?.name ?? null)

  // The group or playlist was deleted while the picker was open.
  useEffect(() => {
    if (targetName === null) onClose()
  }, [targetName, onClose])

  const candidates = useMemo(() => candidatesFor(target, { sfxPads, tracks, tabs, groups }), [target, sfxPads, tracks, tabs, groups])
  const q = query.trim().toLowerCase()
  const visible = q ? candidates.filter((c) => c.name.toLowerCase().includes(q) || c.tags.some((tag) => tag.toLowerCase().includes(q))) : candidates
  const pickedSet = new Set(picked)
  const allVisiblePicked = visible.length > 0 && visible.every((c) => pickedSet.has(c.id))
  const movers = candidates.filter((c) => pickedSet.has(c.id) && c.homes.length > 0)
  const nothingPicked = picked.length === 0

  if (targetName === null) return null

  const toggle = (id: string, on: boolean): void => setPicked((prev) => (on ? [...prev, id] : prev.filter((x) => x !== id)))
  const toggleVisible = (on: boolean): void => {
    const ids = new Set(visible.map((c) => c.id))
    setPicked((prev) => (on ? [...new Set([...prev, ...ids])] : prev.filter((x) => !ids.has(x))))
  }

  const add = async (mode: 'move' | 'copy'): Promise<void> => {
    setConfirming(false)
    const ok = music
      ? await attempt(call('tabs.moveTracks', { trackIds: picked, fromTabId: null, toTabId: target.tabId, mode }).then(() => true))
      : await attempt(call('groups.setItems', { id: target.groupId, add: picked, remove: [] }).then(() => true))
    if (!ok) return
    pushToast({ level: 'success', code: 'ui.add.added', params: { count: picked.length, name: targetName } })
    onClose()
  }

  const submit = (): void => {
    if (!required.check(!nothingPicked)) return
    if (movers.length > 0) setConfirming(true)
    else void add(music ? 'copy' : 'move')
  }

  return (
    <AppDialog
      title={t(music ? 'add.titleSongs' : 'add.titleSounds', { name: targetName })}
      description={t(music ? 'add.hintSongs' : 'add.hintSounds')}
      onClose={onClose}
      className="sm:max-w-lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button data-testid="add-items-confirm" onClick={submit}>
            {nothingPicked ? t('common.add') : t('add.addCount', { count: picked.length })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <InputGroup>
          <InputGroupAddon>
            <MagnifyingGlassIcon />
          </InputGroupAddon>
          <InputGroupInput autoFocus value={query} placeholder={t('add.search')} aria-label={t('add.search')} onChange={(e) => setQuery(e.target.value)} />
        </InputGroup>

        <div
          data-invalid={required.mark(nothingPicked)}
          className="overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/10 transition-shadow data-[invalid=true]:ring-2 data-[invalid=true]:ring-destructive"
        >
          {candidates.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t(music ? 'add.nothingSongs' : 'add.nothingSounds')}</p>
          ) : (
            <>
              <label className="flex h-10 cursor-pointer items-center gap-3 border-b border-border px-4 text-xs text-muted-foreground">
                <Checkbox checked={allVisiblePicked} disabled={visible.length === 0} onCheckedChange={(on) => toggleVisible(on === true)} />
                <span className="flex-1">{t('add.selectAll')}</span>
                <span className="tabular-nums">{t('add.pickedCount', { count: picked.length })}</span>
              </label>
              <ScrollArea className="h-72">
                {visible.length === 0 ? (
                  <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t('add.noMatch')}</p>
                ) : (
                  <ul className="p-1.5" data-testid="add-items-list">
                    {visible.map((c) => {
                      const on = pickedSet.has(c.id)
                      return (
                        <li key={c.id}>
                          <label
                            className={cn(
                              'flex h-10 cursor-pointer items-center gap-3 rounded-xl px-2.5 text-sm transition-colors hover:bg-secondary',
                              on && 'bg-primary/10 hover:bg-primary/15'
                            )}
                          >
                            <Checkbox checked={on} onCheckedChange={(v) => toggle(c.id, v === true)} />
                            <span className="min-w-0 flex-1 truncate">{c.name}</span>
                            {c.homes.length > 0 && (
                              <Badge variant="secondary" className="max-w-44 shrink-0 gap-1 font-normal text-muted-foreground">
                                {music ? <MusicNotesIcon className="size-3" /> : <FolderSimpleIcon className="size-3" />}
                                <span className="truncate">{c.homes[0]}</span>
                                {c.homes.length > 1 && <span>+{c.homes.length - 1}</span>}
                              </Badge>
                            )}
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </ScrollArea>
            </>
          )}
        </div>
        {required.mark(nothingPicked) && <FieldError>{t('required.pick')}</FieldError>}
      </div>

      <AlertDialog open={confirming} onOpenChange={(open) => !open && setConfirming(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('add.moveTitle', { name: targetName })}</AlertDialogTitle>
            <AlertDialogDescription>{t(music ? 'add.movePlaylists' : 'add.moveGroups', { count: movers.length })}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-sm" data-testid="add-items-movers">
            {movers.slice(0, 20).map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="min-w-0 truncate font-medium">{c.name}</span>
                <span className="shrink-0 text-muted-foreground">{t('add.nowIn', { name: c.homes.join(', ') })}</span>
              </li>
            ))}
            {movers.length > 20 && <li className="text-muted-foreground">{t('add.andMore', { count: movers.length - 20 })}</li>}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel variant="secondary">{t('common.cancel')}</AlertDialogCancel>
            {music && (
              <Button variant="secondary" onClick={() => void add('copy')}>
                {t('add.keepBoth')}
              </Button>
            )}
            <Button data-testid="add-items-move" onClick={() => void add('move')}>
              {t(music ? 'add.moveHere' : 'add.move')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppDialog>
  )
}
