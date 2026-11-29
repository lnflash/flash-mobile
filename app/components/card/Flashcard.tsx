import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { Image, ScrollView, TouchableOpacity, View } from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"

// components
import { IconBtn } from "../buttons"
import RecentActivity from "./RecentActivity"
import { Loading } from "@app/contexts/ActivityIndicatorContext"
import HideableArea from "../hideable-area/hideable-area"

// hooks
import {
  useDisplayCurrency,
  useFlashcard,
  usePriceConversion,
  useTapFlashcard,
  useUnauthedPriceConversion,
} from "@app/hooks"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"

// assets
import FlashcardImage from "@app/assets/images/flashcard.png"
import Sync from "@app/assets/icons/sync.svg"

// utils
import { DisplayCurrency, toBtcMoneyAmount } from "@app/types/amounts"

type Props = {
  onReload: () => void
  onTopup: () => void
  /** "Remove card": the screen decides what follows (it closes). */
  onRemove: () => void
}

const Flashcard: React.FC<Props> = ({ onReload, onTopup, onRemove }) => {
  const isAuthed = useIsAuthed()
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { balanceInSats, transactions } = useFlashcard()
  // A refresh that turns out to be a Cashu card opens the Cashu screen (ENG-616).
  const tapFlashcard = useTapFlashcard()
  const { formatMoneyAmount } = useDisplayCurrency()
  const { convertMoneyAmount } = isAuthed
    ? usePriceConversion()
    : useUnauthedPriceConversion()

  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()

  if (!convertMoneyAmount) {
    return <Loading />
  }

  const convertedBalance = convertMoneyAmount(
    toBtcMoneyAmount(balanceInSats),
    DisplayCurrency,
  )

  const formattedBalance = formatMoneyAmount({
    moneyAmount: convertedBalance,
    noSymbol: false,
  })

  return (
    <ScrollView>
      <Image source={FlashcardImage} style={styles.flashcard} />
      <View style={styles.top} />
      <WalletSection style={styles.balanceWrapper}>
        <HideableArea isContentVisible={hideBalance}>
          <Text type="h03">{formattedBalance}</Text>
          <TouchableOpacity
            style={styles.sync}
            onPress={tapFlashcard}
            testID="flashcard-refresh"
            accessibilityRole="button"
            accessibilityLabel={LL.CardScreen.readNfcCard()}
          >
            <Sync color={colors.icon02} width={32} height={32} />
          </TouchableOpacity>
        </HideableArea>
      </WalletSection>
      {isAuthed && (
        <View style={styles.btns}>
          <IconBtn
            type="clear"
            icon="down"
            label={LL.CardScreen.reloadCard()}
            onPress={onReload}
          />
          <IconBtn
            type="clear"
            icon="qr"
            label={LL.CardScreen.topupViaQr()}
            onPress={onTopup}
          />
          <IconBtn
            type="clear"
            icon={"cardRemove"}
            label={LL.CardScreen.removeCard()}
            onPress={onRemove}
          />
        </View>
      )}
      <View style={styles.caption}>
        <Text type="bl" bold>
          {LL.CardScreen.keepYourCard()}
        </Text>
        <Text type="caption">{LL.CardScreen.lostCardWarning()}</Text>
      </View>
      <RecentActivity
        transactions={transactions}
        convertMoneyAmount={convertMoneyAmount}
      />
    </ScrollView>
  )
}

export default Flashcard

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    top: {
      paddingTop: 210,
    },
    flashcard: {
      position: "absolute",
      alignSelf: "center",
      top: 10,
    },
    balanceWrapper: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      marginTop: 30,
    },
    sync: {
      minHeight: g.size.headerButton,
      paddingVertical: 5,
      paddingHorizontal: 10,
    },
    btns: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingVertical: 16,
    },
    caption: {
      paddingHorizontal: g.space.page,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.border01,
      padding: 16,
      marginHorizontal: 20,
      marginVertical: 15,
      backgroundColor: colors.layer,
    },
  }
})
