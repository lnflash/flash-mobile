import { useEffect, useMemo, useSyncExternalStore } from "react"
import { AppState } from "react-native"

import { useFeatureFlags } from "@app/config/feature-flags-context"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useOnNetworkChange } from "@app/hooks/use-on-network-change"
import { getSigner } from "@app/nostr/signer"

import { useChatContext } from "../chatContext"
import { GroupServer, groupServerFor } from "./constants"
import { EMPTY_ROOM, GroupRoom, RoomState } from "./group-room"

/**
 * The group chat server for the signed-in instance, or undefined while there
 * is no group chat (groupServerFor). Every group row and screen asks this
 * first, and without a server shows nothing and connects to nothing.
 */
export const useGroupServer = (): GroupServer | undefined => {
  const { groupChatEnabled } = useFeatureFlags()
  const { appConfig } = useAppConfig()
  return groupServerFor(groupChatEnabled, appConfig.galoyInstance.id)
}

// One room at a time, shared by the inbox row and the room's own screen.
let current: GroupRoom | undefined

const roomFor = (
  server: GroupServer | undefined,
  userPublicKey: string | null,
): GroupRoom | undefined => {
  if (current?.server !== server || current?.userPublicKey !== userPublicKey) {
    current =
      server && userPublicKey
        ? new GroupRoom(server, userPublicKey, getSigner)
        : undefined
  }
  return current
}

const subscribeToNothing = () => () => undefined
const emptyRoom = () => EMPTY_ROOM

/**
 * The room, connected while `shown` is true and the app is in front. The room
 * is undefined while there is no group chat or no chat key.
 */
export const useGroupRoom = (
  shown: boolean,
): { room: GroupRoom | undefined; state: RoomState } => {
  const server = useGroupServer()
  const { userPublicKey } = useChatContext()
  const room = useMemo(() => roomFor(server, userPublicKey), [server, userPublicKey])
  const state = useSyncExternalStore(
    room?.subscribe ?? subscribeToNothing,
    room?.getState ?? emptyRoom,
  )

  useEffect(() => {
    if (!room || !shown) return undefined
    // Not "inactive": iOS reports that for a glance at the notifications.
    const follow = (appState: string) => room.setInFront(appState !== "background")
    follow(AppState.currentState)
    const subscription = AppState.addEventListener("change", follow)
    const unwatch = room.watch()
    return () => {
      subscription.remove()
      unwatch()
      // Signed out, another account, or group chat went away.
      if (current !== room) room.close()
    }
  }, [room, shown])

  useOnNetworkChange(() => room?.networkChanged())

  return { room, state }
}
