import React from "react"
import { ActivityIndicator, View } from "react-native"
import { Text, makeStyles } from "@rneui/themed"

import { useBridgeKycRejectionReasonsQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor } from "@app/rne-theme/style-guide"

/**
 * Why Bridge rejected the last ID check, and how to pass the next one. Asks the
 * server each time it opens, because a new try can fail for a new reason. The
 * advice does not wait for the answer, and stands alone when there is none.
 */
const BridgeKycRejection: React.FC = () => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { data, loading } = useBridgeKycRejectionReasonsQuery({
    fetchPolicy: "network-only",
  })
  const reasons = data?.bridgeKycRejectionReasons ?? []

  return (
    <View style={styles.box} testID="bridge-kyc-rejection">
      <Text type="bl" bold accessibilityRole="header" style={styles.title}>
        {LL.BridgeKyc.rejectedTitle()}
      </Text>
      {loading && <ActivityIndicator size="small" style={styles.loading} />}
      {reasons.length > 0 && (
        <Text type="bm" bold style={styles.reason}>
          {LL.BridgeKyc.rejectedReason({ reason: reasons.join(", ") })}
        </Text>
      )}
      <Text type="bm" style={styles.advice}>
        {LL.BridgeKyc.rejectedAdvice()}
      </Text>
      <Text type="bm" style={styles.advice}>
        {LL.BridgeKyc.rejectedScope()}
      </Text>
    </View>
  )
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    box: {
      backgroundColor: g.list.surface.fill,
      borderColor: colors.red,
      borderRadius: 16,
      borderWidth: 1,
      marginBottom: g.space.lg,
      padding: g.space.lg,
    },
    title: {
      color: colors.red,
    },
    loading: {
      alignSelf: "flex-start",
      marginTop: g.space.xs,
    },
    reason: {
      color: g.color.text,
      marginTop: g.space.xs,
    },
    advice: {
      color: g.color.textMuted,
      fontFamily: g.font.regular,
      marginTop: g.space.xs,
    },
  }
})

export default BridgeKycRejection
