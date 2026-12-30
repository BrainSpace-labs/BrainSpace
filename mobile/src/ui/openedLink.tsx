import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Modal } from '../../../src/renderer/src/components/Modal'
import { Button } from '../../../src/renderer/src/components/shadcn/button'
import { errorMessage, type Notify } from '../../../src/renderer/src/util'

interface OpenedLink {
  linkDialog: ReactNode
  closeLink: () => boolean
}

export function useOpenedLink(notify: Notify): OpenedLink {
  const [link, setLink] = useState<string | null>(null)

  useEffect(() => {
    const open = (): void => {
      window.api.sharedSpaceTakeOpenedLink().then(
        (opened) => opened && setLink(opened),
        () => {}
      )
    }
    open()
    return window.api.onSharedSpaceLinkOpened(open)
  }, [])

  const closeLink = useCallback((): boolean => {
    if (link === null) return false
    setLink(null)
    return true
  }, [link])

  const copy = (text: string): void => {
    window.api.copyText(text).then(
      () => {
        setLink(null)
        notify('Link copied')
      },
      (e: unknown) => notify(errorMessage(e), 'error')
    )
  }

  const linkDialog = link !== null && (
    <Modal title="Join on your computer" onClose={() => setLink(null)} footer={<Button onClick={() => copy(link)}>Copy link</Button>}>
      <p>You’re invited to a shared space. The phone app cannot join one yet.</p>
      <p>Send the link to your computer and open it there, or paste it in BrainSpace under All spaces › Join a shared space….</p>
    </Modal>
  )
  return { linkDialog, closeLink }
}
