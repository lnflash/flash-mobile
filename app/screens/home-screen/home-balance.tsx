import React, { useState } from "react"
import { Image, Pressable, StyleSheet, View } from "react-native"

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

/**
 * The picture of the attached card (Done means 4): the Cashu card's own face
 * for a Cashu card, the older Flashcard's printed face for a BoltCard. A
 * Fedimint card has no type in this app yet; when one is added, its face
 * goes here.
 */
export const CardPicture: React.FC<{ kind: HomeCard["kind"] }> = ({ kind }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const pic = sg.size.cardPicture
  if (kind === "cashu") {
    return (
      <FlashcardV2Art
        width={pic.width}
        accessibilityLabel={LL.FlashcardV2.title()}
        style={styles.flat}
        testID="home-card-picture-cashu"
      />
    )
  }
  return (
    <Image
      source={FlashcardPicture}
      style={{ width: pic.width, height: pic.height }}
      resizeMode="cover"
      testID="home-card-picture-flashcard"
    />
  )
}

/**
 * The balance card: the Cash and Bitcoin coin switch, the big balance, and
 * the picture of the attached card with its amount. Bitcoin is offered in
 * advanced mode only, as before.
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

  const options = [
    {
      key: "cash" as const,
      label: LL.HomeScreen.cash(),
      testID: "home-wallet-cash",
      renderIcon: (selected: boolean) => (
        <CashCoin size={selected ? sg.size.coinSelected : sg.size.coinIdle} />
      ),
    },
    ...(wallets.showBitcoin
      ? [
          {
            key: "bitcoin" as const,
            label: LL.HomeScreen.bitcoin(),
            testID: "home-wallet-bitcoin",
            renderIcon: (selected: boolean) => (
              <BitcoinCoin size={selected ? sg.size.coinSelected : sg.size.coinIdle} />
            ),
          },
        ]
      : []),
  ]

  return (
    <HeroSurface
      contentStyle={[styles.column, { gap: sg.space.xxl }]}
      testID="home-balance"
    >
      <View style={{ marginTop: sg.hero.switchLift }}>
        <TwoWaySwitch
          options={options}
          value={wallet}
          onChange={setChosen}
          accessibilityLabel={LL.HomeScreen.wallet()}
        />
      </View>
      <Pressable
        onPress={openWallet}
        accessibilityRole="button"
        accessibilityLabel={
          hideBalance ? LL.HomeScreen[wallet]() : `${LL.HomeScreen[wallet]()}, ${amount}`
        }
        testID="home-balance-amount"
        style={styles.amount}
      >
        <BigAmount text={amount} hidden={hideBalance} />
      </Pressable>
      {wallets.card && (
        <CardPill
          picture={<CardPicture kind={wallets.card.kind} />}
          text={hideBalance ? HIDDEN_AMOUNT : wallets.card.text}
          accessibilityLabel={`${LL.HomeScreen.flashcard()}, ${
            hideBalance ? HIDDEN_AMOUNT : wallets.card.text
          }`}
          onPress={wallets.card.open}
          onLongPress={wallets.card.refresh}
          longPressLabel={LL.HomeScreen.balance()}
          testID={wallets.card.kind === "cashu" ? "home-cashu-card" : "home-flashcard"}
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
  flat: {
    elevation: 0,
    shadowOpacity: 0,
  },
})
