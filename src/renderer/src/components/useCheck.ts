import { useEffect, useRef, type MutableRefObject } from 'react'

export function useCheck(checkRef: MutableRefObject<(() => void) | null>, checked: boolean, answered: boolean, check: () => void): void {
  const latest = useRef(() => {})
  latest.current = () => answered && check()
  useEffect(() => {
    checkRef.current = checked ? null : () => latest.current()
    return () => {
      checkRef.current = null
    }
  }, [checkRef, checked])
}
