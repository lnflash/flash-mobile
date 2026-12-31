import { useEffect, useRef } from "react"
import NetInfo from "@react-native-community/netinfo"

/**
 * Calls `onReturn` each time the phone is on a network again after it was on
 * none. Whether the internet is there too shows a moment later.
 *
 * For use below GaloyClient only: its NetInfo.configure() cuts off everyone
 * who listened before.
 */
export const useOnNetworkReturn = (onReturn: () => void) => {
  const latest = useRef(onReturn)
  latest.current = onReturn

  useEffect(() => {
    let hadNone = false
    return NetInfo.addEventListener(({ isConnected }) => {
      if (isConnected === false) hadNone = true
      if (!isConnected || !hadNone) return
      hadNone = false
      latest.current()
    })
  }, [])
}
