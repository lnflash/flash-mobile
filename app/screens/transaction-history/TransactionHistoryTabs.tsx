import React from "react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { createMaterialTopTabNavigator } from "@react-navigation/material-top-tabs"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// screens
import { USDTransactionHistory } from "./USDTransactionHistory"
import { BTCTransactionHistory } from "./BTCTransactionHistory"

// hooks
import { useI18nContext } from "@app/i18n/i18n-react"
import { usePersistentStateContext } from "@app/store/persistent-state"

const Tab = createMaterialTopTabNavigator()

type Props = StackScreenProps<RootStackParamList, "TransactionHistoryTabs">

export const TransactionHistoryTabs: React.FC<Props> = ({ route }) => {
  const initialRouteName = route.params?.initialRouteName
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { persistentState } = usePersistentStateContext()

  return (
    <Tab.Navigator
      initialRouteName={initialRouteName}
      screenOptions={{
        tabBarStyle: {
          backgroundColor: sg.color.page,
          borderBottomColor: sg.color.divider,
          borderBottomWidth: 1,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarLabelStyle: {
          fontFamily: sg.font.semibold,
          fontSize: sg.type.label.size,
          textTransform: "none",
        },
        tabBarActiveTintColor: sg.color.text,
        tabBarInactiveTintColor: sg.color.textMuted,
        tabBarIndicatorStyle: { backgroundColor: sg.color.accent, height: 2 },
        tabBarPressColor: sg.color.divider,
      }}
    >
      {persistentState.isAdvanceMode && (
        <Tab.Screen
          name="BTCTransactionHistory"
          component={BTCTransactionHistory}
          options={{
            title: LL.TransactionHistoryTabs.titleBTC(),
            tabBarAccessibilityLabel: LL.TransactionHistoryTabs.titleBTC(),
            tabBarTestID: "activity-btc-tab",
          }}
        />
      )}

      <Tab.Screen
        name="USDTransactionHistory"
        component={USDTransactionHistory}
        options={{
          title: LL.TransactionHistoryTabs.titleUSD(),
          tabBarAccessibilityLabel: LL.TransactionHistoryTabs.titleUSD(),
          tabBarTestID: "activity-usd-tab",
        }}
      />
    </Tab.Navigator>
  )
}
