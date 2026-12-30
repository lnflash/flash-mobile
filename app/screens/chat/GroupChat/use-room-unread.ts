import { useEffect, useState } from "react"

import { getLastSeen, subscribeToLastSeen } from "../utils"
import type { GroupRoom, ShownMessage } from "./group-room"

/** What the room is called where the last read date of each chat is kept. */
export const roomReadKey = (room: GroupRoom) =>
  `room:${room.server.url}:${room.userPublicKey}`

/** Whether the room's newest message is one the user has yet to read. */
export const useRoomUnread = (
  room: GroupRoom | undefined,
  newest: ShownMessage | undefined,
): boolean => {
  const [lastSeen, setLastSeen] = useState<{ room: GroupRoom; at: number }>()

  useEffect(() => {
    if (!room) return undefined
    let current = true
    const read = async () => {
      const at = await getLastSeen(roomReadKey(room))
      if (current) setLastSeen({ room, at })
    }
    read()
    const unsubscribe = subscribeToLastSeen(read)
    return () => {
      current = false
      unsubscribe()
    }
  }, [room])

  return Boolean(
    newest &&
      newest.authorId !== room?.userPublicKey &&
      lastSeen?.room === room &&
      lastSeen !== undefined &&
      newest.createdAt > lastSeen.at,
  )
}
