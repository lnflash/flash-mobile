import React, {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import { View } from "react-native"
import { makeStyles } from "@rneui/themed"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { StackScreenProps } from "@react-navigation/stack"

// components
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"
import { DestinationField } from "@app/components/send-flow"
import { ConfirmDestinationModal } from "./confirm-destination-modal"
import { DestinationInformation } from "./destination-information"

// hooks
import {
  useAccountDefaultWalletLazyQuery,
  useNpubByUsernameLazyQuery,
  useRealtimePriceQuery,
  useSendBitcoinDestinationQuery,
  WalletCurrency,
} from "@app/graphql/generated"
import { useActivityIndicator, useAppConfig } from "@app/hooks"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { usePersistentStateContext } from "@app/store/persistent-state"

// types
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { PaymentType } from "@galoymoney/client"
import {
  DestinationDirection,
  InvalidDestinationReason,
  ParseDestinationResult,
} from "./payment-destination/index.types"

// utils
import { LNURL_DOMAINS } from "@app/config"
import { useCashInvoiceAmount } from "@app/hooks/use-cash-invoice-amount"
import { parseDestination } from "./payment-destination"
import { maybeResolveManualUsernameToLnurl } from "./payment-destination/resolve-username-to-lnurl"
import { requestPayServiceParams } from "lnurl-pay"
import { createKeyedAsyncMemo } from "@app/utils/keyed-async-memo"
import { logParseDestinationResult } from "@app/utils/analytics"
import { clearSendFlowOpened, markSendFlowOpened } from "@app/utils/send-open-to-confirm"

// store
import {
  DestinationState,
  SendBitcoinActions,
  SendBitcoinDestinationAction,
  sendBitcoinDestinationReducer,
  SendBitcoinDestinationState,
} from "./send-bitcoin-reducer"
import { nip19 } from "nostr-tools"
import { Network as NetworkGaloyClient, parsePaymentDestination } from "@flash/client"
import { useChatContext, useNostrAccountSync } from "../chat/chatContext"
import {
  useApolloClient,
  type ApolloClient,
  type NormalizedCacheObject,
} from "@apollo/client"
import { ethereumSendAddress } from "../usdt-send/ethereum-destination"
import { resolveUsdtSend } from "../usdt-send/usdt-send-access"
import {
  isKnownFlashRecipient,
  listPaidRecipients,
  loadKnownRecipients,
  PaidRecipient,
  recipientKey,
} from "./known-recipients"
import { PaidBeforeList } from "./paid-before-list"

export const defaultDestinationState: SendBitcoinDestinationState = {
  unparsedDestination: "",
  destinationState: DestinationState.Entering,
}

type Props = StackScreenProps<RootStackParamList, "sendBitcoinDestination">

const LOOKUP_KEEP_MS = 60_000
const LOOKUP_AFTER_TYPING_MS = 400

const SendBitcoinDestinationScreen: React.FC<Props> = ({ navigation, route }) => {
  const { LL } = useI18nContext()
  const isAuthed = useIsAuthed()
  const sg = useStyleGuide()
  const styles = usestyles(sg)
  const { appConfig } = useAppConfig()
  const { toggleActivityIndicator } = useActivityIndicator()
  const { persistentState } = usePersistentStateContext()
  const { lnAddressHostname: lnDomain } = appConfig.galoyInstance

  const [destinationState, dispatchDestinationStateAction] = useReducer(
    sendBitcoinDestinationReducer,
    defaultDestinationState,
  )
  const [goToNextScreenWhenValid, setGoToNextScreenWhenValid] = useState(false)
  // A destination that was chosen rather than typed (a paid-before contact, or
  // a Pay button elsewhere in the app): checked and carried on to the next
  // screen without a press of Next, once the wallets have loaded.
  const [autoAdvanceFor, setAutoAdvanceFor] = useState<string>()
  // True when another screen (chat Pay, a profile, the map) opened Send for
  // someone: this screen was only a pass-through, so it is swapped for the
  // amount screen and Back returns to where the person came from.
  const openedByPayButton = useRef(false)
  const [flashUserAddress, setFlashUserAddress] = useState<string>()
  const [paidRecipientKeys, setPaidRecipientKeys] = useState<string[]>([])

  const cashInvoiceAmount = useCashInvoiceAmount()
  const [accountDefaultWalletQuery] = useAccountDefaultWalletLazyQuery({
    fetchPolicy: "no-cache",
  })
  const [npubByUsernameQuery] = useNpubByUsernameLazyQuery()

  // The person is looked up once. The same lookup runs when a username
  // is resolved and again when it is parsed, and again after Next for
  // whatever was already looked up while typing: one answer per handle is
  // kept for a minute, a failed lookup is not kept.
  const defaultWalletLookups = useRef(
    new Map<
      string,
      { at: number; result: ReturnType<typeof accountDefaultWalletQuery> }
    >(),
  )
  const cachedAccountDefaultWalletQuery = useCallback(
    ((options) => {
      const handle = options?.variables?.username
      if (!handle) return accountDefaultWalletQuery(options)
      const kept = defaultWalletLookups.current.get(handle)
      if (kept && Date.now() - kept.at < LOOKUP_KEEP_MS) return kept.result
      const result = accountDefaultWalletQuery(options)
      if (typeof result?.then !== "function") return result
      defaultWalletLookups.current.set(handle, { at: Date.now(), result })
      result
        .then((res) => {
          if (res.error || !res.data) defaultWalletLookups.current.delete(handle)
        })
        .catch(() => defaultWalletLookups.current.delete(handle))
      return result
    }) as typeof accountDefaultWalletQuery,
    [accountDefaultWalletQuery],
  )

  // Likewise for a Flash user who is paid through their Lightning address: what
  // their pay service answers is asked for once per minute.
  const payParamsLookups = useRef(
    createKeyedAsyncMemo<Awaited<ReturnType<typeof requestPayServiceParams>>>({
      keepMs: LOOKUP_KEEP_MS,
    }),
  )
  const cachedRequestPayParams = useCallback(
    ({ lnUrlOrAddress }: { lnUrlOrAddress: string }) =>
      payParamsLookups.current(lnUrlOrAddress, () =>
        requestPayServiceParams({ lnUrlOrAddress }),
      ),
    [],
  )

  // Starts every lookup a username needs, side by side, and holds up nothing:
  // whoever needs an answer finds it in hand or on its way. A failure here is
  // dropped, because the check itself asks again and reports it. Does nothing
  // for anything that is not a username.
  const startUsernameLookups = (input: string) => {
    const lookUpPayee = async () => {
      const parsed = parsePaymentDestination({
        destination: input,
        network: "mainnet" as NetworkGaloyClient,
        lnAddressDomains: LNURL_DOMAINS,
      })
      if (parsed.paymentType !== PaymentType.Intraledger || !parsed.valid) return
      const { handle } = parsed
      npubByUsernameQuery({ variables: { username: input } }).catch(() => undefined)
      const wallet = await cachedAccountDefaultWalletQuery({
        variables: { username: handle },
      })
      if (wallet?.data?.accountDefaultWallet?.walletCurrency === WalletCurrency.Btc) {
        await cachedRequestPayParams({ lnUrlOrAddress: `${handle}@${lnDomain}` })
      }
    }
    lookUpPayee().catch(() => undefined)
  }
  const { getContactPubkeys } = useChatContext()
  // With chat off nothing else keeps the contact list current, and people on it
  // are not new. The first relay to answer may hold an old copy, so keep listening.
  useNostrAccountSync()
  const apolloClient = useApolloClient() as ApolloClient<NormalizedCacheObject>

  const { data } = useSendBitcoinDestinationQuery({
    fetchPolicy: "cache-and-network",
    returnPartialData: true,
    skip: !isAuthed,
  })

  // forcing price refresh
  useRealtimePriceQuery({
    fetchPolicy: "network-only",
    skip: !isAuthed,
  })

  const wallets = data?.me?.defaultAccount.wallets
  const bitcoinNetwork = data?.globals?.network
  const accountId = data?.me?.id
  const serverContacts = data?.me?.contacts

  // The send flow opens here, for the open-to-confirm measure the
  // confirmation screen reports on a confirmed send (ENG-687).
  useEffect(() => {
    markSendFlowOpened()
    return clearSendFlowOpened
  }, [])

  // The paid-before list under the destination field. Read again whenever
  // the screen regains focus, so a payment just made is on it.
  useEffect(() => {
    let cancelled = false
    const load = () => {
      loadKnownRecipients(accountId)
        .then((keys) => {
          if (!cancelled) setPaidRecipientKeys(keys)
        })
        .catch(() => undefined)
    }
    load()
    const unsubscribe = navigation.addListener?.("focus", load)
    return () => {
      cancelled = true
      unsubscribe?.()
    }
  }, [accountId, navigation])

  useEffect(() => {
    handleNavigation()
  }, [destinationState, goToNextScreenWhenValid])

  // Keyed on the params object, not its values: a second Pay for the same
  // person while this screen is still in the stack must go on as well.
  useEffect(() => {
    if (route.params?.username) {
      handleChangeText(route.params?.username)
      setAutoAdvanceFor(route.params?.username)
      openedByPayButton.current = true
    }
    if (route.params?.payment) {
      handleChangeText(route.params?.payment)
    }
  }, [route.params])

  // The first-payment warning is the last stop: its one button goes on to the
  // details, also for an address that was pasted or scanned (those validate
  // without a press of Next, so nothing else armed the jump).
  const wasAwaitingConfirmation = useRef(false)
  useEffect(() => {
    const awaiting =
      destinationState.destinationState === DestinationState.RequiresConfirmation
    if (
      wasAwaitingConfirmation.current &&
      destinationState.destinationState === DestinationState.Valid
    ) {
      setGoToNextScreenWhenValid(true)
    }
    wasAwaitingConfirmation.current = awaiting
  }, [destinationState.destinationState])

  // Going on by itself belongs to the one destination it was armed for. A
  // destination that turns out invalid disarms it, so nothing entered
  // afterwards moves the screen without a press of Next.
  useEffect(() => {
    if (destinationState.destinationState === DestinationState.Invalid) {
      setGoToNextScreenWhenValid(false)
      setAutoAdvanceFor(undefined)
    }
  }, [destinationState.destinationState])

  const handleNavigation = async () => {
    if (
      !goToNextScreenWhenValid ||
      destinationState.destinationState !== DestinationState.Valid
    ) {
      return
    } else {
      if (
        destinationState.destination.destinationDirection === DestinationDirection.Send
      ) {
        // go to send bitcoin details screen
        // What the Cash wallet will actually be charged, as IBEX quotes it,
        // in place of the sats converted at the app's price.
        toggleActivityIndicator(true)
        const invoiceAmount = await cashInvoiceAmount(destinationState.destination)
        toggleActivityIndicator(false)
        setGoToNextScreenWhenValid(false)
        const detailsParams = {
          paymentDestination: destinationState.destination,
          flashUserAddress,
          invoiceAmount,
        }
        if (openedByPayButton.current) {
          openedByPayButton.current = false
          navigation.replace("sendBitcoinDetails", detailsParams)
        } else {
          navigation.navigate("sendBitcoinDetails", detailsParams)
        }
      } else if (
        destinationState.destination.destinationDirection === DestinationDirection.Receive
      ) {
        // go to redeem bitcoin screen
        setGoToNextScreenWhenValid(false)
        navigation.navigate("redeemBitcoinDetail", {
          receiveDestination: destinationState.destination,
        })
      }
    }
  }

  // What the field and the warning hand their actions to. Any fresh
  // destination (typed, pasted, or the warning's Back) disarms going on by
  // itself, so only a press of Next, or a new choice, moves the screen.
  const dispatchFromUser = useCallback((action: SendBitcoinDestinationAction) => {
    if (action.type === SendBitcoinActions.SetUnparsedDestination) {
      setGoToNextScreenWhenValid(false)
      setAutoAdvanceFor(undefined)
      openedByPayButton.current = false
    }
    dispatchDestinationStateAction(action)
  }, [])

  const handleChangeText = useCallback(
    (newDestination: string) => {
      dispatchFromUser({
        type: "set-unparsed-destination",
        payload: { unparsedDestination: newDestination },
      })
    },
    [dispatchFromUser],
  )

  const validateDestination = useMemo(() => {
    if (!bitcoinNetwork || !wallets) {
      return null
    }

    // A Lightning address or LNURL this account has already paid from this
    // device. Invoices and on-chain addresses are never remembered.
    const hasPaidBefore = async (destination: ParseDestinationResult) => {
      if (
        destination.valid !== true ||
        destination.destinationDirection !== DestinationDirection.Send ||
        destination.validDestination.paymentType !== PaymentType.Lnurl
      ) {
        return false
      }
      const key = recipientKey(
        {
          paymentType: PaymentType.Lnurl,
          destination: destination.validDestination.lnurl,
        },
        lnDomain,
      )
      return key !== null && (await loadKnownRecipients(accountId)).includes(key)
    }

    return async (rawInput: string) => {
      if (destinationState.destinationState !== "entering") {
        return
      }
      dispatchDestinationStateAction({
        type: "set-validating",
        payload: {
          unparsedDestination: rawInput,
        },
      })
      startUsernameLookups(rawInput)
      // An Ethereum address opens USDT Send, but only where this account has
      // it (the server's capability, or this build's opted-in simulation).
      // Everywhere else it falls through to the usual "invalid destination".
      const ethereumAddress = ethereumSendAddress(rawInput)
      if (ethereumAddress) {
        const access = await resolveUsdtSend(
          apolloClient,
          appConfig.galoyInstance.graphqlUri,
        ).catch(() => undefined)
        if (access?.state === "ready") {
          dispatchDestinationStateAction({
            type: SendBitcoinActions.SetUnparsedDestination,
            payload: { unparsedDestination: rawInput },
          })
          setGoToNextScreenWhenValid(false)
          navigation.navigate("usdtSend", { address: ethereumAddress })
          return
        }
      }
      const destination =
        (await maybeResolveManualUsernameToLnurl({
          rawInput,
          myWalletIds: wallets.map((wallet) => wallet.id),
          lnAddressHostname: lnDomain,
          accountDefaultWalletQuery: cachedAccountDefaultWalletQuery,
          requestPayParams: cachedRequestPayParams,
        })) ??
        (await parseDestination({
          rawInput,
          myWalletIds: wallets.map((wallet) => wallet.id),
          bitcoinNetwork,
          lnurlDomains: LNURL_DOMAINS,
          accountDefaultWalletQuery: cachedAccountDefaultWalletQuery,
        }))

      if (destination.valid === false) {
        if (destination.invalidReason === InvalidDestinationReason.SelfPayment) {
          if (persistentState.isAdvanceMode) {
            dispatchDestinationStateAction({
              type: SendBitcoinActions.SetUnparsedDestination,
              payload: {
                unparsedDestination: rawInput,
              },
            })
            navigation.navigate("conversionDetails")
            return
          }

          dispatchDestinationStateAction({
            type: SendBitcoinActions.SetInvalid,
            payload: {
              invalidDestination: destination,
              unparsedDestination: rawInput,
            },
          })
          return
        }

        dispatchDestinationStateAction({
          type: SendBitcoinActions.SetInvalid,
          payload: {
            invalidDestination: destination,
            unparsedDestination: rawInput,
          },
        })
        return
      }

      if (
        destination.destinationDirection === DestinationDirection.Send &&
        destination.validDestination.paymentType === PaymentType.Intraledger
      ) {
        logParseDestinationResult(destination)
        setFlashUserAddress(destination.validDestination.handle + "@" + lnDomain)
        const handle = destination.validDestination.handle
        // Someone is a known recipient when any record says so. Asking the
        // Nostr contact list alone repeated the warning whenever that list
        // was missing or had not caught up (known-recipients.ts).
        const records = {
          handle,
          lnAddressHostname: lnDomain,
          paidRecipients: await loadKnownRecipients(accountId),
          accountContactUsernames: (serverContacts ?? []).map(
            (contact) => contact.username,
          ),
          nostrContactPubkeys: getContactPubkeys() || [],
        }
        // Their Nostr key matters only for someone the first two records do
        // not know, so nobody paid before waits for it.
        const knownWithoutNostr = isKnownFlashRecipient({
          ...records,
          recipientNostrPubkey: undefined,
        })
        const destinationNpub = knownWithoutNostr
          ? ""
          : (await npubByUsernameQuery({ variables: { username: rawInput } })).data
              ?.npubByUsername?.npub || ""
        const isKnown =
          knownWithoutNostr ||
          isKnownFlashRecipient({
            ...records,
            recipientNostrPubkey: destinationNpub
              ? (nip19.decode(destinationNpub).data as string)
              : undefined,
          })
        if (destinationNpub && !isKnown) {
          dispatchDestinationStateAction({
            type: SendBitcoinActions.SetRequiresConfirmation,
            payload: {
              validDestination: destination,
              unparsedDestination: rawInput,
              confirmationType: {
                type: "new-username",
                username: destination.validDestination.handle,
              },
            },
          })
          return
        }
      } else if (!(await hasPaidBefore(destination))) {
        // Asked while the warning is being read. A quote that is too old by the
        // time the person goes on is asked for again (CASH_QUOTE_REUSE_MS).
        cashInvoiceAmount(destination).catch(() => undefined)
        dispatchDestinationStateAction({
          type: SendBitcoinActions.SetRequiresConfirmation,
          payload: {
            validDestination: destination,
            unparsedDestination: rawInput,
            confirmationType: {
              type: "external-destination",
              address: rawInput,
            },
          },
        })
        return
      }

      dispatchDestinationStateAction({
        type: SendBitcoinActions.SetValid,
        payload: {
          validDestination: destination,
          unparsedDestination: rawInput,
        },
      })
    }
  }, [
    bitcoinNetwork,
    wallets,
    destinationState.destinationState,
    cachedAccountDefaultWalletQuery,
    cachedRequestPayParams,
    lnDomain,
    persistentState.isAdvanceMode,
    dispatchDestinationStateAction,
    navigation,
    apolloClient,
    appConfig.galoyInstance.graphqlUri,
    accountId,
    serverContacts,
    cashInvoiceAmount,
  ])

  // A username is looked up as typing stops, so the answer is already in hand
  // when Next is pressed. Only the lookups are warmed: nothing here changes the
  // destination state, so a stale answer cannot move the screen.
  useEffect(() => {
    if (!isAuthed || destinationState.destinationState !== DestinationState.Entering) {
      return undefined
    }
    const typed = destinationState.unparsedDestination
    if (typed.length < 3) return undefined
    const timer = setTimeout(() => {
      startUsernameLookups(typed)
    }, LOOKUP_AFTER_TYPING_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destinationState.destinationState, destinationState.unparsedDestination, isAuthed])

  // Shown while the user is still choosing; once a destination is being
  // checked or has an answer, the screen is about that destination.
  const paidRecipients = useMemo(
    () =>
      destinationState.destinationState === DestinationState.Entering
        ? listPaidRecipients(paidRecipientKeys, destinationState.unparsedDestination)
        : [],
    [
      paidRecipientKeys,
      destinationState.destinationState,
      destinationState.unparsedDestination,
    ],
  )

  // Fills the field and goes on to the next screen, as typing the name and
  // pressing Next would.
  const selectPaidRecipient = useCallback(
    (recipient: PaidRecipient) => {
      handleChangeText(recipient.destination)
      setAutoAdvanceFor(recipient.destination)
    },
    [handleChangeText],
  )

  const initiateGoToNextScreen =
    validateDestination &&
    (async () => {
      validateDestination(destinationState.unparsedDestination)
      setGoToNextScreenWhenValid(true)
    })

  useEffect(() => {
    if (!autoAdvanceFor || !validateDestination) return
    if (
      destinationState.destinationState !== DestinationState.Entering ||
      destinationState.unparsedDestination !== autoAdvanceFor
    ) {
      return
    }
    setAutoAdvanceFor(undefined)
    validateDestination(autoAdvanceFor)
    setGoToNextScreenWhenValid(true)
  }, [
    autoAdvanceFor,
    validateDestination,
    destinationState.destinationState,
    destinationState.unparsedDestination,
  ])

  return (
    <Screen
      preset="scroll"
      style={styles.screenStyle}
      backgroundColor={sg.color.page}
      keyboardOffset="navigationHeader"
      keyboardShouldPersistTaps="handled"
      footer={
        <View style={styles.footer}>
          <PrimaryBtn
            label={
              destinationState.unparsedDestination
                ? LL.common.next()
                : LL.SendBitcoinScreen.destinationIsRequired()
            }
            loading={destinationState.destinationState === "validating"}
            disabled={
              destinationState.destinationState === "invalid" ||
              !destinationState.unparsedDestination ||
              !initiateGoToNextScreen
            }
            onPress={initiateGoToNextScreen || undefined}
          />
        </View>
      }
    >
      <ConfirmDestinationModal
        destinationState={destinationState}
        dispatchDestinationStateAction={dispatchFromUser}
      />
      <View style={styles.sendBitcoinDestinationContainer}>
        <DestinationField
          validateDestination={validateDestination ? validateDestination : () => {}}
          onSubmit={initiateGoToNextScreen || undefined}
          handleChangeText={handleChangeText}
          destinationState={destinationState}
          dispatchDestinationStateAction={dispatchFromUser}
        />
        <DestinationInformation destinationState={destinationState} />
        <PaidBeforeList recipients={paidRecipients} onSelect={selectPaidRecipient} />
      </View>
    </Screen>
  )
}

export default SendBitcoinDestinationScreen

const usestyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  screenStyle: {
    padding: sg.space.page,
    flexGrow: 1,
  },
  sendBitcoinDestinationContainer: {
    flex: 1,
    gap: sg.space.lg,
  },
  footer: {
    paddingHorizontal: sg.space.page,
    paddingTop: sg.space.lg,
    paddingBottom: sg.space.page,
  },
}))
