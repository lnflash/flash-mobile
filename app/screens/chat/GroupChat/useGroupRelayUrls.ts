import { useMemo } from "react"

import { useFeatureFlags } from "@app/config/feature-flags-context"

import { GROUP_RELAY_URL, isGroupChatAvailable } from "./constants"

/**
 * The relays group chat uses: the build's one group server while group chat
 * is available (isGroupChatAvailable), and none otherwise. Every group hook
 * and screen takes its relays from here, and with none it shows nothing and
 * connects to nothing.
 */
export const useGroupRelayUrls = (): string[] => {
  const { groupChatEnabled } = useFeatureFlags()
  return useMemo(
    () =>
      isGroupChatAvailable(groupChatEnabled, GROUP_RELAY_URL) ? [GROUP_RELAY_URL] : [],
    [groupChatEnabled],
  )
}
