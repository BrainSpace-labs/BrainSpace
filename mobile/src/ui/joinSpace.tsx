import { useCallback, useEffect, type ReactNode } from 'react'
import { JoinSpaceDialog } from '../../../src/renderer/src/components/JoinSpaceDialog'
import { spaceName, useSharedSpacesState, type SharedSpacesState } from '../../../src/renderer/src/sharedSpaces'
import type { Notify } from '../../../src/renderer/src/util'

interface JoinSpace {
  shared: SharedSpacesState
  joinDialog: ReactNode
}

export function useJoinSpace(notify: Notify, onArrived: () => Promise<void>): JoinSpace {
  const shared = useSharedSpacesState(notify)
  const { dialog, join, close, watch } = shared

  useEffect(watch, [watch])
  useEffect(() => {
    const open = (): void => {
      window.api.sharedSpaceTakeOpenedLink().then(
        (link) => link && join(link),
        () => {}
      )
    }
    open()
    return window.api.onSharedSpaceLinkOpened(open)
  }, [join])
  useEffect(() => window.api.onSignInLost(() => notify('The sign-in was interrupted. Start it again.', 'error')), [notify])

  const arrive = useCallback((): Promise<void> => {
    close()
    return onArrived()
  }, [close, onArrived])
  const settle = useCallback(
    (path: string): Promise<void> => {
      notify(`You joined “${spaceName(path)}”`)
      return onArrived()
    },
    [notify, onArrived]
  )

  const joinDialog = dialog?.kind === 'join' && <JoinSpaceDialog link={dialog.link} opening={dialog.opening} notify={notify} onArrived={arrive} onJoined={settle} onClose={close} />
  return { shared, joinDialog }
}
