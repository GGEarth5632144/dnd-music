import { Fragment, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import type { Icon } from '@phosphor-icons/react'
import { Button } from '@renderer/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@renderer/components/ui/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator } from '@renderer/components/ui/dropdown-menu'
import { Kbd, KbdGroup } from '@renderer/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { acceleratorKeys } from '../lib/format'

/** Icon-only shadcn Button with a tooltip, so every icon still says what it does. */
export function IconButton({
  icon: IconComponent,
  label,
  shortcut,
  active,
  size = 'icon',
  variant = 'ghost',
  weight,
  className,
  ...rest
}: Omit<ComponentProps<typeof Button>, 'size' | 'children'> & {
  icon: Icon
  label: string
  shortcut?: string
  active?: boolean
  size?: 'icon' | 'icon-sm' | 'icon-lg' | 'icon-xs'
  weight?: ComponentProps<Icon>['weight']
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={variant}
          size={size}
          aria-label={label}
          aria-pressed={active}
          className={cn('rounded-full', active && 'bg-primary/15 text-primary hover:bg-primary/20 hover:text-primary', className)}
          {...rest}
        >
          <IconComponent weight={weight ?? (active ? 'fill' : undefined)} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>
        <span>{label}</span>
        {shortcut && <Shortcut accelerator={shortcut} className="ml-2" />}
      </TooltipContent>
    </Tooltip>
  )
}

export function Shortcut({ accelerator, className }: { accelerator: string; className?: string }) {
  const keys = acceleratorKeys(accelerator)
  if (keys.length === 0) return null
  return (
    <KbdGroup className={className}>
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </KbdGroup>
  )
}

/** Three animated bars that mark whatever is playing. */
export function Equalizer({ paused, className }: { paused?: boolean; className?: string }) {
  return (
    <span className={cn('eq text-primary', paused && 'paused', className)} aria-hidden>
      <span />
      <span />
      <span />
    </span>
  )
}

/** Apple-style grouped list: a rounded card whose rows are separated by hairlines. */
export function Group({ title, footer, children, className }: { title?: string; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('space-y-2', className)}>
      {title && <h3 className="px-4 text-[0.8125rem] font-medium text-muted-foreground">{title}</h3>}
      <div className="divide-y divide-border overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/5">{children}</div>
      {footer && <div className="px-4 text-xs leading-relaxed text-muted-foreground">{footer}</div>}
    </section>
  )
}

/** One row inside a Group: label (and optional hint) on the left, the control on the right. */
export function Row({ label, hint, children, className }: { label: ReactNode; hint?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-h-[var(--row-h)] items-center gap-6 px-4 py-2.5', className)}>
      <div className="min-w-0 flex-1">
        <div className="text-sm">{label}</div>
        {hint && <div className="mt-0.5 text-xs leading-snug text-muted-foreground">{hint}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

/** One entry of a row's "more" menu; the same list feeds the dropdown and the right-click menu. */
export interface MenuAction {
  label: string
  icon?: Icon
  onSelect: () => void
  disabled?: boolean
  destructive?: boolean
  /** Draw a divider above this entry. */
  separator?: boolean
}

export function DropdownActions({ items }: { items: MenuAction[] }) {
  return items.map((item) => (
    <Fragment key={item.label}>
      {item.separator && <DropdownMenuSeparator />}
      <DropdownMenuItem variant={item.destructive ? 'destructive' : 'default'} disabled={item.disabled} onSelect={item.onSelect}>
        {item.icon && <item.icon />}
        {item.label}
      </DropdownMenuItem>
    </Fragment>
  ))
}

export function ContextActions({ items }: { items: MenuAction[] }) {
  return items.map((item) => (
    <Fragment key={item.label}>
      {item.separator && <ContextMenuSeparator />}
      <ContextMenuItem variant={item.destructive ? 'destructive' : 'default'} disabled={item.disabled} onSelect={item.onSelect}>
        {item.icon && <item.icon />}
        {item.label}
      </ContextMenuItem>
    </Fragment>
  ))
}

/** Page title in the large, bold Apple style. */
export function PageTitle({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex items-end gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-[1.75rem] leading-tight font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 truncate text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  )
}
