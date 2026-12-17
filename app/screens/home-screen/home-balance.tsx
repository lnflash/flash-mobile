import React, { useState } from "react"
import { Image, Pressable, StyleSheet, Text, View } from "react-native"

import FedimintPicture from "@app/assets/images/fedimint-card-front.png"
import FlashcardPicture from "@app/assets/images/flashcard-front.png"
import { FlashcardV2Art } from "@app/components/flashcard-v2-art"
import {
  BigAmount,
  BitcoinCoin,
  CardPill,
  CashCoin,
  HeroSurface,
  HIDDEN_AMOUNT,
  TwoWaySwitch,
} from "@app/components/style-guide"
import { useHideBalanceQuery } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { HomeCard, useHomeWallets } from "./use-home-wallets"

type WalletKey = "cash" | "bitcoin"

export const CardPicture: React.FC<Pick<HomeCard, "kind" | "design">> = ({
  kind,
  design,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const pic = sg.size.cardPicture
  if (kind === "cashu") {
    return (
      <FlashcardV2Art
        width={pic.width}
        design={design}
        accessibilityLabel={LL.FlashcardV2.title()}
        style={styles.flat}
        testID="home-card-picture-cashu"
      />
    )
  }
  return (
    <Image
      source={kind === "fedimint" ? FedimintPicture : FlashcardPicture}
      style={{ width: pic.width, height: pic.height }}
      resizeMode="contain"
      testID={
        kind === "fedimint" ? "home-card-picture-fedimint" : "home-card-picture-flashcard"
      }
    />
  )
}

/**
 * The balance card: the big balance, and the picture of the attached card with
 * its amount. The Cash and Bitcoin coin switch is shown in advanced mode only,
 * as before; outside it the card is the Cash balance alone, with no switch.
 */
export const HomeBalance: React.FC = () => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const wallets = useHomeWallets()
  const { data: { hideBalance = false } = {} } = useHideBalanceQuery()
  const [chosen, setChosen] = useState<WalletKey>("cash")

  const wallet: WalletKey = wallets.showBitcoin ? chosen : "cash"
  const amount = (wallet === "cash" ? wallets.cashAmount : wallets.bitcoinAmount) ?? ""
  const openWallet = wallet === "cash" ? wallets.openCash : wallets.openBitcoin
  // Under the sats, the same balance in the display currency. Nothing while
  // balances are hidden or there is no price.
  const converted =
    wallet === "bitcoin" && !hideBalance ? wallets.bitcoinDisplayAmount : undefined

  const cardText =
    hideBalance && wallets.card?.kind !== "fedimint" ? HIDDEN_AMOUNT : wallets.card?.text

  const options = [
    {
      key: "cash" as const,
      label: LL.HomeScreen.cash(),
      testID: "home-wallet-cash",
      renderIcon: (selected: boolean) => (
        <CashCoin size={selected ? sg.size.coinSelected : sg.size.coinIdle} />
      ),
    },
    {
      key: "bitcoin" as const,
      label: LL.HomeScreen.bitcoin(),
      testID: "home-wallet-bitcoin",
      renderIcon: (selected: boolean) => (
        <BitcoinCoin size={selected ? sg.size.coinSelected : sg.size.coinIdle} />
      ),
    },
  ]

  return (
    <HeroSurface
      contentStyle={[styles.column, { gap: sg.space.xxl }]}
      testID="home-balance"
    >
      {wallets.showBitcoin && (
        <View style={{ marginTop: sg.hero.switchLift }}>
          <TwoWaySwitch
            options={options}
            value={wallet}
            onChange={setChosen}
            accessibilityLabel={LL.HomeScreen.wallet()}
          />
        </View>
      )}
      <Pressable
        onPress={openWallet}
        accessibilityRole="button"
        accessibilityLabel={
          hideBalance
            ? LL.HomeScreen[wallet]()
            : [LL.HomeScreen[wallet](), amount, converted].filter(Boolean).join(", ")
        }
        testID="home-balance-amount"
        style={styles.amount}
      >
        {/* Before any balance has loaded the amount is blank, not 0 (ENG-488):
            a no-break space keeps the line's height so nothing moves when the
            figure arrives. */}
        <BigAmount text={amount || "\u00A0"} hidden={hideBalance} />
        {wallets.showBitcoin && (
          // The line keeps its height on Cash too, so switching does not move
          // the card. A no-break space, not "", so the empty line measures the
          // same as a full one at every font scale.
          <Text
            testID="home-balance-converted"
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
            style={[
              styles.converted,
              {
                color: sg.color.textMuted,
                fontFamily: sg.font.medium,
                fontSize: sg.type.label.size,
              },
            ]}
          >
            {converted ?? "\u00A0"}
          </Text>
        )}
      </Pressable>
      {wallets.card && (
        <CardPill
          picture={<CardPicture kind={wallets.card.kind} design={wallets.card.design} />}
          text={cardText ?? ""}
          accessibilityLabel={
            wallets.card.kind === "fedimint"
              ? wallets.card.text
              : `${
                  wallets.card.kind === "boltcard"
                    ? LL.HomeScreen.flashcard()
                    : LL.FlashcardV2.title()
                }, ${cardText}`
          }
          onPress={wallets.card.open}
          onLongPress={wallets.card.refresh}
          longPressLabel={LL.HomeScreen.balance()}
          testID={
            wallets.card.kind === "boltcard"
              ? "home-flashcard"
              : `home-${wallets.card.kind}-card`
          }
        />
      )}
    </HeroSurface>
  )
}

const styles = StyleSheet.create({
  column: {
    alignItems: "center",
    justifyContent: "center",
  },
  amount: {
    alignSelf: "stretch",
  },
  converted: {
    fontVariant: ["tabular-nums"],
    textAlign: "center",
    lineHeight: 20,
    minHeight: 20,
  },
  flat: {
    elevation: 0,
    shadowOpacity: 0,
  },
})
