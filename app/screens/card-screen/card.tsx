import React, { useEffect, useState } from "react"
import { Alert } from "react-native"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// hooks
import {
  useAccountDefaultWalletLazyQuery,
  useScanningQrCodeScreenQuery,
} from "@app/graphql/generated"
import { useFlashcard } from "@app/hooks"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { useNavigation } from "@react-navigation/native"
import { useIsAuthed } from "@app/graphql/is-authed-context"

// components
import { Screen } from "@app/components/screen"
import { EmptyCard, Flashcard } from "@app/components/card"

// utils
import {
  DestinationDirection,
  PaymentDestination,
} from "@app/screens/send-bitcoin-screen/payment-destination/index.types"
import { parseDestination } from "@app/screens/send-bitcoin-screen/payment-destination"
import { LNURL_DOMAINS } from "@app/config"

export const CardScreen = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const isAuthed = useIsAuthed()
  const guide = useStyleGuide()
  const { lnurl, resetFlashcard } = useFlashcard()

  const [reloadLnurl, setReloadLnurl] = useState<PaymentDestination>()

  const { data } = useScanningQrCodeScreenQuery({ skip: !isAuthed })
  const [accountDefaultWalletQuery] = useAccountDefaultWalletLazyQuery({
    fetchPolicy: "no-cache",
  })
  const wallets = data?.me?.defaultAccount.wallets
  const bitcoinNetwork = data?.globals?.network

  useEffect(() => {
    if (!isAuthed) {
      const unsubscribe = navigation.addListener("beforeRemove", () => {
        resetFlashcard()
      })
      return unsubscribe
    }
  }, [isAuthed, navigation])

  useEffect(() => {
    if (lnurl) parseAndSetDestination(lnurl)
  }, [lnurl])

  const parseAndSetDestination = async (lnurlMatch: string) => {
    if (!wallets || !bitcoinNetwork || !lnurlMatch) return

    try {
      const destination = await parseDestination({
        rawInput: lnurlMatch,
        myWalletIds: wallets.map((wallet) => wallet.id),
        bitcoinNetwork,
        lnurlDomains: LNURL_DOMAINS,
        accountDefaultWalletQuery,
      })
      if (destination.valid) {
        if (destination.destinationDirection === DestinationDirection.Send) {
          setReloadLnurl(destination)
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error) {
        getCrashlytics().recordError(err)
        Alert.alert(err.toString(), "", [
          {
            text: "Ok",
          },
        ])
      }
    }
  }

  const onReload = () => {
    if (reloadLnurl)
      navigation.navigate("sendBitcoinDetails", {
        paymentDestination: reloadLnurl,
        isFromFlashcard: true,
      })
  }

  const onTopup = () => {
    if (lnurl)
      navigation.navigate("flashcardTopup", {
        flashcardLnurl: lnurl,
      })
  }

  // "Remove card" leaves nothing to show, so the screen closes — as the Cashu
  // card screen does. Clearing the card alone left this screen up on its
  // "No Cards Found" empty state, which is for arriving here without a card,
  // not for having just removed one. The screen stays mounted for the pop's
  // exit animation with the card already gone, so it renders nothing rather
  // than the empty state on the way out. The focus check is defensive (a
  // press landing mid-transition); the signed-out `beforeRemove` reset above
  // never comes through here.
  const [removing, setRemoving] = useState(false)
  const onRemove = () => {
    setRemoving(true)
    resetFlashcard()
    if (navigation.isFocused()) navigation.goBack()
  }

  // The page is the style guide's own: the BoltCard face, its balance and its
  // recent activity (Flashcard) and the empty state (EmptyCard) draw on it.
  return (
    <Screen
      keyboardOffset="navigationHeader"
      keyboardShouldPersistTaps="handled"
      backgroundColor={guide.color.page}
    >
      {lnurl ? (
        <Flashcard onReload={onReload} onTopup={onTopup} onRemove={onRemove} />
      ) : removing ? null : (
        <EmptyCard />
      )}
    </Screen>
  )
}
