import type { ButtonHTMLAttributes, ReactNode } from 'react'

export const controlClass =
  'w-full rounded-xl border border-line bg-card px-3 py-2.5 outline-none transition focus:border-accent-ink focus:ring-2 focus:ring-accent-ink/30'

const buttonStyles = {
  primary: 'bg-accent text-on-accent hover:brightness-110',
  quiet: 'bg-fill text-ink hover:bg-fill-strong',
  danger: 'bg-clay/10 text-clay-ink hover:bg-clay/20',
  ghost: 'hover:bg-fill',
} as const

export function Button({
  variant = 'primary',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof buttonStyles }) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${buttonStyles[variant]} ${className}`}
      {...props}
    />
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
    </label>
  )
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <p role="alert" data-testid="form-error" className="rounded-xl bg-clay/10 px-3 py-2 text-sm text-clay-ink">
      {children}
    </p>
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[20px] bg-card shadow-card p-5 ${className}`}>{children}</section>
}
