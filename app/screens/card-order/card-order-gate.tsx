import React, { useEffect } from "react"
import { StackScreenProps } from "@react-navigation/stack"

import { useFeatureFlags } from "@app/config/feature-flags-context"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

import { CardOrderScreen } from "./card-order-screen"
import { CardOrdersScreen } from "./card-orders-screen"

type Props = StackScreenProps<RootStackParamList, "CardOrder">
type ListProps = StackScreenProps<RootStackParamList, "CardOrders">

// The card order routes open only while the feature is on for this build
// (cardOrderEnabledFor). Reached in any other way while it is off, they show
// nothing, load no page and leave at once.
const useCardOrderGate = (navigation: Props["navigation"] | ListProps["navigation"]) => {
  const { cardOrderEnabled } = useFeatureFlags()

  useEffect(() => {
    if (cardOrderEnabled) return
    if (navigation.canGoBack()) {
      navigation.goBack()
    } else {
      navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
    }
  }, [cardOrderEnabled, navigation])
  return cardOrderEnabled
}

export const CardOrderRoute: React.FC<Props> = (props) => {
  if (!useCardOrderGate(props.navigation)) return null
  return <CardOrderScreen {...props} />
}

// "My card orders" sits behind the same switch as the order page.
export const CardOrdersRoute: React.FC<ListProps> = (props) => {
  if (!useCardOrderGate(props.navigation)) return null
  return <CardOrdersScreen {...props} />
}
