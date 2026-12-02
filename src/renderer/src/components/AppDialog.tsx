import type { ReactNode } from 'react'
import { cn } from 'cn'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@renderer/components/ui/dialog'

/** The app's standard modal: shadcn Dialog with a title, a scrolling body and a footer row. */
export function AppDialog({
  title,
  description,
  children,
  footer,
  onClose,
  className
}: {
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  className?: string
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn('max-h-[calc(100vh-4rem)] grid-rows-[auto_minmax(0,1fr)_auto] sm:max-w-lg', className)}
        {...(description ? {} : { 'aria-describedby': undefined })}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <div className="-mx-6 min-h-0 overflow-y-auto px-6 py-0.5">{children}</div>
        {footer && <DialogFooter className="items-center">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  )
}
