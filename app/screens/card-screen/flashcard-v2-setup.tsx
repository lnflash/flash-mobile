import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect, useRef, useState } from "react"
import {
  AccessibilityInfo,
  ActivityIndicator,
  Platform,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native"
import { NfcError } from "react-native-nfc-manager"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { PrimaryBtn } from "@app/components/buttons"
import { CardStage, PinDots } from "@app/components/card"
import { PinPad } from "@app/components/card/PinPad"
import { Screen } from "@app/components/screen"
import { PillButton, SgIcon, Surface } from "@app/components/style-guide"
import { SuccessIconAnimation } from "@app/components/success-animation"
import { CASHU_MINT_URL, DEFAULT_CARD_MINTS, mintDisplayName } from "@app/config/appinfo"
import type { CashuCardState } from "@app/contexts/Flashcard"
import { useFlashcard } from "@app/hooks"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import {
  AppletNotSelectedError,
  CardError,
  CardNeedsUpdateError,
  CardProtocolError,
  PIN_MAX_LENGTH,
  SW_PIN_BLOCKED,
  Transceiver,
  WrongCardError,
  getCardRecord,
  getInfo,
  isHolder3xVersion,
  isValidCardPin,
  triesLeft,
} from "@app/utils/cashu-card"
import { cardMintUrl } from "@app/utils/cashu-card-bridge"
import {
  isolatedMintName,
  limitsSummary,
  unconfirmedWhat,
} from "@app/utils/cashu-card-format"
import {
  checkCardMint,
  isForgeMint,
  mintOfCardOrUndefined,
  topUpStore,
} from "@app/utils/cashu-card-topup/connected"
import { unfinishedHolder3xTopUps } from "@app/utils/cashu-card-topup/engine"
import { SW_KEEP_HOLDING } from "@app/utils/cashu-card-topup/holder3x"
import { sameMint } from "@app/utils/cashu-card-topup/mint-url"
import { fetchKeysetUnits } from "@app/utils/cashu-mint"
import { refreshTipHeader } from "@app/utils/cashu-card-headers"
import {
  CardLimits,
  NO_LIMITS,
  allowLoad,
  ownerSigner,
} from "@app/utils/cashu-card-owner"
import {
  CardNotOpenError,
  CardNotOpenReason,
  CardSetup,
  Holder31InterruptedError,
  Holder31RecoveryKeyError,
  OwnerKey,
  PinResumeStop,
  SetUpArgs,
  SetupIntent,
  SetupProgress,
  SetupReadBackError,
  SetupUnconfirmedError,
  checkSetupVersion,
  compareReadBack,
  currentSetup,
  finishHolderSetup,
  freezeSetupIntent,
  heldByCard,
  holder31OwnerKey,
  isAwaitingHolder,
  newOwnerKey,
  newSetupDesign,
  newSetupProgress,
  ownerKeyFor,
  saveOwnerKey,
  setUpCard,
  setUpHolder31,
  setupRecord,
  setupUnverified,
  setupWriteSent,
} from "@app/utils/cashu-card-owner-store"
import {
  PIN_ONLY_LIMITS,
  PinOnlyCardClearedError,
  chooseSetupKind,
  hasRecoveryPhrase,
  setUpPinOnly,
} from "@app/utils/cashu-card-pin-only"
import { RelayUnsettledError } from "@app/utils/cashu-card-relay"
import {
  PersistWriteError,
  flushPersisted,
  useAppDispatch,
  useAppSelector,
} from "@app/store/redux"
import {
  cardLimitsSet,
  cardSetupCleared,
  cardSetupSaved,
} from "@app/store/redux/slices/flashcardV2Slice"
import { toastShow } from "@app/utils/toast"

import { LimitField, limitsFromFields } from "./flashcard-v2-limits"
import { setupPinFit } from "./setup-pin-fit"

type LLType = ReturnType<typeof useI18nContext>["LL"]

/** A status word as the log shows it, e.g. "6F00". */
const swHex = (sw: number) => sw.toString(16).toUpperCase().padStart(4, "0")

const SW_CARD_IN_USE = 0x6a8d
const SW_OWNER_PROOF = 0x6a91

type Step =
  | { name: "preparing" }
  | { name: "intro" }
  /** A phone with no recovery phrase: what a card with a PIN alone means, before the PIN. */
  | { name: "pin-only-intro" }
  | { name: "settings" }
  /** "Change" on the intro (ENG-787): which mint the card's eCash comes from. */
  | { name: "mint" }
  /** "Change" beside the limits on the intro (ENG-827): the owner's limits setup writes. */
  | { name: "limits" }
  /**
   * `resume` (ENG-826): the PIN this sequence already set on the card, typed
   * once after a restart, with no confirm.
   */
  | { name: "pin"; confirm: boolean; resume?: boolean }
  | { name: "tap" }
  | { name: "finished" }

/** What the tap did. `verified` (ENG-827): set up, and the card read back all of it. */
type SetUpOutcome = "set-up" | "already-mine" | "verified"

/**
 * One setup sequence (ENG-825): what it set out to write, fixed at the first
 * tap press, and what it has sent. Every retry tap reuses it as it is.
 */
type SetupSequence = { intent: SetupIntent; progress: SetupProgress }

/**
 * The wallet's stored record of this card's setup (ENG-826), when it is one
 * this screen acts on: this format, this card, and not finished (ENG-827: a
 * `set-up` record not verified is not finished).
 */
const storedSetupFor = (
  setup: CardSetup | undefined,
  cardPubkey: string,
): CardSetup | undefined => {
  const current = currentSetup(setup)
  return current &&
    current.intent?.cardPubkey === cardPubkey &&
    (current.status !== "set-up" || setupUnverified(current))
    ? current
    : undefined
}

/**
 * A stored setup this screen resumes: started, with a write sent (SET_OWNER
 * among them, ENG-827), or set up and not verified.
 */
const resumable = (setup: CardSetup | undefined): CardSetup | undefined =>
  setup &&
  ((setup.status === "started" && setupWriteSent(setup.progress)) ||
    setupUnverified(setup))
    ? setup
    : undefined

/**
 * What the card already read says about setting it up, before any PIN is
 * typed: display only. The tap's own reads decide (`setUpCard`). A setup this
 * wallet resumes (ENG-826) is not refused for its own PIN, nor for an owner
 * it may have set: the tap's owner proof decides.
 */
const refusalBeforeTap = (
  card: {
    hasOwner: boolean
    unspent: number
    pinState: string
  },
  resumed?: CardSetup,
): CardNotOpenReason | undefined => {
  if (card.hasOwner && !resumed?.progress.ownerSent) return "owned"
  // A card this sequence may own already (ENG-827): what is left to send is
  // the owner's SET_LIMIT and the verifying read, which funds don't affect
  // (spec/APDU.md SET_LIMIT: "no PIN, any funds"; ALLOW_LOAD needs only the
  // owner's proof). Topped up before Finish setup, it still finishes.
  const ownedBySequence = card.hasOwner && resumed?.progress.ownerSent === true
  if (card.unspent > 0 && !ownedBySequence) return "in-use"
  const ownPin =
    card.pinState === "set" &&
    resumed !== undefined &&
    resumed.intent.pinChosen &&
    resumed.progress.pinSent
  if (card.pinState !== "unset" && !ownPin && !(card.hasOwner && resumed)) {
    return "pin-set"
  }
  return undefined
}

/** The mint step's choice: a listed mint, or an address written in. */
type MintChoice = { kind: "listed"; url: string } | { kind: "other" }

/**
 * The mints setup lists (ENG-787): the app's card mint first when it is not
 * one of `DEFAULT_CARD_MINTS` (a development build's dev mint), then those.
 */
const listedMints = (): { url: string; name: string }[] => {
  const own = cardMintUrl()
  const listed = DEFAULT_CARD_MINTS.map((mint) => ({ ...mint }))
  return listed.some((mint) => sameMint(mint.url, own))
    ? listed
    : [{ url: own, name: mintDisplayName(own) }, ...listed]
}

/** Whether a mint's own `/v1/keysets` lists a sat keyset: a typo answers nothing. */
const answersAsMint = async (url: string): Promise<boolean> => {
  try {
    const units = await fetchKeysetUnits(url)
    return Object.values(units).includes("sat")
  } catch {
    return false
  }
}

/**
 * A card this sequence may have sent SET_OWNER to, found owned by this
 * phone (ENG-826): the record it read back, held to the intent, finishes
 * the wallet's record. A card from before (no SET_OWNER on record) gets
 * none. A record not finished only warns.
 */
const recordAlreadyMine = async (
  transceive: Transceiver,
  { intent, progress }: SetupSequence,
  persist: (setup: CardSetup) => Promise<void>,
) => {
  if (!progress.ownerSent) return
  try {
    const readBack = await getCardRecord(transceive)
    const mismatch = compareReadBack(intent, readBack)
    const at = Date.now()
    await persist(
      mismatch.length > 0
        ? setupRecord(intent, progress, {
            status: "mismatched",
            heldByCard: heldByCard(readBack),
            mismatch,
          })
        : setupRecord(intent, progress, {
            status: "set-up",
            heldByCard: heldByCard(readBack),
            setUpAt: at,
            at,
          }),
    )
  } catch (err) {
    console.warn(
      `Cashu card setup record not finished: ${
        err instanceof Error ? err.name : typeof err
      }`,
    )
  }
}

async function setUpLegacyCard(
  transceive: Transceiver,
  args: Omit<SetUpArgs, "info">,
  setUpAt?: number,
): Promise<SetUpOutcome> {
  const { key: owner, intent, progress, persist } = args
  let info
  try {
    info = await getInfo(transceive)
  } catch (err) {
    if (err instanceof CardProtocolError) throw new CardNotOpenError("unreadable")
    throw err
  }
  if (info.hasOwner) {
    // Owned already: by this phone if it takes this phone's proof (a
    // setup whose answer was lost landed), else by someone else.
    try {
      await allowLoad(transceive, ownerSigner(owner.privateKey))
    } catch (err) {
      if (err instanceof CardError && err.sw === SW_OWNER_PROOF) {
        throw new CardNotOpenError("owned")
      }
      throw err
    }
    await saveOwnerKey(intent.cardPubkey, owner)
    // ENG-827: a setup whose SET_OWNER went out finishes here: SET_LIMIT if
    // the card's limits are a new card's, then the verifying read, under
    // the grant just given.
    if (progress.ownerSent && intent.limits) {
      await finishHolderSetup(transceive, {
        intent,
        progress,
        key: owner,
        persist,
        granted: true,
        // When SET_OWNER went through, from the record on disk now: an
        // in-session retry's own SET_OWNER time, not this tap's.
        setUpAt,
      })
      return "verified"
    }
    await recordAlreadyMine(transceive, { intent, progress }, persist)
    return "already-mine"
  }
  await setUpCard(transceive, { ...args, info }, saveOwnerKey)
  return intent.limits ? "verified" : "set-up"
}

/**
 * Beside a mint that is not forge: Flash tills take forge cards only, for now
 * (ENG-831). Nothing beside forge. Remove when ENG-788 ships.
 */
const TillNote: React.FC<{ url: string; testID: string }> = ({ url, testID }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  if (isForgeMint(url)) return null
  return (
    <Text type="caption" style={styles.caveat} testID={testID}>
      {LL.FlashcardV2.setUpTillNote()}
    </Text>
  )
}

/** What `prepareSetup` reads from the screen: the card, the stored setup, and its setters. */
type PrepareSetupContext = {
  cashuCard: CashuCardState
  holder31: boolean
  isAuthed: boolean
  stored: CardSetup | undefined
  LL: LLType
  awaiting: boolean
  resumed: CardSetup | undefined
  tipRequest: React.MutableRefObject<ReturnType<typeof refreshTipHeader> | undefined>
  setPinOnly: React.Dispatch<React.SetStateAction<boolean>>
  setKey: React.Dispatch<React.SetStateAction<OwnerKey | undefined>>
  setAnchor: React.Dispatch<React.SetStateAction<number[] | undefined>>
  setError: React.Dispatch<React.SetStateAction<string | undefined>>
  setStep: React.Dispatch<React.SetStateAction<Step>>
  live: () => boolean
}

/**
 * The key and the anchor, before any tap. The key saved for this card, if an
 * earlier tap was cut short after saving it, is the one to finish with.
 */
async function prepareSetup(c: PrepareSetupContext): Promise<void> {
  if (c.holder31) {
    if (!c.isAuthed) return
    const stop = (message: string) => {
      c.setError(message)
      c.setStep({ name: "finished" })
    }
    if (c.stored?.status === "mismatched")
      return stop(c.LL.FlashcardV2.holderReadBackMismatch())
    // A phone with no recovery phrase sets the card up with its PIN
    // alone. A Keychain that does not answer leaves the owner's setup,
    // which reads the phrase itself and says why it stops.
    const hasPhrase = await hasRecoveryPhrase().catch(() => true)
    if (!c.live()) return
    if (chooseSetupKind({ hasPhrase, resumed: c.resumed }) === "pin-only") {
      if (!c.awaiting && !c.resumed) return stop(c.LL.FlashcardV2.holderNotReady())
      const refusal = refusalBeforeTap(c.cashuCard, c.resumed)
      if (refusal) return stop(notOpenMessage(refusal, c.LL))
      c.setPinOnly(true)
      // Fetch off-card while the holder reads and chooses a PIN.
      c.tipRequest.current = refreshTipHeader()
      return c.setStep(pinOnlyFirstStep(c.cashuCard, c.resumed))
    }
    if (
      !c.cashuCard.hasOwner &&
      c.cashuCard.pinState === "set" &&
      c.resumed?.progress.pinSent
    ) {
      return stop(c.LL.FlashcardV2.holderPinOnly())
    }
    if (!c.awaiting && !c.resumed) return stop(c.LL.FlashcardV2.holderNotReady())
    const refusal = refusalBeforeTap(c.cashuCard, c.resumed)
    if (refusal) return stop(notOpenMessage(refusal, c.LL))
    const chosen = await holder31OwnerKey(c.cashuCard.pubkey)
    if (!c.live()) return
    c.setKey(chosen)
    if (c.resumed?.progress.ownerSent && c.cashuCard.hasOwner) {
      c.setStep({ name: "tap" })
    } else {
      // Fetch off-card while the holder chooses a PIN.
      c.tipRequest.current = refreshTipHeader()
      c.setStep({ name: "pin", confirm: false })
    }
    return
  }
  const saved = await ownerKeyFor(c.cashuCard.pubkey).catch(() => undefined)
  const chosen =
    saved && (saved.saved || saved.source === "dev")
      ? saved
      : await newOwnerKey(c.cashuCard.pubkey)
  const header = await refreshTipHeader()
  if (!c.live()) return
  c.setKey(chosen)
  c.setAnchor(header?.bytes)
  // A setup that stopped because the card did not keep its record
  // (ENG-826) is final: said at once.
  if (c.stored?.status === "mismatched") {
    c.setError(c.LL.FlashcardV2.setUpMismatchStored())
    c.setStep({ name: "finished" })
    return
  }
  // A card already read as one setup refuses: said now, before a PIN is
  // typed for nothing. Display only: the tap's reads decide.
  const refusal = refusalBeforeTap(c.cashuCard, c.resumed)
  if (refusal) {
    c.setError(notOpenMessage(refusal, c.LL))
    c.setStep({ name: "finished" })
    return
  }
  if (c.resumed) {
    // A setup cut short, resumed (ENG-826): its intent is fixed. A card
    // that may already be owned is asked for the owner's grant; a PIN
    // this sequence set is typed once to verify it; a PIN that never
    // landed is chosen again; no PIN, straight to the tap.
    if (c.cashuCard.hasOwner || !c.resumed.intent.pinChosen) {
      c.setStep({ name: "tap" })
    } else if (c.cashuCard.pinState === "set") {
      c.setStep({ name: "pin", confirm: false, resume: true })
    } else {
      c.setStep({ name: "pin", confirm: false })
    }
    return
  }
  c.setStep({ name: "intro" })
}

/** The steps a fixed screen holds: the card, its PIN, the hold, the end. */
/** The card at the end of a set-up: a refusal ends here too, and shows no tick. */
const FinishedStage = ({ failed, label }: { failed: boolean; label: string }) =>
  failed ? (
    <CardStage accessibilityLabel={label} testID="setup-stage" />
  ) : (
    <SuccessIconAnimation>
      <CardStage state="done" accessibilityLabel={label} testID="setup-stage" />
    </SuccessIconAnimation>
  )

const FIXED_STEPS: Step["name"][] = ["pin-only-intro", "pin", "tap", "finished"]

/** The setup's status line: a message, announced where the platform asks. */
const SetupStatus = ({ error }: { error?: string }) => {
  const styles = useStyles()
  return (
    <View style={styles.status} testID="setup-status" accessibilityLiveRegion="polite">
      {error && (
        <Text type="p2" style={styles.error} testID="setup-error">
          {error}
        </Text>
      )}
    </View>
  )
}

/**
 * Set up a Cashu card (ENG-675, card protocol 2.0; architect's decision 15):
 * this phone becomes the owner of an empty card that has none.
 *
 * Before the tap, off the card: the owner key (derived from the wallet's
 * recovery phrase when the phone has one, else a random key that lives only
 * on this phone, which the screen says), and the tip block header, the card
 * clock's anchor (none when the network does not answer: the card then waits
 * for its first header). Then one tap, owner last (`setUpCard`): the PIN if
 * one is chosen, the record (the mint), the key saved on this phone, and
 * SET_OWNER. A tap cut short is finished by the next: a card that answers it
 * already has an owner is asked for the owner's grant with the key this phone
 * saved, and if it gives it, the setup had landed.
 *
 * An empty card with no owner belongs to the first phone that sets it up
 * (SECURITY-MODEL): the screen says so.
 *
 * Before any write (ENG-825): the first tap press fixes what the sequence
 * writes (the card, the mint, whether a PIN is chosen), and every retry tap
 * holds the card it reaches to that: the same card key, an applet version
 * setup writes to (`SETUP_APPLET_VERSIONS`), answers that add up, and a card
 * that is open, unused, unlocked, with no limits, no PIN from before and no
 * record for another mint. A card that fails is told inline, and nothing is
 * written to it. A card already read as owned, funded or with a PIN is told
 * so at the intro, before a PIN is typed for nothing.
 *
 * The mint (ENG-787): a card whose record already names a mint (a setup cut
 * short, or an earlier one) is set up for that same mint, with no choice.
 * Otherwise the app's card mint (forge, "Flash") is written with no extra
 * press; one "Change" link opens the other listed mints and a written-in
 * address. A mint that is not forge gets the till note beside it, and once it
 * is chosen, the notice under the choice: SET_CARD fixes the mint, and this app
 * can't move the card later.
 *
 * The limits (ENG-827): none unless the holder changes them behind one
 * "Change" link (a no-PIN allowance needs a PIN: "Continue without a PIN"
 * says so, and taps nothing). In the same tap, after SET_OWNER, the owner's
 * SET_LIMIT writes them, then ALLOW_LOAD, GET_INFO and GET_CARD read back
 * everything: all matching, the setup is verified. A tap cut after SET_OWNER
 * is finished by the next one, through the owned path, with no PIN asked
 * (`finishHolderSetup`); a card whose limits differ and are not a new card's
 * is never overwritten, and the holder is pointed to Limits.
 */
export const FlashcardV2SetupScreen = () => {
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const { cashuCard: latestCard, runCardOperation, forgetCashuCard } = useFlashcard()
  const isAuthed = useIsAuthed()
  // A new read can replace the card in context while the pad is open.
  // Keep this setup, its key and every subsequent tap on the original card.
  const [holderCard] = useState(() =>
    latestCard && isHolder3xVersion([latestCard.major, latestCard.minor])
      ? latestCard
      : undefined,
  )
  const cashuCard = holderCard ?? latestCard
  const holder31 = holderCard !== undefined
  const authenticated = useRef(isAuthed)
  authenticated.current = isAuthed
  const mounted = useRef(true)
  const tapInFlight = useRef(false)
  const tipRequest = useRef<ReturnType<typeof refreshTipHeader> | undefined>(undefined)
  const [holdStage, setHoldStage] = useState<HoldStage>("waiting")
  const dispatch = useAppDispatch()
  // The wallet's record of this card's setup (ENG-826), as it stood when the
  // screen opened: a setup cut short, even by a restart, resumes from it.
  const storedSetup = useAppSelector((state) =>
    cashuCard ? state.flashcardV2.setups?.[cashuCard.pubkey] : undefined,
  )
  const [stored] = useState(() =>
    cashuCard ? storedSetupFor(storedSetup, cashuCard.pubkey) : undefined,
  )
  const [resumed] = useState(() => resumable(stored))
  // A card exactly as the provisioner left it (ENG-830), told from the raw
  // record: any stored setup, of any status or format, hides the line.
  const [awaiting] = useState(() =>
    cashuCard ? isAwaitingHolder(cashuCard, storedSetup) : false,
  )

  const [step, setStep] = useState<Step>({ name: "preparing" })
  // A 3.x card set up with its PIN alone (no recovery phrase on this phone,
  // or a PIN-only setup resumed): no owner key, the PIN-only limits.
  const [pinOnly, setPinOnly] = useState(false)
  const [key, setKey] = useState<OwnerKey>()
  const [anchor, setAnchor] = useState<number[]>()
  const [entry, setEntry] = useState("")
  const [pin, setPin] = useState<string>()
  // `pin` is the resume step's single entry, never confirmed (ENG-829): the
  // tap sends it only as a VERIFY_PIN, against the tries shown. In state
  // only: a remount holds no PIN and goes back to the resume step.
  const [pinEntered, setPinEntered] = useState(false)
  // The tries the last tap's answer said (a 63CX, or a `PinResumeStop`'s
  // GET_INFO), shown in place of the card's as the screen opened: a stop
  // before VERIFY_PIN gets no re-read of the card.
  const [triesRead, setTriesRead] = useState<number>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  // The last tap set the card up and it did not confirm all of it (ENG-827):
  // the next tap finishes it.
  const [unconfirmed, setUnconfirmed] = useState(() => setupUnverified(resumed))
  // The owner's limits setup writes after SET_OWNER (ENG-827): none unless
  // the holder changes them; a resumed setup keeps its own.
  const [limits, setLimitsChoice] = useState<CardLimits>(
    () => resumed?.intent.limits ?? NO_LIMITS,
  )
  // The sequence the first tap press fixed; retries reuse it. A resumed one
  // (ENG-826) is the stored intent and progress.
  const sequence = useRef<SetupSequence | undefined>(
    resumed ? { intent: resumed.intent, progress: { ...resumed.progress } } : undefined,
  )

  // The record's own mint, on a card whose record is set: kept, never changed.
  // GET_INFO and GET_CARD both say the record is set.
  const [recordedMint] = useState(() =>
    cashuCard?.recordSet && cashuCard.record?.recordSet
      ? mintOfCardOrUndefined(cashuCard.record)
      : undefined,
  )
  const [mint, setMint] = useState(
    () =>
      resumed?.intent.mint ?? recordedMint ?? (holder31 ? CASHU_MINT_URL : cardMintUrl()),
  )
  const [address, setAddress] = useState("https://")

  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error)
  }, [error])

  useEffect(() => {
    if (!cashuCard) navigation.goBack()
  }, [cashuCard, navigation])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // The key and the anchor, before any tap. The key saved for this card, if
  // an earlier tap was cut short after saving it, is the one to finish with.
  useEffect(() => {
    if (!cashuCard) return undefined
    let live = true
    prepareSetup({
      cashuCard,
      holder31,
      isAuthed,
      stored,
      LL,
      awaiting,
      resumed,
      tipRequest,
      setPinOnly,
      setKey,
      setAnchor,
      setError,
      setStep,
      live: () => live,
    }).catch((err) => {
      if (live) {
        setError(
          err instanceof Holder31RecoveryKeyError
            ? LL.FlashcardV2.holderNeedsWallet()
            : LL.FlashcardV2.setUpFailed(),
        )
        setStep({ name: "finished" })
      }
    })
    return () => {
      live = false
    }
    // Once, for the card the screen opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!cashuCard) return null
  if (holder31 && !isAuthed) {
    return (
      <Screen>
        <View style={styles.container}>
          <Text type="p1" accessibilityRole="header">
            {LL.FlashcardV2.holderSignIn()}
          </Text>
          <PrimaryBtn label={LL.common.close()} onPress={() => navigation.goBack()} />
        </View>
      </Screen>
    )
  }
  const holdPrompt =
    Platform.OS === "ios" ? LL.FlashcardV2.holderHoldIos() : LL.FlashcardV2.holderHold()
  const settingsPage = (): Step => ({ name: holder31 ? "settings" : "intro" })

  /**
   * When SET_OWNER went through, as the wallet's record of this card's setup
   * says it now (ENG-827): the stored record, kept current by `persist`, else
   * the one the screen resumed.
   */
  const setUpAtOnRecord = (): number | undefined => {
    const current = currentSetup(storedSetup)
    return (
      (current?.intent?.cardPubkey === cashuCard.pubkey && current.status === "set-up"
        ? current.setUpAt
        : undefined) ?? resumed?.setUpAt
    )
  }

  /** The setup record on disk before the write it precedes (ENG-826). */
  const persist = async (setup: CardSetup) => {
    dispatch(cardSetupSaved(setup))
    await flushPersisted()
  }

  /** The PIN tries the resume step shows: the last tap's read, else the card's. */
  const triesShown = triesRead ?? cashuCard.tries

  /**
   * The sequence a tap runs: the one an earlier tap press fixed, else a new
   * one from what the holder chose. A mint the card cannot hold throws here,
   * before any APDU.
   */
  const sequenceForTap = (): SetupSequence => {
    if (!sequence.current) {
      sequence.current = {
        intent: freezeSetupIntent({
          cardPubkey: cashuCard.pubkey,
          mint,
          pin,
          limits: pinOnly ? PIN_ONLY_LIMITS : limits,
          design: newSetupDesign(cashuCard),
          pinOnly,
        }),
        progress: newSetupProgress(),
      }
    }
    return sequence.current
  }

  /** The holder goes back to change the PIN or the mint: a sequence that sent nothing is dropped. */
  const dropUnsentSequence = () => {
    if (sequence.current && !setupWriteSent(sequence.current.progress)) {
      sequence.current = undefined
    }
  }

  const runTap = async (key: OwnerKey | undefined) => {
    setBusy(true)
    setError(undefined)
    try {
      let current: SetupSequence
      try {
        current = sequenceForTap()
      } catch {
        // A mint the card cannot hold: nothing was sent.
        setError(LL.FlashcardV2.setUpFailed())
        return
      }
      // A claim changes a 3.x card's load key (so do a reset and a hand-over):
      // pieces this phone already minted for the old key would be stranded.
      // Refused before the tap, so nothing is sent to the card.
      if (holder31) {
        let owed: boolean
        try {
          owed =
            (
              await unfinishedHolder3xTopUps(
                { store: topUpStore },
                current.intent.cardPubkey,
              )
            ).length > 0
        } catch {
          setError(LL.FlashcardV2.setUpFailed())
          return
        }
        if (owed) {
          setError(LL.FlashcardV2.finishTopUpFirst())
          return
        }
      }
      let setupAnchor = anchor
      if (holder31 && !current.progress.ownerSent) {
        setHoldStage("preparing")
        const header = tipRequest.current ?? refreshTipHeader()
        tipRequest.current = undefined
        setupAnchor = (await header)?.bytes
        if (!mounted.current || !authenticated.current) return
        if (!setupAnchor) {
          setError(LL.FlashcardV2.holderNeedsConnection())
          return
        }
      }
      setHoldStage("waiting")
      const intentLimits = current.intent.limits
      const outcome = await runCardOperation(
        async (transceive, report, cardTap) => {
          if (holder31) {
            setHoldStage("working")
            report(LL.FlashcardV2.holderWorking())
          }
          checkSetupVersion(cardTap.version)
          if (holder31 !== isHolder3xVersion(cardTap.version))
            throw new CardNotOpenError("unreadable")
          const args = {
            tap: cardTap,
            ...current,
            pin,
            key,
            anchor: setupAnchor,
            persist,
          }
          if (holder31) {
            if (!authenticated.current || !mounted.current)
              throw new NfcError.UserCancel()
            if (pinOnly) {
              if (!pin || !setupAnchor) throw new CardNotOpenError("unreadable")
              await setUpPinOnly(transceive, {
                tap: cardTap,
                ...current,
                pin,
                anchor: setupAnchor,
                persist,
                onWait: () => report(LL.FlashcardV2.holder3xKeepHolding()),
              })
              return "verified" as const
            }
            if (!key) throw new CardNotOpenError("unreadable")
            await setUpHolder31(transceive, { ...args, key })
            return "verified" as const
          }
          if (!key) throw new CardNotOpenError("unreadable")
          return setUpLegacyCard(
            transceive,
            { ...args, key, entered: pinEntered ? { triesShown } : undefined },
            setUpAtOnRecord(),
          )
        },
        current.intent.cardPubkey,
        {
          ...(holder31 ? { holder31Setup: true, initialMessage: holdPrompt } : {}),
          // A 2.2 card's last payment settles before setup touches it: an
          // unsettled one stops the tap before anything is written.
          changesSlots: true,
          // No limits assumed (ENG-827): an already-mine tap wrote none, and
          // a verified one re-reads them; the wallet's own copy is set below.
          assume: (result: SetUpOutcome) => ({
            hasOwner: !pinOnly,
            recordSet: true,
            ...(pin || holder31 ? { pinState: "set" as const } : {}),
            ...(holder31 && intentLimits
              ? {
                  dailyLimit: intentLimits.day,
                  paymentLimit: intentLimits.payment,
                  allowance: intentLimits.allowance,
                }
              : {}),
            record: {
              recordSet: true,
              ...(result === "already-mine" ? {} : { design: current.intent.design }),
              ...(holder31
                ? {
                    mint: current.intent.mint,
                    unit: current.intent.unit,
                    dailyLimit: intentLimits?.day,
                    rollBudget: intentLimits?.rollBudget,
                  }
                : {}),
            },
          }),
          // The payment limit is said only under the grant, and only when
          // this tap verified the card holds it.
          learned: (result: SetUpOutcome) => ({
            ...(key ? { ownerKeySource: key.source } : {}),
            ...(result === "verified" && intentLimits
              ? { ownerPaymentLimit: intentLimits.payment }
              : {}),
          }),
        },
      )
      if (holder31 && outcome !== "verified")
        throw new CardProtocolError("unverified holder setup")
      if (outcome === "verified" && intentLimits) {
        dispatch(
          cardLimitsSet({
            pubkey: cashuCard.pubkey,
            limits: {
              day: intentLimits.day,
              payment: intentLimits.payment,
              allowance: intentLimits.allowance,
              rollBudget: intentLimits.rollBudget,
            },
          }),
        )
      }
      const message =
        outcome === "verified"
          ? pinOnly
            ? LL.FlashcardV2.pinOnlySetUpDone()
            : LL.FlashcardV2.setUpVerified()
          : outcome === "already-mine"
          ? LL.FlashcardV2.setUpAlreadyMine()
          : LL.FlashcardV2.setUpDone()
      toastShow({ position: "top", type: "success", message })
      AccessibilityInfo.announceForAccessibility(message)
      navigation.goBack()
    } catch (err) {
      if (
        err instanceof NfcError.UserCancel &&
        (!holder31 || !sequence.current || !setupWriteSent(sequence.current.progress))
      )
        return
      const failure = setUpFailure(err, LL, {
        holder31,
        pinOnly,
        resetSent: sequence.current?.progress.resetSent === true,
      })
      setError(failure.message)
      if (failure.cleared) {
        // The card was reset and has a new key: a new card to this phone.
        dispatch(cardSetupCleared({ pubkey: cashuCard.pubkey }))
        forgetCashuCard()
      }
      // Once set up and not confirmed, the button finishes it from then on.
      if (failure.unconfirmed) setUnconfirmed(true)
      if (failure.final) {
        sequence.current = undefined
        setStep({ name: "finished" })
      } else if (failure.retryPin) {
        // A wrong PIN for the one this sequence set, or tries other than
        // those shown (ENG-829): typed again, once, against the tries the
        // card just said.
        setTriesRead(failure.tries)
        setPin(undefined)
        setPinEntered(false)
        setEntry("")
        setStep({ name: "pin", confirm: false, resume: true })
      } else if (failure.choosePin) {
        // The card holds no PIN after all (ENG-829): a new one, confirmed.
        setPin(undefined)
        setPinEntered(false)
        setEntry("")
        setStep({ name: "pin", confirm: false })
      }
    } finally {
      setBusy(false)
    }
  }

  const tap = () => {
    if ((!key && !pinOnly) || tapInFlight.current) return
    tapInFlight.current = true
    return runTap(key).finally(() => {
      tapInFlight.current = false
    })
  }

  const onDigit = (d: string) => {
    setError(undefined)
    setEntry((e) => (e.length < PIN_MAX_LENGTH ? e + d : e))
  }

  const pinNext = () => {
    if (step.name !== "pin") return
    if (step.resume) {
      // The PIN already on the card: one entry, checked by the card itself.
      setPin(entry)
      setPinEntered(true)
      setEntry("")
      setStep({ name: "tap" })
      return
    }
    if (!step.confirm) {
      setPin(entry)
      setPinEntered(false)
      setEntry("")
      setStep({ name: "pin", confirm: true })
      return
    }
    if (entry !== pin) {
      setError(LL.FlashcardV2.pinMismatch())
      setPin(undefined)
      setEntry("")
      setStep({ name: "pin", confirm: false })
      return
    }
    setEntry("")
    setStep({ name: "tap" })
    if (holder31) return tap()
  }

  /**
   * "I don't remember it" on the resume step (ENG-829): nothing is sent to the
   * card. The stop is put on record and the record kept, so reopening setup
   * comes back to the resume step: the holder may remember it later.
   */
  const pinUnknown = async () => {
    const current = sequence.current
    if (!current) return
    const progress: SetupProgress = {
      ...current.progress,
      pinTries: triesShown,
      pinStop: "unknown-pin",
    }
    try {
      await persist(setupRecord(current.intent, progress, { status: "started" }))
    } catch {
      setError(LL.FlashcardV2.setUpFailed())
      return
    }
    Object.assign(current.progress, progress)
    setEntry("")
    setError(LL.FlashcardV2.setUpPinUnknown())
    setStep({ name: "finished" })
  }

  /** "Change" beside the limits: the step opens at the limits chosen so far. */
  const openLimitsStep = () => {
    dropUnsentSequence()
    setError(undefined)
    setStep({ name: "limits" })
  }

  const openMintStep = () => {
    dropUnsentSequence()
    setError(undefined)
    if (!listedMints().some((listed) => sameMint(listed.url, mint))) setAddress(mint)
    setStep({ name: "mint" })
  }

  const errorLine = <SetupStatus error={error} />

  const body = (() => {
    switch (step.name) {
      case "preparing":
        return <ActivityIndicator color={colors.primary} />
      case "pin-only-intro":
        return (
          <PinOnlyIntro
            design={cashuCard.design}
            onContinue={() => setStep({ name: "pin", confirm: false })}
          />
        )
      case "settings":
        return (
          <>
            <Text type="h02" accessibilityRole="header">
              {LL.FlashcardV2.holderSettings()}
            </Text>
            <PrimaryBtn
              type="outline"
              label={LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName(mint) })}
              onPress={openMintStep}
              disabled={Boolean(recordedMint)}
              testID="setup-mint-change"
            />
            <PrimaryBtn
              type="outline"
              label={LL.FlashcardV2.setUpLimitsRow({ limits: limitsSummary(limits, LL) })}
              onPress={openLimitsStep}
              testID="setup-limits-change"
            />
            <PrimaryBtn
              label={LL.FlashcardV2.holderBackToPin()}
              onPress={() => setStep({ name: "pin", confirm: false })}
              testID="setup-settings-back"
            />
          </>
        )
      case "intro":
        return (
          <>
            <Text type="p1" style={styles.center} testID="setup-intro">
              {LL.FlashcardV2.setUpIntro()}
            </Text>
            <Text
              type="p2"
              style={styles.center}
              testID={awaiting ? "setup-awaiting-holder" : undefined}
            >
              {awaiting
                ? LL.FlashcardV2.setUpAwaitingHolder()
                : LL.FlashcardV2.setUpFirstPhone()}
            </Text>
            <Text
              type="p2"
              bold
              style={styles.center}
              testID={`setup-key-${key?.source}`}
            >
              {key?.source === "device"
                ? LL.FlashcardV2.setUpKeyDevice()
                : LL.FlashcardV2.setUpKeySeed()}
            </Text>
            <View style={styles.mintRow}>
              <Text type="p2" style={styles.mintRowText} testID="setup-mint-row">
                {LL.FlashcardV2.setUpMintRow({ mint: isolatedMintName(mint) })}
              </Text>
              {/* A card whose record names its mint keeps it: no choice. */}
              {!recordedMint && !resumed && (
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={openMintStep}
                  style={styles.link}
                  testID="setup-mint-change"
                >
                  <Text type="p2" bold>
                    {LL.FlashcardV2.setUpMintChange()}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.mintRow}>
              <Text type="p2" style={styles.mintRowText} testID="setup-limits-row">
                {LL.FlashcardV2.setUpLimitsRow({ limits: limitsSummary(limits, LL) })}
              </Text>
              {/* A resumed setup's limits are fixed with its intent. */}
              {!resumed && (
                <TouchableOpacity
                  accessibilityRole="button"
                  onPress={openLimitsStep}
                  style={styles.link}
                  testID="setup-limits-change"
                >
                  <Text type="p2" bold>
                    {LL.FlashcardV2.setUpMintChange()}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
            {errorLine}
            <PrimaryBtn
              label={LL.FlashcardV2.setUpChoosePin()}
              onPress={() => {
                dropUnsentSequence()
                setStep({ name: "pin", confirm: false })
              }}
              testID="setup-choose-pin"
            />
            <PrimaryBtn
              type="outline"
              label={LL.FlashcardV2.setUpNoPin()}
              onPress={() => {
                // A no-PIN allowance needs a PIN on the card (SET_LIMIT 6985
                // after SET_OWNER would strand the setup): said here, and
                // nothing is tapped.
                if (limits.allowance > 0) {
                  setError(LL.FlashcardV2.setUpLimitsNeedPin())
                  return
                }
                dropUnsentSequence()
                setPin(undefined)
                setStep({ name: "tap" })
              }}
              testID="setup-no-pin"
            />
          </>
        )
      case "limits":
        return (
          <SetupLimitsStep
            limits={limits}
            onContinue={(chosen) => {
              setLimitsChoice(chosen)
              setStep(settingsPage())
            }}
            onBack={() => setStep(settingsPage())}
          />
        )
      case "mint":
        return (
          <SetupMintStep
            mint={mint}
            holder31={holder31}
            address={address}
            setAddress={setAddress}
            onContinue={(url) => {
              setMint(url)
              setStep(settingsPage())
            }}
            onBack={() => setStep(settingsPage())}
          />
        )
      case "pin":
        return (
          <SetupPinStep
            step={step}
            holder31={holder31}
            pinOnly={pinOnly}
            intro={
              holder31 ? (
                <HolderPinIntro
                  step={step}
                  mint={mint}
                  holdPrompt={holdPrompt}
                  pinOnly={pinOnly}
                  onSettings={
                    // A PIN-only card's limits are its default ones.
                    resumed || pinOnly
                      ? undefined
                      : () => {
                          setError(undefined)
                          setStep({ name: "settings" })
                        }
                  }
                />
              ) : undefined
            }
            // A card with no owner says its wrong tries in a row, not tries left.
            tries={pinOnly ? undefined : triesShown}
            entry={entry}
            setEntry={setEntry}
            onDigit={onDigit}
            onNext={pinNext}
            // No PIN command: the card's tries are never spent on a guess.
            onUnknown={
              step.resume && !cashuCard.hasOwner && !pinOnly ? pinUnknown : undefined
            }
            errorLine={errorLine}
          />
        )
      case "tap":
        if (holder31) {
          return (
            <HolderTapStep
              holdPrompt={holdPrompt}
              stage={holdStage}
              busy={busy}
              retry={Boolean(error)}
              onTap={tap}
              errorLine={errorLine}
            />
          )
        }
        return (
          <>
            <Text type="p1" style={styles.center} testID="setup-tap-note">
              {resumed && !pin
                ? LL.FlashcardV2.setUpResume()
                : pin
                ? LL.FlashcardV2.tapToApply()
                : LL.FlashcardV2.setUpNoPinNote()}
            </Text>
            {errorLine}
            <PrimaryBtn
              label={
                unconfirmed ? LL.FlashcardV2.setUpFinish() : LL.FlashcardV2.setUpTap()
              }
              loading={busy}
              disabled={busy}
              onPress={tap}
              testID="setup-tap"
            />
          </>
        )
      case "finished":
        return (
          <>
            <FinishedStage failed={Boolean(error)} label={LL.FlashcardV2.setUpTitle()} />
            {errorLine}
            <PillButton
              variant="primary"
              icon="check"
              label={LL.common.close()}
              onPress={() => navigation.goBack()}
              testID="setup-close"
            />
          </>
        )
    }
  })()

  return (
    <Screen
      preset={FIXED_STEPS.includes(step.name) ? "fixed" : "scroll"}
      backgroundColor={colors.background}
    >
      <View
        style={[
          styles.container,
          holder31 && step.name === "pin" && styles.compactPin,
          step.name === "pin" && styles.fill,
        ]}
      >
        {body}
      </View>
    </Screen>
  )
}

/**
 * Where a PIN-only setup opens: what a card with a PIN alone means, or, for
 * one resumed (ENG-826), its PIN typed once when the card holds it, else a
 * new one chosen.
 */
const pinOnlyFirstStep = (card: { pinState: string }, resumed?: CardSetup): Step =>
  resumed
    ? card.pinState === "set"
      ? { name: "pin", confirm: false, resume: true }
      : { name: "pin", confirm: false }
    : { name: "pin-only-intro" }

/** The one screen before a PIN-only card's PIN: the owner's approved words. */
const PinOnlyIntro = ({
  design,
  onContinue,
}: {
  design?: string | null
  onContinue: () => void
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  return (
    <>
      <CardStage
        design={design}
        accessibilityLabel={LL.FlashcardV2.setUpTitle()}
        testID="setup-stage"
      />
      <Surface look={sg.cardPill.surface} contentStyle={styles.noticeContent}>
        <SgIcon name="shield" size={sg.size.icon.more} look={sg.headerIcon} />
        <Text style={styles.noticeText} testID="setup-pin-only-notice">
          {LL.FlashcardV2.pinOnlyNotice()}
        </Text>
      </Surface>
      <PillButton
        variant="primary"
        glint
        icon="arrowRight"
        label={LL.FlashcardV2.next()}
        onPress={onContinue}
        testID="setup-pin-only-continue"
      />
    </>
  )
}

const HolderPinIntro = ({
  step,
  mint,
  holdPrompt,
  pinOnly,
  onSettings,
}: {
  step: Extract<Step, { name: "pin" }>
  mint: string
  holdPrompt: string
  /** No owner: neither the ownership line nor the mint and unit line is said. */
  pinOnly?: boolean
  onSettings?: () => void
}) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  if (step.confirm)
    return (
      <Text type="p2" style={styles.center}>
        {holdPrompt}
      </Text>
    )
  return (
    <>
      {!pinOnly && (
        <Text type="p2" style={styles.center} testID="setup-holder-owner">
          {LL.FlashcardV2.holderOwnership()}
        </Text>
      )}
      {!pinOnly && (
        <View style={styles.mintRow}>
          <Text type="p2" bold testID="setup-holder-unit">
            {isForgeMint(mint)
              ? LL.FlashcardV2.holderForgeSats()
              : LL.FlashcardV2.holderMintSats({ mint: isolatedMintName(mint) })}
          </Text>
          {onSettings && (
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.link}
              onPress={onSettings}
              testID="setup-holder-settings"
            >
              <Text type="p2" style={styles.settingsLink}>
                {LL.FlashcardV2.holderSettings()}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </>
  )
}

type HoldStage = "preparing" | "waiting" | "working"

const HolderTapStep = ({
  holdPrompt,
  stage,
  busy,
  retry,
  onTap,
  errorLine,
}: {
  holdPrompt: string
  stage: HoldStage
  busy: boolean
  retry: boolean
  onTap: () => void
  errorLine: React.ReactNode
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const note =
    !busy || stage === "waiting"
      ? holdPrompt
      : stage === "working"
      ? LL.FlashcardV2.holderWorking()
      : LL.FlashcardV2.holderPreparing()
  return (
    <>
      <View style={styles.tapStage}>
        <CardStage
          state={busy ? "working" : "idle"}
          accessibilityLabel={LL.FlashcardV2.setUpTitle()}
          testID="setup-stage"
        />
        <SgIcon name="contactlessCard" size={sg.size.icon.action} look={sg.headerIcon} />
      </View>
      <Text
        type="p1"
        style={styles.center}
        accessibilityLiveRegion="polite"
        testID="setup-tap-note"
      >
        {note}
      </Text>
      {errorLine}
      <PillButton
        variant="primary"
        icon="contactlessCard"
        label={retry ? LL.FlashcardV2.holderRetry() : LL.FlashcardV2.setUpFinish()}
        loading={busy}
        disabled={busy}
        onPress={onTap}
        testID="setup-tap"
      />
    </>
  )
}

const SetupMintStep = ({
  mint,
  holder31,
  address,
  setAddress,
  onContinue,
  onBack,
}: {
  mint: string
  holder31: boolean
  address: string
  setAddress: (address: string) => void
  onContinue: (mint: string) => void
  onBack: () => void
}) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()
  const [choice, setChoice] = useState<MintChoice>(() =>
    listedMints().some((listed) => sameMint(listed.url, mint))
      ? { kind: "listed", url: mint }
      : { kind: "other" },
  )
  const [addressError, setAddressError] = useState<string>()
  const [checking, setChecking] = useState(false)
  useEffect(() => {
    if (addressError && Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(addressError)
    }
  }, [addressError])
  const addressCheck = checkCardMint(address)
  const addressProblem = (check = addressCheck) =>
    check.ok
      ? undefined
      : check.reason === "too-long"
      ? LL.FlashcardV2.setUpMintTooLong()
      : LL.FlashcardV2.setUpMintInvalid()

  /** Continue on the mint step: a listed mint at once, a written-in one once it answers. */
  const mintNext = async () => {
    if (choice.kind === "listed") {
      onContinue(choice.url)
      return
    }
    if (!addressCheck.ok) {
      setAddressError(addressProblem())
      return
    }
    const url = addressCheck.url
    setChecking(true)
    setAddressError(undefined)
    const answered = await answersAsMint(url)
    setChecking(false)
    // A typo would be frozen onto the card: only a mint that answers is taken.
    if (!answered) {
      setAddressError(LL.FlashcardV2.setUpMintNoAnswer())
      return
    }
    onContinue(url)
  }

  /** What is said once under a choice: the till note, and that the mint stays (decision 2). */
  const mintCaveats = (url: string, testID: string) => (
    <>
      {!holder31 && <TillNote url={url} testID={`${testID}-till`} />}
      {!sameMint(url, CASHU_MINT_URL) && (
        <Text type="caption" style={styles.caveat} testID={`${testID}-notice`}>
          {LL.FlashcardV2.setUpMintNotice({ mint: isolatedMintName(url) })}
        </Text>
      )}
    </>
  )

  return (
    <>
      <Text type="h02" accessibilityRole="header" testID="setup-mint-title">
        {LL.FlashcardV2.setUpMintTitle()}
      </Text>
      <Text type="p2">
        {holder31 ? LL.FlashcardV2.holderMintIntro() : LL.FlashcardV2.setUpMintIntro()}
      </Text>
      <View accessibilityRole="radiogroup" style={styles.mints}>
        {listedMints().map((listed) => {
          const checked = choice.kind === "listed" && sameMint(choice.url, listed.url)
          return (
            <View key={listed.url}>
              <TouchableOpacity
                accessibilityRole="radio"
                accessibilityState={{ checked }}
                accessibilityLabel={listed.name}
                style={[styles.mintOption, checked && styles.mintSelected]}
                onPress={() => {
                  setAddressError(undefined)
                  setChoice({ kind: "listed", url: listed.url })
                }}
                testID={`setup-mint-option-${listed.name}`}
              >
                <Text type="p1">{listed.name}</Text>
                <Text type="p1" bold>
                  {checked ? "✓" : ""}
                </Text>
              </TouchableOpacity>
              {!holder31 && (
                <TillNote url={listed.url} testID={`setup-mint-till-${listed.name}`} />
              )}
              {checked && !sameMint(listed.url, CASHU_MINT_URL) && (
                <Text
                  type="caption"
                  style={styles.caveat}
                  testID="setup-mint-choice-notice"
                >
                  {LL.FlashcardV2.setUpMintNotice({
                    mint: isolatedMintName(listed.url),
                  })}
                </Text>
              )}
            </View>
          )
        })}
        <TouchableOpacity
          accessibilityRole="radio"
          accessibilityState={{ checked: choice.kind === "other" }}
          style={[styles.mintOption, choice.kind === "other" && styles.mintSelected]}
          onPress={() => setChoice({ kind: "other" })}
          testID="setup-mint-option-other"
        >
          <Text type="p1">{LL.FlashcardV2.setUpMintOther()}</Text>
          <Text type="p1" bold>
            {choice.kind === "other" ? "✓" : ""}
          </Text>
        </TouchableOpacity>
      </View>
      {choice.kind === "other" && (
        <>
          <TextInput
            value={address}
            onChangeText={(text) => {
              setAddress(text)
              setAddressError(undefined)
            }}
            onBlur={() => setAddressError(addressProblem())}
            autoCorrect={false}
            autoCapitalize="none"
            autoComplete="off"
            keyboardType="url"
            accessibilityLabel={LL.FlashcardV2.setUpMintPlaceholder()}
            style={[styles.address, { color: colors.black }]}
            testID="setup-mint-address"
          />
          <Text type="caption">{LL.FlashcardV2.setUpMintPlaceholder()}</Text>
          {addressCheck.ok && mintCaveats(addressCheck.url, "setup-mint-address")}
        </>
      )}
      <View
        style={styles.status}
        testID="setup-mint-status"
        accessibilityLiveRegion="polite"
      >
        {addressError && (
          <Text type="p2" style={styles.error} testID="setup-mint-error">
            {addressError}
          </Text>
        )}
      </View>
      <PrimaryBtn
        label={LL.FlashcardV2.next()}
        loading={checking}
        disabled={checking || (choice.kind === "other" && !addressCheck.ok)}
        onPress={mintNext}
        testID="setup-mint-next"
      />
      {/* Back changes nothing: the mint stays what it was. */}
      <PrimaryBtn
        type="outline"
        label={LL.common.back()}
        disabled={checking}
        onPress={onBack}
        testID="setup-mint-back"
      />
    </>
  )
}

/**
 * Setup's limits step (ENG-827): the owner's limits setup writes after
 * SET_OWNER, opened at the ones chosen so far. Continue takes whole numbers
 * and a budget of 1 to 30 (`limitsFromFields`), else says so inline; Back
 * changes nothing.
 */
const SetupLimitsStep: React.FC<{
  limits: CardLimits
  onContinue: (limits: CardLimits) => void
  onBack: () => void
}> = ({ limits, onContinue, onBack }) => {
  const styles = useStyles()
  const { LL } = useI18nContext()
  const [day, setDay] = useState(String(limits.day))
  const [payment, setPayment] = useState(String(limits.payment))
  const [allowance, setAllowance] = useState(String(limits.allowance))
  const [rollBudget, setRollBudget] = useState(String(limits.rollBudget))
  const [error, setError] = useState<string>()
  useEffect(() => {
    if (error && Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(error)
  }, [error])

  /** A field's typed text, digits only; typing clears the error. */
  const change = (set: (text: string) => void) => (text: string) => {
    setError(undefined)
    set(text.replace(/[^0-9]/g, ""))
  }
  const next = () => {
    const chosen = limitsFromFields({ day, payment, allowance, rollBudget })
    if (!chosen) {
      setError(LL.FlashcardV2.limitsInvalid())
      return
    }
    onContinue(chosen)
  }

  return (
    <>
      <Text type="h02" accessibilityRole="header" testID="setup-limits-title">
        {LL.FlashcardV2.limitsTitle()}
      </Text>
      <Text type="p2">{LL.FlashcardV2.limitsIntro()}</Text>
      <LimitField
        label={LL.FlashcardV2.limitsDaily()}
        note={LL.FlashcardV2.limitsDailyNote()}
        value={day}
        onChange={change(setDay)}
        editable
        testID="setup-limits-day"
      />
      <LimitField
        label={LL.FlashcardV2.limitsPayment()}
        note={LL.FlashcardV2.limitsPaymentNote()}
        value={payment}
        onChange={change(setPayment)}
        editable
        testID="setup-limits-payment"
      />
      <LimitField
        label={LL.FlashcardV2.limitsAllowance()}
        note={LL.FlashcardV2.limitsAllowanceNote()}
        value={allowance}
        onChange={change(setAllowance)}
        editable
        testID="setup-limits-allowance"
      />
      <LimitField
        label={LL.FlashcardV2.limitsRollBudget()}
        note={LL.FlashcardV2.limitsRollBudgetNote()}
        value={rollBudget}
        onChange={change(setRollBudget)}
        editable
        testID="setup-limits-roll-budget"
      />
      <View
        style={styles.status}
        testID="setup-limits-status"
        accessibilityLiveRegion="polite"
      >
        {error && (
          <Text type="p2" style={styles.error} testID="setup-limits-error">
            {error}
          </Text>
        )}
      </View>
      <PrimaryBtn
        label={LL.FlashcardV2.next()}
        onPress={next}
        testID="setup-limits-next"
      />
      {/* Back changes nothing: the limits stay what they were. */}
      <PrimaryBtn
        type="outline"
        label={LL.common.back()}
        onPress={onBack}
        testID="setup-limits-back"
      />
    </>
  )
}

/** What a card setup refuses is told, by why (ENG-825). */
const notOpenMessage = (reason: CardNotOpenReason, LL: LLType, mint?: string): string => {
  switch (reason) {
    case "owned":
      return LL.FlashcardV2.setUpAlreadyOwned()
    case "in-use":
      return LL.FlashcardV2.setUpInUse()
    case "used":
      return LL.FlashcardV2.setUpUsed()
    case "locked":
      return LL.FlashcardV2.setUpLocked()
    case "limits-set":
      return LL.FlashcardV2.setUpLimitsSet()
    case "pin-set":
      return LL.FlashcardV2.setUpPinSet()
    case "other-mint":
      return LL.FlashcardV2.setUpOtherMint({ mint: isolatedMintName(mint ?? "") })
    case "unreadable":
      return LL.FlashcardV2.setUpUnreadable()
  }
}

/**
 * The PIN step: a new PIN, its confirmation, or (`resume`, ENG-826) the PIN
 * this sequence already set, with the tries the card has left and, when
 * `onUnknown` is given, an exit that sends nothing (ENG-829).
 */
const SetupPinStep = ({
  step,
  holder31,
  pinOnly,
  intro,
  tries,
  entry,
  setEntry,
  onDigit,
  onNext,
  onUnknown,
  errorLine,
}: {
  step: Extract<Step, { name: "pin" }>
  holder31: boolean
  /** A card with no owner: its own title and a small card above it. */
  pinOnly?: boolean
  intro?: React.ReactNode
  /** Undefined: no tries line (a card with no owner). */
  tries?: number
  entry: string
  setEntry: React.Dispatch<React.SetStateAction<string>>
  onDigit: (d: string) => void
  onNext: () => void
  onUnknown?: () => void
  errorLine: React.ReactNode
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  // Measured: the column, and the blocks above and below the pad. The keys
  // and a PIN-only step's card take what is left (setupPinFit), so Next is on
  // screen down to a 667-pt phone; a column that still overflows scrolls.
  const [available, setAvailable] = useState(0)
  const [texts, setTexts] = useState(0)
  const [buttons, setButtons] = useState(0)
  const gap = holder31 ? sg.space.xs : sg.space.xl
  const fit = setupPinFit({
    available,
    texts,
    buttons,
    gap,
    withStage: Boolean(pinOnly),
    sg,
  })
  return (
    <View
      style={styles.fill}
      onLayout={(event) => setAvailable(event.nativeEvent.layout.height)}
    >
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[styles.pinColumn, { gap }]}
        alwaysBounceVertical={false}
        testID="setup-pin-column"
      >
        {pinOnly && (
          <View style={styles.pinStage}>
            <CardStage
              scale={0.6}
              maxHeight={fit.stageHeight}
              accessibilityLabel={LL.FlashcardV2.setUpTitle()}
              testID="setup-stage"
            />
          </View>
        )}
        <View
          style={{ gap }}
          onLayout={(event) => setTexts(event.nativeEvent.layout.height)}
        >
          <Text
            type="h02"
            style={holder31 && styles.center}
            testID="pin-step-title"
            accessibilityRole="header"
          >
            {step.resume
              ? LL.FlashcardV2.setUpResumePin()
              : pinOnly
              ? step.confirm
                ? LL.FlashcardV2.setupPinAgain()
                : LL.FlashcardV2.setupPinTitle()
              : step.confirm
              ? LL.FlashcardV2.confirmPin()
              : LL.FlashcardV2.newPin()}
          </Text>
          {step.resume && tries !== undefined && (
            <Text type="p2" testID="setup-pin-tries">
              {LL.FlashcardV2.setUpResumePinTries({ tries })}
            </Text>
          )}
          <Text type="caption" style={holder31 && styles.center}>
            {LL.FlashcardV2.pinLength()}
          </Text>
          {intro}
          <PinDots count={entry.length} focused testID="pin-entry" />
          {errorLine}
        </View>
        <PinPad
          onDigit={onDigit}
          onBackspace={() => setEntry((e) => e.slice(0, -1))}
          onClear={() => setEntry("")}
          keyHeight={fit.keyHeight}
        />
        <View
          style={{ gap }}
          onLayout={(event) => setButtons(event.nativeEvent.layout.height)}
        >
          <PillButton
            variant="primary"
            icon="arrowRight"
            label={
              holder31 && step.confirm
                ? LL.FlashcardV2.holderConfirmHold()
                : LL.FlashcardV2.next()
            }
            disabled={!isValidCardPin(entry)}
            onPress={onNext}
            testID="pin-next"
          />
          {onUnknown && (
            <PrimaryBtn
              type="outline"
              label={LL.FlashcardV2.setUpPinUnknownLink()}
              onPress={onUnknown}
              testID="setup-pin-unknown"
            />
          )}
        </View>
      </ScrollView>
    </View>
  )
}

/** What a failed setup tap tells the holder, and what the screen does next. */
export type SetUpFailure = {
  message: string
  final?: boolean
  retryPin?: boolean
  /** With `retryPin`: the tries the card said in this tap. */
  tries?: number
  choosePin?: boolean
  unconfirmed?: boolean
  /** A PIN-only card reset and back under a new key: read it again. */
  cleared?: boolean
}

/**
 * A PIN-only setup's tap that failed (`setUpPinOnly`). A card with no owner
 * never blocks its PIN: a wrong one makes the next try wait (D195).
 */
const pinOnlyFailure = (err: unknown, LL: LLType, resetSent: boolean): SetUpFailure => {
  if (
    err instanceof PinOnlyCardClearedError ||
    (err instanceof WrongCardError && resetSent && err.blank === true)
  )
    return { message: LL.FlashcardV2.pinOnlyCleared(), final: true, cleared: true }
  if (err instanceof WrongCardError || err instanceof CardNeedsUpdateError)
    return { message: LL.FlashcardV2.wrongCard() }
  if (err instanceof SetupReadBackError)
    return { message: LL.FlashcardV2.holderReadBackMismatch(), final: true }
  if (err instanceof PersistWriteError) return { message: LL.FlashcardV2.setUpFailed() }
  if (err instanceof CardNotOpenError && err.reason !== "unreadable")
    return { message: notOpenMessage(err.reason, LL, err.mint), final: true }
  if (err instanceof CardError) {
    // The PIN's wait outlasted the tap: the same PIN, held again, goes on.
    if (err.sw === SW_KEEP_HOLDING)
      return { message: LL.FlashcardV2.holder3xKeepHolding() }
    if (triesLeft(err.sw) !== undefined)
      return { message: LL.FlashcardV2.pinOnlyWrongPin(), retryPin: true }
  }
  return { message: LL.FlashcardV2.holderInterrupted() }
}

/** What to tell the holder about a setup tap that failed, and whether to try again here. */
export const setUpFailure = (
  err: unknown,
  LL: LLType,
  {
    holder31,
    pinOnly = false,
    resetSent = false,
  }: { holder31: boolean; pinOnly?: boolean; resetSent?: boolean },
): SetUpFailure => {
  if (pinOnly) return pinOnlyFailure(err, LL, resetSent)
  if (err instanceof WrongCardError) return { message: LL.FlashcardV2.wrongCard() }
  if (holder31) {
    // This screen already recognized a 3.1 card. An older/different applet
    // at the next hold can be replaced with that card without losing setup.
    if (err instanceof CardNeedsUpdateError)
      return { message: LL.FlashcardV2.wrongCard() }
    if (err instanceof Holder31InterruptedError)
      return { message: LL.FlashcardV2.holderPinOnly(), final: true }
    if (err instanceof Holder31RecoveryKeyError)
      return { message: LL.FlashcardV2.holderNeedsWallet(), final: true }
    if (
      err instanceof SetupReadBackError ||
      (err instanceof SetupUnconfirmedError && err.limitsChangedElsewhere)
    )
      return { message: LL.FlashcardV2.holderReadBackMismatch(), final: true }
    if (err instanceof SetupUnconfirmedError)
      return { message: LL.FlashcardV2.holderInterrupted() }
    if (err instanceof CardNotOpenError && err.reason === "unreadable")
      return { message: LL.FlashcardV2.holderInterrupted() }
    if (
      !(
        err instanceof CardNotOpenError ||
        err instanceof CardNeedsUpdateError ||
        err instanceof AppletNotSelectedError
      )
    )
      return { message: LL.FlashcardV2.holderInterrupted() }
  }
  // A resumed PIN stopped before any PIN command (ENG-829).
  if (err instanceof PinResumeStop) {
    if (err.reason === "tries-changed") {
      return {
        message: LL.FlashcardV2.setUpPinTriesChanged({ tries: err.tries }),
        retryPin: true,
        tries: err.tries,
      }
    }
    return { message: LL.FlashcardV2.setUpPinNotSet(), choosePin: true }
  }
  // Set up, owned by this phone, and not all of it confirmed (ENG-827): the
  // same sequence finishes it at the next tap. Limits the card holds that
  // setup did not write are never overwritten: the holder checks Limits.
  if (err instanceof SetupUnconfirmedError) {
    // No tap finishes a card whose limits came from elsewhere: final here,
    // as the card screen says it (`setupLimitsDiffer`), with no Finish.
    if (err.limitsChangedElsewhere) {
      return { message: LL.FlashcardV2.setUpLimitsDiffer(), final: true }
    }
    return {
      message: LL.FlashcardV2.setUpUnconfirmed({ what: unconfirmedWhat(err.fields, LL) }),
      unconfirmed: true,
    }
  }
  // The card did not keep the record written to it (ENG-826): final, and
  // this phone is not its owner.
  if (err instanceof SetupReadBackError) {
    return { message: LL.FlashcardV2.setUpReadBackMismatch(), final: true }
  }
  // The record of the next write did not reach the phone's storage: that
  // write was not sent. Try again.
  if (err instanceof PersistWriteError) return { message: LL.FlashcardV2.setUpFailed() }
  if (err instanceof CardNeedsUpdateError) {
    // The applet answered, but not as one setup writes to: an older one needs
    // the card updated, a newer one needs this app updated.
    if (err.found === "older") {
      return { message: LL.FlashcardV2.setUpNeedsApplet(), final: true }
    }
    if (err.found === "newer") {
      return { message: LL.FlashcardV2.setUpNeedsAppUpdate(), final: true }
    }
    return { message: LL.FlashcardV2.needsUpdateBody(), final: true }
  }
  if (err instanceof AppletNotSelectedError)
    return { message: LL.FlashcardV2.notCashuCard() }
  if (err instanceof RelayUnsettledError)
    return { message: LL.FlashcardV2.relayPending() }
  if (err instanceof CardNotOpenError) {
    // Answers that don't add up may be a tap held badly: tap again.
    if (err.reason === "unreadable") return { message: LL.FlashcardV2.setUpUnreadable() }
    return { message: notOpenMessage(err.reason, LL, err.mint), final: true }
  }
  if (err instanceof CardError) {
    // VERIFY_PIN refused the PIN typed on a resume (ENG-826). The last wrong
    // PIN blocks it: final, as top-up says it; otherwise type it again.
    const tries = triesLeft(err.sw)
    if (tries === 0 || err.sw === SW_PIN_BLOCKED) {
      return { message: LL.FlashcardV2.cardNowBlocked(), final: true }
    }
    if (tries !== undefined) {
      return { message: LL.FlashcardV2.wrongPin({ tries }), retryPin: true, tries }
    }
    if (err.sw === SW_CARD_IN_USE)
      return { message: LL.FlashcardV2.setUpInUse(), final: true }
    if (err.sw === 0x6986) return { message: LL.FlashcardV2.cardLocked(), final: true }
    console.warn(`Cashu card refused ${err.context}: ${err.name} ${swHex(err.sw)}`)
    return { message: LL.FlashcardV2.setUpFailed() }
  }
  // An answer framed wrong: nothing was acted on. Tap again.
  if (err instanceof CardProtocolError)
    return { message: LL.FlashcardV2.setUpUnreadable() }
  // No answer: the card may hold any part of the setup. The next tap finishes
  // it, with the key this phone already saved.
  return { message: LL.FlashcardV2.setUpUncertain() }
}

const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      padding: 20,
      gap: 16,
      alignItems: "stretch",
    },
    center: {
      textAlign: "center",
    },
    compactPin: { gap: g.space.xs },
    fill: { flex: 1 },
    // At least the column's height, so a PIN-only card can take the rest.
    pinColumn: { flexGrow: 1 },
    pinStage: { flex: 1, minHeight: 0, justifyContent: "center" },
    noticeContent: {
      flexDirection: "row",
      alignItems: "center",
      gap: g.space.sm,
      padding: g.space.lg,
    },
    noticeText: {
      flex: 1,
      fontFamily: g.font.regular,
      fontSize: g.type.label.size,
      color: g.color.text,
    },
    tapStage: { alignItems: "center", gap: g.space.md },
    settingsLink: { color: g.color.accentText, fontFamily: g.font.semibold },
    status: {
      alignItems: "center",
      gap: 8,
    },
    error: {
      color: colors.error,
      textAlign: "center",
    },
    mintRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      flexWrap: "wrap",
      gap: 8,
    },
    mintRowText: {
      textAlign: "center",
    },
    // At least 44 pt to press.
    link: {
      minHeight: 44,
      minWidth: 44,
      justifyContent: "center",
      paddingHorizontal: 8,
    },
    mints: {
      gap: 8,
    },
    mintOption: {
      backgroundColor: g.list.surface.fill,
      paddingVertical: g.space.lg,
      minHeight: g.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: g.space.xl,
      borderRadius: g.list.surface.radius,
      borderWidth: 1,
      borderColor: g.list.surface.borderColor,
    },
    mintSelected: {
      backgroundColor: g.nameCard.pill.normal.fill,
      borderColor: g.color.accent,
      borderWidth: 2,
    },
    caveat: {
      fontFamily: g.font.regular,
      marginTop: 4,
      marginHorizontal: 16,
      color: g.color.textMuted,
    },
    address: {
      color: g.color.text,
      minHeight: 48,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border01,
      paddingHorizontal: 12,
      fontFamily: g.font.regular,
    },
  }
})
