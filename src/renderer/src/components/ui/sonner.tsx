import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CheckCircleIcon, InfoIcon, WarningIcon, XCircleIcon, SpinnerIcon } from "@phosphor-icons/react"

/** shadcn Toaster; the theme comes from the app's own appearance setting instead of next-themes. */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      className="toaster group"
      icons={{
        success: <CheckCircleIcon className="size-4 text-success" weight="fill" />,
        info: <InfoIcon className="size-4" />,
        warning: <WarningIcon className="size-4 text-warning" weight="fill" />,
        error: <XCircleIcon className="size-4 text-destructive" weight="fill" />,
        loading: <SpinnerIcon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "calc(var(--radius) * 1.4)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast !shadow-lg !font-sans",
          actionButton: "!bg-primary !text-primary-foreground !rounded-full",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
