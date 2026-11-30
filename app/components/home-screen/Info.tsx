import React, { useCallback, useEffect } from "react"
import { View } from "react-native"
import { ApolloError } from "@apollo/client"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
// hooks
import { useConnectivity } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"
import { usePersistentStateContext } from "@app/store/persistent-state"

// components
import { GaloyErrorBox } from "../atomic/galoy-error-box"

// gql
import { GraphQLError } from "graphql"
import { GraphQlApplicationError } from "@app/graphql/generated"
import { getErrorMessages } from "@app/graphql/utils"

// breez
import { breezSDKInitialized, listUnclaimedDeposits } from "@app/utils/breez-sdk"

type ErrorInput =
  | readonly GraphQLError[]
  | readonly GraphQlApplicationError[]
  | ApolloError

type Props = {
  refreshTriggered: boolean
  error?: ErrorInput
}

const Info: React.FC<Props> = ({ refreshTriggered, error }) => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const { colors, mode } = useTheme().theme
  const { LL } = useI18nContext()
  const { isOffline } = useConnectivity()
  const { persistentState, updateState } = usePersistentStateContext()

  const { isAdvanceMode, unclaimedDeposits = 0 } = persistentState
  const warningColor = mode === "light" ? colors.warning : colors.black
  const hasUnclaimedDeposits = unclaimedDeposits > 0

  useEffect(() => {
    if (isAdvanceMode && breezSDKInitialized) {
      fetchUnclaimedDeposits()
    }
  }, [refreshTriggered, breezSDKInitialized, isAdvanceMode])
  const fetchUnclaimedDeposits = useCallback(async () => {
    try {
      const deposits = (await listUnclaimedDeposits()) || []
      updateState((state) => {
        if (!state) return undefined
        return { ...state, unclaimedDeposits: deposits.length }
      })
    } catch (err) {
      console.log("List Unclaimed Deposits Err: ", err)
    }
  }, [updateState])

  const handleNavigation = useCallback(() => {
    navigation.navigate("UnclaimedDepositsList")
  }, [navigation])

  if (isOffline) {
    return (
      <View style={styles.wrapper}>
        <GaloyErrorBox errorMessage={LL.HomeScreen.offlineShowingCached()} />
      </View>
    )
  }

  // Transport-level failures (fetch threw — no HTTP response) are represented
  // by the offline banner above (with debounce) — surfacing them here too
  // would flash "offline" on every transient blip even when retries succeed.
  // Server failures are NOT transient in that sense: Apollo wraps non-2xx
  // responses as ServerError/ServerParseError (both carry statusCode) with
  // empty graphQLErrors, and during a backend incident the reachability probe
  // can stay green — suppressing those would hide the incident entirely, so
  // they keep displaying like any real error.
  const isTransientNetworkError =
    error instanceof ApolloError &&
    !error.graphQLErrors?.length &&
    error.networkError !== null &&
    !("statusCode" in error.networkError)

  const displayError = isTransientNetworkError ? undefined : error

  if (!displayError && !hasUnclaimedDeposits) {
    return null
  }

  return (
    <View style={styles.wrapper}>
      {hasUnclaimedDeposits && (
        <View style={styles.container}>
          <Text type="p3" color={warningColor}>
            {`${LL.HomeScreen.unclaimedDepositsWarning()}  `}
            <Text bold type="p3" color={colors.primary} onPress={handleNavigation}>
              {LL.HomeScreen.unclaimedDeposits()}
            </Text>
          </Text>
        </View>
      )}
      {displayError && hasUnclaimedDeposits && <View style={styles.spacer} />}
      {displayError && <GaloyErrorBox errorMessage={getErrorMessages(displayError)} />}
    </View>
  )
}

export default Info

const useStyles = makeStyles(({ colors }) => ({
  // The home screen spaces and insets its sections.
  wrapper: {},
  container: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.warning9,
  },
  spacer: {
    height: 5,
  },
}))
