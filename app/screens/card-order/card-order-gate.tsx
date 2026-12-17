import React, { useEffect } from "react"
import { StackScreenProps } from "@react-navigation/stack"

import { useFeatureFlags } from "@app/config/feature-flags-context"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

import { CardOrderScreen } from "./card-order-screen"

type Props = StackScreenProps<RootStackParamList, "CardOrder">

// The CardOrder route opens the order page only while the feature is on for
// this build (cardOrderEnabledFor). Reached in any other way while it is off,
// it shows nothing, loads no page and leaves at once.
export const CardOrderRoute: React.FC<Props> = (props) => {
  const { cardOrderEnabled } = useFeatureFlags()
  const { navigation } = props

  useEffect(() => {
    if (cardOrderEnabled) return
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
    }
  }, [cardOrderEnabled, navigation])

  if (!cardOrderEnabled) return null
  return <CardOrderScreen {...props} />
}
