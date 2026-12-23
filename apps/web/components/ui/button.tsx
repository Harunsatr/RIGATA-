import type { ComponentProps } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function Button({ className, variant = 'primary', asChild, type = 'button', ...props }:
  ComponentProps<'button'> & { variant?: 'primary' | 'outline' | 'ghost'; asChild?: boolean }) {
  const Component = asChild ? Slot : 'button'
  return <Component type={asChild ? undefined : type} className={twMerge(clsx('button', 'button-'+variant, className))} {...props} />
}
