'use client'

import { buttonVariants } from 'fumadocs-ui/components/ui/button'
import { useCopyButton } from 'fumadocs-ui/utils/use-copy-button'
import { CheckIcon, CopyIcon } from './site/icons'

export function CopyPrompt({ prompt }: { prompt: string }) {
  const [copied, copy] = useCopyButton(() => navigator.clipboard.writeText(prompt))
  const className = buttonVariants({
    variant: 'outline',
    className: 'mt-3 cursor-pointer gap-2 px-3 text-fd-foreground',
  })

  return (
    <button type="button" className={className} onClick={copy}>
      {copied ? <CheckIcon /> : <CopyIcon />}
      <span aria-live="polite">{copied ? 'Copied' : 'Copy prompt'}</span>
    </button>
  )
}
