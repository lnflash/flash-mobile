import { styleGuideFor } from "@app/rne-theme/style-guide"
import { useCallback } from "react"
import { Pressable, View } from "react-native"

import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { useSettingsScreenQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"
import Clipboard from "@react-native-clipboard/clipboard"
import { Skeleton, Text, makeStyles } from "@rneui/themed"

export const AccountId: React.FC = () => {
  const { data, loading } = useSettingsScreenQuery()
  const { LL } = useI18nContext()

  const styles = useStyles()

  const accountId = data?.me?.defaultAccount?.id || ""
  const last6digitsOfAccountId = accountId?.slice(-6).toUpperCase()

  const copyToClipboard = useCallback(() => {
    Clipboard.setString(accountId)
    toastShow({
      message: (translations) => {
        return translations.AccountScreen.copiedAccountId()
      },
      type: "success",
      currentTranslation: LL,
    })
  }, [LL, accountId])

  return (
    <WalletSection style={styles.row}>
      <View style={styles.identity}>
        <Text style={styles.label}>{LL.AccountScreen.accountId()}</Text>
        {loading ? (
          <Skeleton style={styles.skeleton} />
        ) : (
          <Text style={styles.suffix}>•••• {last6digitsOfAccountId}</Text>
        )}
      </View>
      {Boolean(accountId) && !loading && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${LL.AccountScreen.copy()} · ${LL.AccountScreen.accountId()}`}
          style={styles.copy}
          onPress={copyToClipboard}
        >
          <Text style={styles.copyText}>{LL.AccountScreen.copy()}</Text>
        </Pressable>
      )}
    </WalletSection>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    row: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      columnGap: g.space.md,
    },
    identity: { flex: 1, gap: g.space.xs },
    label: {
      color: g.color.textMuted,
      fontFamily: g.font.medium,
      fontSize: g.type.caption.size,
    },
    skeleton: { height: g.size.icon.row, width: g.size.actionHeight },
    suffix: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontSize: g.type.label.size,
      fontVariant: ["tabular-nums"] as "tabular-nums"[],
    },
    copy: {
      minWidth: g.size.headerButton,
      minHeight: g.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    copyText: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontSize: g.type.label.size,
    },
  }
})
