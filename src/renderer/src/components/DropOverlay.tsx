import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UploadSimpleIcon } from '@phosphor-icons/react'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@renderer/components/ui/empty'
import { useStore } from '../lib/store'

/** Dropping files or folders anywhere on the window opens the import dialog for the selected tab. */
export function DropOverlay() {
  const { t } = useTranslation()
  const [active, setActive] = useState(false)

  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const onEnter = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth++
      setActive(true)
    }
    const onLeave = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setActive(false)
    }
    const onOver = (e: DragEvent): void => {
      if (hasFiles(e)) e.preventDefault()
    }
    const onDrop = (e: DragEvent): void => {
      e.preventDefault()
      depth = 0
      setActive(false)
      const files = [...(e.dataTransfer?.files ?? [])]
      const paths = files.map((file) => window.api.pathForFile(file)).filter(Boolean)
      if (paths.length === 0) return
      const { selectedTabId, view, openDialog, dialog } = useStore.getState()
      // With the import dialog already open, the files go into it (keeping its kind and target tab).
      if (dialog?.type === 'import') openDialog({ ...dialog, paths })
      else openDialog({ type: 'import', paths, kind: 'music', tabId: view === 'console' ? selectedTabId : null })
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  if (!active) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center bg-background/70 p-8 backdrop-blur-md animate-in fade-in-0">
      <Empty className="max-w-md rounded-4xl border-2 border-dashed border-primary bg-card/80 p-12">
        <EmptyHeader>
          <EmptyMedia variant="icon" className="size-14 rounded-2xl bg-primary/15 text-primary">
            <UploadSimpleIcon className="size-7" />
          </EmptyMedia>
          <EmptyTitle className="text-lg">{t('import.dropHere')}</EmptyTitle>
          <EmptyDescription>{t('import.formats')}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    </div>
  )
}
