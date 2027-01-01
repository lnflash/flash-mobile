import { useEffect, useRef } from "react"
import NetInfo from "@react-native-community/netinfo"

/**
 * Calls `onChange` each time there is a new reason to connect: the phone is on
 * a network after it was on none, it went from one to another (after airplane
 * mode phones take mobile data first and Wi-Fi seconds later), or our API can
 * be reached again after it could not be.
 *
 * For use below GaloyClient only: its NetInfo.configure() cuts off everyone
 * who listened before.
 */
export const useOnNetworkChange = (onChange: () => void) => {
  const latest = useRef(onChange)
  latest.current = onChange

  useEffect(() => {
    // Undefined until NetInfo knows, which is no change.
    let network: string | undefined
    let outOfReach = false
    return NetInfo.addEventListener(({ type, isConnected, isInternetReachable }) => {
      if (isConnected === null) return
      const before = network
      network = isConnected ? type : "none"
      const joined = isConnected && before !== undefined && before !== network
      const withinReach = outOfReach && isInternetReachable === true
      // It says null, not known, while it asks again.
      if (isInternetReachable !== null) outOfReach = !isInternetReachable
      if (joined || withinReach) latest.current()
    })
  }, [])
}
