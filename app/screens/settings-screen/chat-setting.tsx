import { usePersistentStateContext } from "@app/store/persistent-state"
import { SettingsRow } from "./row"
import { Switch } from "@rneui/themed"
import React from "react"
import { useI18nContext } from "@app/i18n/i18n-react"

export const ChatSetting: React.FC = () => {
  const { persistentState, updateState } = usePersistentStateContext()
  const { LL } = useI18nContext()
  return (
    <SettingsRow
      title={LL.SettingsScreen.enableChat()}
      leftIcon="chat"
      action={null}
      rightIcon={
        <Switch
          accessibilityLabel={LL.SettingsScreen.enableChat()}
          value={Boolean(persistentState.chatEnabled)}
          onValueChange={(enabled) => {
            updateState((state) => {
              if (state)
                return {
                  ...state,
                  chatEnabled: enabled,
                }
              return undefined
            })
          }}
        />
      }
    />
  )
}
