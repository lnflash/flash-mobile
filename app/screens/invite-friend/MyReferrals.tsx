import React from "react"
import { ActivityIndicator, FlatList, StyleSheet, View } from "react-native"
import { Text, makeStyles } from "@rneui/themed"

import { Screen } from "@app/components/screen"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  useMyReferralsQuery,
  InviteStatus,
  MyReferralsQuery,
} from "@app/graphql/generated"
import { useReferralRewardFlag } from "@app/hooks"

// A user's own referral history: every invite they sent, what happened to it,
// and what they earned. A paid reward always shows: the backend fills
// `myRewardCents` only once the inviter leg has paid, which can happen while
// the instance-wide flag is off (allowlisted payouts), so the "Total earned"
// header also shows whenever something has been earned. Promise copy — the
// "reward pending" row and the pending-count line — stays gated on the same
// backend flag as the home-screen invite card, so this screen can never
// promise money the backend won't pay.

const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`

type ReferralRow = NonNullable<MyReferralsQuery["myReferrals"]>["invites"][number]

export const MyReferrals: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { referralRewardEnabled } = useReferralRewardFlag()
  const { data, loading, error, refetch } = useMyReferralsQuery({
    fetchPolicy: "cache-and-network",
  })

  const referrals = data?.myReferrals
  // Show earnings once anything has been paid, even with the flag off, so the
  // header agrees with the paid rows below it.
  const showEarnings =
    referralRewardEnabled || (referrals ? referrals.totalEarnedCents > 0 : false)

  const statusLine = (row: ReferralRow): { label: string; tone: "ok" | "muted" } => {
    if (row.status === InviteStatus.Accepted) {
      if (row.myRewardCents) {
        return {
          label: LL.MyReferrals.earned({ amount: formatCents(row.myRewardCents) }),
          tone: "ok",
        }
      }
      if (referralRewardEnabled && row.rewardPending) {
        return { label: LL.MyReferrals.joinedRewardPending(), tone: "ok" }
      }
      return { label: LL.MyReferrals.joined(), tone: "ok" }
    }
    if (row.status === InviteStatus.Expired) {
      return { label: LL.MyReferrals.expired(), tone: "muted" }
    }
    // SENT — and PENDING (created, delivery unconfirmed) reads as invited too:
    // the distinction is an ops concern, not the user's.
    return { label: LL.MyReferrals.invited(), tone: "muted" }
  }

  const renderRow = ({ item }: { item: ReferralRow }) => {
    const { label, tone } = statusLine(item)
    return (
      <View style={styles.row}>
        <View
          style={[styles.statusDot, tone === "ok" ? styles.statusDotOk : null]}
          importantForAccessibility="no"
        />
        <View style={styles.rowText}>
          <Text type="p1" numberOfLines={1} style={styles.rowTitle}>
            {item.contact}
          </Text>
          <Text
            type="p3"
            color={tone === "ok" ? sg.row.inAmount : sg.color.textMuted}
            style={styles.rowStatus}
          >
            {label}
          </Text>
        </View>
      </View>
    )
  }

  return (
    <Screen preset="fixed" backgroundColor={sg.color.page}>
      <View style={styles.container}>
        {referrals && (
          <Surface
            look={sg.list.surface}
            style={styles.headerSurface}
            contentStyle={styles.header}
          >
            {showEarnings ? (
              <>
                <Text type="caption" color={sg.color.textMuted} style={styles.caption}>
                  {LL.MyReferrals.totalEarned()}
                </Text>
                <Text style={styles.headline} type="h1" bold>
                  {formatCents(referrals.totalEarnedCents)}
                </Text>
                {referralRewardEnabled && referrals.pendingRewardCount > 0 && (
                  <Text type="p3" color={sg.color.textMuted} style={styles.caption}>
                    {LL.MyReferrals.pendingCount({
                      count: referrals.pendingRewardCount,
                    })}
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text type="caption" color={sg.color.textMuted} style={styles.caption}>
                  {LL.MyReferrals.friendsJoined()}
                </Text>
                <Text style={styles.headline} type="h1" bold>
                  {referrals.acceptedCount}
                </Text>
              </>
            )}
          </Surface>
        )}

        {loading && !referrals && (
          <ActivityIndicator style={styles.spinner} color={sg.color.textMuted} />
        )}
        {Boolean(error) && !referrals && (
          <Text
            type="p2"
            color={sg.nameCard.danger}
            style={styles.empty}
            accessibilityRole="alert"
          >
            {LL.MyReferrals.loadFailed()}
          </Text>
        )}

        {referrals && referrals.invites.length === 0 && (
          <Text type="p2" color={sg.color.textMuted} style={styles.empty}>
            {LL.MyReferrals.empty()}
          </Text>
        )}

        {referrals && referrals.invites.length > 0 && (
          <View style={styles.listSurface}>
            <Surface look={sg.list.surface} style={StyleSheet.absoluteFill} />
            <FlatList
              style={styles.listViewport}
              data={referrals.invites}
              keyExtractor={(item) => item.id}
              renderItem={renderRow}
              onRefresh={refetch}
              refreshing={false}
              contentContainerStyle={styles.list}
              ItemSeparatorComponent={() => <View style={styles.separator} />}
            />
          </View>
        )}
      </View>
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    container: {
      flex: 1,
      paddingHorizontal: sg.space.page,
      paddingTop: sg.space.xl,
      gap: sg.space.xl,
    },
    headerSurface: {
      alignSelf: "stretch",
    },
    header: {
      alignItems: "center",
      paddingVertical: sg.space.page + sg.space.xs,
      paddingHorizontal: sg.space.page,
    },
    caption: {
      fontFamily: sg.font.medium,
      fontVariant: ["tabular-nums"],
    },
    headline: {
      marginVertical: sg.space.xs,
      color: sg.color.balance,
      fontFamily: sg.font.bold,
      fontVariant: ["tabular-nums"],
    },
    spinner: {
      marginTop: sg.space.page + sg.space.lg,
    },
    empty: {
      textAlign: "center",
      fontFamily: sg.font.regular,
      marginTop: sg.space.page + sg.space.lg,
      paddingHorizontal: sg.space.page,
    },
    listSurface: {
      flexShrink: 1,
      marginBottom: sg.space.page,
    },
    listViewport: {
      borderRadius: sg.list.surface.radius,
      overflow: "hidden",
    },
    list: {
      paddingVertical: sg.space.sm,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.md,
      gap: sg.space.lg,
    },
    statusDot: {
      width: sg.space.sm,
      height: sg.space.sm,
      borderRadius: sg.space.xs,
      backgroundColor: sg.color.textMuted,
    },
    statusDotOk: {
      backgroundColor: sg.row.inAmount,
    },
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: sg.color.divider,
      marginLeft: sg.space.xl + sg.space.sm + sg.space.lg,
    },
    rowText: {
      flex: 1,
      gap: sg.space.xs / 2,
    },
    rowTitle: {
      color: sg.color.text,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    rowStatus: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      fontVariant: ["tabular-nums"],
    },
  }
})
