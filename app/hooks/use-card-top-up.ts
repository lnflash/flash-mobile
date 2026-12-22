import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AppState } from "react-native"
import { gql } from "@apollo/client"
import { useFocusEffect } from "@react-navigation/native"
import { v4 as uuidv4 } from "uuid"

import {
  HomeAuthedDocument,
  PaymentSendResult,
  useCardTopUpInvoicePaymentSendMutation,
  useLnUsdInvoiceFeeProbeMutation,
} from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  IDEMPOTENT_SEND_INPUTS,
  isIdempotencyKeyReuseError,
  isUnsupportedIdempotencyKeyError,
} from "@app/screens/send-bitcoin-screen/payment-details/idempotency-support"
import {
  CardError,
  CashuCardInfo,
  SW_NO_OWNER,
  SW_OWNER_PROOF,
  Transceiver,
  verifyCardPin,
} from "@app/utils/cashu-card"
import { refreshTipHeader } from "@app/utils/cashu-card-headers"
import { allowLoad, ownerSigner } from "@app/utils/cashu-card-owner"
import { OwnerKey, ownerKeyFor, saveOwnerKey } from "@app/utils/cashu-card-owner-store"
import {
  cardMintUrl,
  isStaleDevMint,
  stubbedPayOutcome,
} from "@app/utils/cashu-card-bridge"
import {
  CardFreeDeps,
  PayOutcome,
  ProofState,
  ReclaimPlan,
  ReclaimResult,
  TopUpDeps,
  TopUpError,
  TopUpMint,
  TopUpRecord,
  advanceTidies,
  advanceTopUps,
  cancelTopUp,
  createMinterLoop,
  loadTopUp,
  proofStatesForLoad,
  reclaimPlan,
  reclaimSpentSlots,
  reclaimVerdicts,
  mintKey,
  flagChangedLoadKey,
  markKeyChanged,
  unfinishedTopUps,
  checkHolder3xTap,
  loadHolder3xTap,
  Holder3xCheck,
  Holder3xKeys,
} from "@app/utils/cashu-card-topup"

import { topUpMint, topUpStore } from "@app/utils/cashu-card-topup/connected"

import { useFlashcard } from "./useFlashcard"

// The top-up's own spelling of lnInvoicePaymentSend, with each error's code:
// whether a refused payment may still have left the wallet depends on WHICH
// refusal it was, and the message text alone cannot tell (see
// `readPaymentAnswer`). Its own document, so the send flow's is untouched.
gql`
  mutation cardTopUpInvoicePaymentSend($input: LnInvoicePaymentInput!) {
    lnInvoicePaymentSend(input: $input) {
      errors {
        code
        message
      }
      status
    }
  }
`

// The app's one top-up store and its client per mint (`connected.ts`),
// shared with the card context's tidy offer (ENG-702).
const store = topUpStore
export { topUpMint }
/** What the card-free steps need: the mint and the store, no wallet, no card. */
const cardFreeDeps = (mint: TopUpMint): CardFreeDeps => ({
  mint,
  store,
  now: Date.now,
})

/**
 * Every mint with card-free work in the store (ENG-787): a top-up quoted or
 * paid, a tidy signed, at whatever mint issued it, and the card mint
 * (`cardMintUrl()`) always. A store that cannot be read rejects.
 */
const mintsWithWork = async (): Promise<string[]> => {
  const [topUps, tidies] = await Promise.all([store.list(), store.tidies.list()])
  const mints = new Map<string, string>([[mintKey(cardMintUrl()), cardMintUrl()]])
  const add = (url: string) => {
    if (!mints.has(mintKey(url))) mints.set(mintKey(url), url)
  }
  topUps.forEach((record) => {
    if (record.state === "quoted" || record.state === "paid") add(record.mintUrl)
  })
  tidies.forEach((record) => {
    if (record.state === "signed") add(record.mintUrl)
  })
  return [...mints.values()]
}

/**
 * One card-free pass at every mint with work (`mintsWithWork`): its top-ups
 * minted or dropped (`advanceTopUps`), its signed tidies swapped
 * (`advanceTidies`), each in its own try, so one mint that cannot be reached
 * never holds up another. Resolves how many still wait, summed. The fund
 * list is never asked: it gates starting a top-up, never finishing one.
 * Rejects only when the store cannot be read.
 */
export const advanceEveryMint = async (): Promise<{ waiting: number }> => {
  let waiting = 0
  for (const url of await mintsWithWork()) {
    const deps = cardFreeDeps(topUpMint(url))
    try {
      waiting += (await advanceTopUps(deps)).waiting
    } catch {
      // Asked again on the next pass.
    }
    try {
      waiting += (await advanceTidies(deps)).waiting
    } catch {
      // Asked again on the next pass.
    }
  }
  return { waiting }
}

/**
 * Error codes flash's lnInvoicePaymentSend returns only for a payment refused
 * BEFORE it executed (src/graphql/public/root/mutation/ln-invoice-payment-send.ts):
 * the send guard in `authorize` (limits and a limit it cannot read,
 * TRANSACTION_RESTRICTED; the attempt budget, TOO_MANY_REQUEST; an amount,
 * key or invoice it will not take, INVALID_INPUT and INVOICE_DECODE_ERROR),
 * and IBEX refusing for balance (INSUFFICIENT_BALANCE).
 *
 * Nothing else may read as "failed", which tells the user nothing left the
 * wallet and takes a fresh key for the next attempt: the busy-lock answer to
 * a same-key request still executing must be retried under the same key
 * (src/app/payments/idempotency.ts), and IBEX's generic error (no code) can
 * come back after IBEX debited. The busy lock is ResourceAttemptsLockServiceError,
 * which flash sends as UNEXPECTED_CLIENT_ERROR, "Unexpected error occurred,
 * please try again or contact support if it persists (code:
 * ResourceAttemptsLockServiceError: Unknown error)" (src/graphql/error-map.ts,
 * the catch-all that returns UnexpectedClientError).
 */
const REFUSED_BEFORE_EXECUTION: readonly string[] = [
  "INSUFFICIENT_BALANCE",
  "TRANSACTION_RESTRICTED",
  "TOO_MANY_REQUEST",
  "INVALID_INPUT",
  "INVOICE_DECODE_ERROR",
]

type PaymentAnswer = {
  status?: PaymentSendResult | null
  errors: readonly { code?: string | null; message: string }[]
}

/** How a top-up reads the server's answer to its payment. */
const readPaymentAnswer = (answer: PaymentAnswer | null | undefined): PayOutcome => {
  if (!answer) return { kind: "unknown" }
  const { status, errors } = answer
  const message = errors[0]?.message || undefined
  // The server holds an outcome for this key under other parameters: never a
  // failure, which would take a fresh key and pay again. (Its code is the
  // generic INVALID_INPUT, so this is checked first.)
  if (isIdempotencyKeyReuseError(errors)) return { kind: "unknown", message }
  switch (status) {
    case PaymentSendResult.Success:
    case PaymentSendResult.AlreadyPaid:
      return { kind: "paid" }
    case PaymentSendResult.Pending:
      return { kind: "pending" }
    case PaymentSendResult.Failure:
      // No error attached: IBEX's own verdict that the payment ran and
      // failed (a route failure, say), which the server reports only when
      // IBEX corroborates it (src/services/ibex/payment-status.ts) and
      // caches under the key, replaying it to every retry. Nothing left the
      // wallet, and this key can never pay: definitive, even on a retry.
      if (errors.length === 0) return { kind: "failed", definitive: true }
      if (errors.every((error) => REFUSED_BEFORE_EXECUTION.includes(error.code ?? ""))) {
        return { kind: "failed", message }
      }
      return { kind: "unknown", message }
    default:
      return { kind: "unknown", message }
  }
}

/**
 * A 3.x load tap that ends with `load-key-changed` flags its record
 * (`markKeyChanged`): kept for Flash Support, no longer a top-up to finish.
 * The refusal is still the answer.
 */
const flaggingKeyChange = async <T>(
  deps: Pick<TopUpDeps, "store" | "now">,
  id: string,
  tap: () => Promise<T>,
): Promise<T> => {
  try {
    return await tap()
  } catch (err) {
    if (err instanceof TopUpError && err.reason === "load-key-changed") {
      await markKeyChanged(deps, id).catch(() => undefined)
    }
    throw err
  }
}

/**
 * The Cashu card top-up (ENG-616), wired to this app: the card's own mint
 * (`mintUrl`, `mintOfCard`, ENG-787), the Keychain store, the Cash wallet
 * paying the mint's invoice under an idempotency key, and the card through
 * `runCardOperation`.
 */
export const useCardTopUp = (
  mintUrl: string,
  /**
   * `onWait`: told each time a 3.x card says to keep holding it during a
   * tap (a PIN try that waits), for the screen to say so.
   */
  {
    onWait,
    wallets,
  }: {
    onWait?: () => void
    /** The signed-in account's wallets; undefined until they are read. */
    wallets?: readonly { id: string }[]
  } = {},
) => {
  const ownWallets = useRef(wallets)
  ownWallets.current = wallets
  const { LL } = useI18nContext()
  const { runCardOperation } = useFlashcard()
  const [payInvoice] = useCardTopUpInvoicePaymentSendMutation({
    refetchQueries: [HomeAuthedDocument],
  })
  const [lnUsdInvoiceFeeProbe] = useLnUsdInvoiceFeeProbeMutation()

  const deps: TopUpDeps = useMemo(() => {
    // The mint these deps quote, pay and mint at, fixed for the screen's
    // life. The engine pays only a record bound to it (`ofThisMint`), so
    // `pay` judges the dev stub against it, never the bridge's mint of the
    // moment: a dev link arriving after the screen mounted cannot pair the
    // stub with a production quote, nor turn a dev quote into a real payment.
    const mint = topUpMint(mintUrl)
    return {
      ...cardFreeDeps(mint),
      newId: uuidv4,
      pay: async ({ walletId, paymentRequest, idempotencyKey }): Promise<PayOutcome> => {
        // Development builds only, against a dev mint that is never the
        // production one (ENG-634): a FakeWallet mint marks its own quote
        // paid, so nothing is sent. Undefined in a release build.
        const stub = stubbedPayOutcome(mint.url)
        if (stub) return stub
        // A dev mint the bridge has since let go of: its invoice is never
        // paid from the Cash wallet. Refused before anything is sent, so
        // nothing left the wallet. Never true for the production mint.
        if (isStaleDevMint(mint.url)) {
          return {
            kind: "failed",
            message: "the card bridge no longer points at this top-up's dev mint",
          }
        }
        // A top-up outlives a sign-out, and names the wallet of the account that
        // started it. Asked for by another account the server refuses it and
        // locks that account at once, so it is never sent.
        if (!ownWallets.current?.some(({ id }) => id === walletId)) {
          return {
            kind: "failed",
            message: "this top-up's wallet is not one of the signed-in account's",
          }
        }
        let answer
        try {
          // Always with the key, never the send flow's keyless fallback: a
          // top-up whose dispatch went out without a key could not be
          // retried safely, and the mint's quote would be the only way to
          // learn whether it landed.
          const { data } = await payInvoice({
            variables: {
              input: {
                walletId,
                paymentRequest,
                memo: LL.FlashcardV2.topUpMemo(),
                idempotencyKey,
              },
            },
          })
          answer = data?.lnInvoicePaymentSend
        } catch (err) {
          // A server without the key field refuses the whole input while
          // coercing it, before anything executes: a refusal of THIS
          // dispatch. (The engine reads a refused retry as unknown.)
          if (isUnsupportedIdempotencyKeyError(err, IDEMPOTENT_SEND_INPUTS.lnInvoice)) {
            return {
              kind: "failed",
              message: err instanceof Error ? err.message : undefined,
            }
          }
          throw err
        }
        return readPaymentAnswer(answer)
      },
    }
  }, [payInvoice, LL, mintUrl])

  /** The Cash wallet's fee to pay the top-up's invoice, in cents; undefined if it cannot be probed. */
  const feeFor = async (record: TopUpRecord): Promise<number | undefined> => {
    try {
      const { data } = await lnUsdInvoiceFeeProbe({
        variables: {
          input: {
            walletId: record.payment.walletId,
            paymentRequest: record.quote.request,
          },
        },
      })
      const probe = data?.lnUsdInvoiceFeeProbe
      if (!probe || probe.errors.length > 0 || typeof probe.amount !== "number")
        return undefined
      return probe.amount
    } catch {
      return undefined
    }
  }

  /** One tap: VERIFY_PIN, so a wrong PIN is found before anything is paid. */
  const checkPin = (card: Pick<CashuCardInfo, "pubkey" | "sealed">, pin: string) =>
    runCardOperation(
      (transceive) =>
        verifyCardPin(transceive, pin, { sealed: card.sealed, cardPubkey: card.pubkey }),
      card.pubkey,
      // Before anything is paid: a card whose last payment cannot be settled
      // takes no top-up (ENG-820).
      { changesSlots: true },
    )

  /**
   * The mint's NUT-07 word on the card's spent slots, as the last read found
   * them, or undefined when the mint could not be asked. Never fatal: a load
   * without verdicts frees no slot and goes on with the empty ones.
   */
  const verdictsFor = async (
    card: Pick<CashuCardInfo, "pubkey" | "spentSlots">,
    /** A 3.x card's spent pieces lock to its load key: the record's (`pieceKey`). */
    lock?: Pick<TopUpRecord, "generation" | "loadKey">,
  ): Promise<ReadonlyMap<string, ProofState> | undefined> => {
    if (!card.spentSlots?.length) return new Map()
    const verdicts = lock
      ? reclaimVerdicts(deps, card.pubkey, card.spentSlots, lock)
      : reclaimVerdicts(deps, card.pubkey, card.spentSlots)
    return verdicts.catch(() => undefined)
  }

  /** Asked of the mint before a 3.x tap; the card is never touched without it. */
  const beforeTap = async <T>(what: string, ask: () => Promise<T>): Promise<T> => {
    try {
      return await ask()
    } catch (err) {
      if (err instanceof TopUpError) throw err
      throw new TopUpError(
        "mint-unreachable",
        `the mint could not be asked ${what}: ${
          err instanceof Error ? err.message : err
        }`,
      )
    }
  }

  /**
   * A 3.1 or 3.2 card's check tap (generation 3), before anything is quoted
   * or paid: the sealed PIN, the load key, and the room for the mint's active
   * sat keyset (asked of the mint first). Hand the answer to `prepareTopUp`
   * as `holder3x: { loadKey, dailyLimit, loadsLeft }` and `card.empty`.
   * Nothing is written to the card.
   */
  const checkCard3 = async (
    card: Pick<CashuCardInfo, "pubkey" | "hasOwner">,
    pin: string,
    /** This phone's PIN-only set-up's load key (`pinOnlySetUpLoadKey`). */
    setUpLoadKey?: string,
  ): Promise<Holder3xCheck> => {
    const keyset = await beforeTap("for its sat keyset", () =>
      deps.mint.activeKeyset("sat"),
    )
    let loadKey: string | undefined
    try {
      return await runCardOperation(
        (transceive, _report, tap) =>
          checkHolder3xTap(transceive, {
            pin,
            pubkey: tap.pubkey,
            hasOwner: card.hasOwner,
            keysetId: keyset.id,
            setUpLoadKey,
            onWait,
            onLoadKey: (key) => {
              loadKey = key
            },
          }),
        card.pubkey,
        { holder3x: true },
      )
    } finally {
      // A top-up paid here (or on its way) for this card's old load key, not
      // yet minted: flagged, so the mint signs it to this phone, never to a
      // key the card no longer holds. Read whether the check went on or not.
      if (loadKey) {
        try {
          if ((await flagChangedLoadKey(deps, card.pubkey, loadKey)) > 0) {
            nudgeTopUpMinter()
          }
        } catch {
          // Unsaved, the check's own answer stands; the next tap flags again.
        }
      }
    }
  }

  /**
   * A generation-3 record's load tap (`loadHolder3xTap`): the PIN is always
   * needed (on 3.x the owner's grant opens no load). Opened only on the
   * record's own card (`runCardOperation`'s key check, before any PIN).
   */
  const load3 = async (
    record: TopUpRecord,
    card: Pick<CashuCardInfo, "pubkey" | "maxSlots" | "spentSlots" | "hasOwner">,
    pin?: string,
  ): Promise<{ record: TopUpRecord; reclaim: ReclaimResult }> => {
    if (!pin) {
      throw new TopUpError("not-owner", "a 3.x eCash Card takes a top-up under its PIN")
    }
    const mintStates = await beforeTap("about the top-up's proofs", () =>
      proofStatesForLoad(deps, record.id),
    )
    const keys: Holder3xKeys = await beforeTap("for the top-up's keyset", () =>
      deps.mint.keyset(record.keysetId),
    )
    // The newest tip, asked for before the tap and never in it: a card with no
    // owner is refreshed after its load with it. `refreshTipHeader` never
    // rejects; when no source answers it gives the header kept before, if any.
    const header = card.hasOwner ? undefined : (await refreshTipHeader())?.bytes
    const verdicts = await verdictsFor(card, record)
    return flaggingKeyChange(deps, record.id, () =>
      runCardOperation(
        (transceive, _report, tap) =>
          loadHolder3xTap(deps, transceive, {
            record,
            tap,
            pin,
            hasOwner: card.hasOwner,
            maxSlots: card.maxSlots,
            keys,
            mintStates,
            verdicts,
            // A card with no owner is refreshed after its load (its rolls back).
            header,
            onWait,
          }),
        record.cardPubkey,
        { holder3x: true },
      ),
    )
  }

  /**
   * What the load tap's reclaim will do with the card's spent slots, for the
   * amount step to count as room (ENG-631): asks the mint now, off the card.
   */
  const reclaimPlanFor = async (
    card: Pick<CashuCardInfo, "pubkey" | "spentSlots">,
  ): Promise<ReclaimPlan> =>
    reclaimPlan(card.spentSlots ?? [], await verdictsFor(card), {
      mintUrl: deps.mint.url,
      cardPubkey: card.pubkey,
    })

  /**
   * Opens the tap for loading, the way this card and phone allow (spec/APDU.md,
   * LOAD_PROOF): the owner's grant (ALLOW_LOAD) when this phone holds a key
   * for the card, else the PIN, else nothing on a card with no PIN. A grant
   * the card refuses (6A91: not this phone's card; 6A90: no owner) falls back
   * to the PIN. Without a PIN to fall back to, a card with one refuses here,
   * before any load APDU (`not-owner`): the screen asks for the PIN and taps
   * again. The grant is per tap, so it is asked for in the tap that loads.
   * A seed-derived key the card took is saved for next time.
   */
  const openForLoading = async (
    transceive: Transceiver,
    card: Pick<CashuCardInfo, "pubkey" | "pinState" | "sealed">,
    { pin, owner }: { pin?: string; owner?: OwnerKey },
  ) => {
    if (owner) {
      try {
        await allowLoad(transceive, ownerSigner(owner.privateKey))
        await saveOwnerKey(card.pubkey, owner).catch(() => undefined)
        return
      } catch (err) {
        const refused =
          err instanceof CardError &&
          (err.sw === SW_OWNER_PROOF || err.sw === SW_NO_OWNER)
        if (!refused) throw err
      }
    }
    if (pin) {
      await verifyCardPin(transceive, pin, {
        sealed: card.sealed,
        cardPubkey: card.pubkey,
      })
      return
    }
    if (card.pinState !== "unset") {
      throw new TopUpError(
        "not-owner",
        "the card wants its PIN: this phone is not its owner",
      )
    }
  }

  /**
   * One tap: the owner's grant, or VERIFY_PIN (`openForLoading`), then the
   * reclaim of the card's settled spent slots (`reclaimSpentSlots`), then the
   * load, in the same session. Everything the mint is asked is asked before
   * the tap, and the owner key is found before it too (a seed's derivation
   * takes a moment), so the card session never waits: a resumed load's word
   * on each of its proofs, which it cannot do without (`mint-unreachable`,
   * nothing touches the card), and the verdicts on the spent slots, which it
   * can (no slot is freed, and the refusal says how many are still settling).
   * The reclaim's read of the card is handed to the load when it still holds
   * (`inventory`, nothing cleared), so no slot is read twice in the tap.
   * A load the engine refuses carries what the reclaim found (`reclaim`).
   * Nothing in the tap is retried: a load APDU goes out once.
   */
  const load = async (
    record: TopUpRecord,
    card: Pick<
      CashuCardInfo,
      "pubkey" | "maxSlots" | "spentSlots" | "pinState" | "sealed" | "hasOwner"
    >,
    pin?: string,
  ): Promise<{ record: TopUpRecord; reclaim: ReclaimResult }> => {
    // A 3.x card's top-up has its own tap (`load3`); a 2.x record is as before.
    if (record.generation === 3) return load3(record, card, pin)
    let mintStates: Awaited<ReturnType<typeof proofStatesForLoad>>
    try {
      mintStates = await proofStatesForLoad(deps, record.id)
    } catch (err) {
      // The engine's own refusals (a top-up no longer saved) keep their reason.
      if (err instanceof TopUpError) throw err
      throw new TopUpError(
        "mint-unreachable",
        `the mint could not be asked about the top-up's proofs: ${
          err instanceof Error ? err.message : err
        }`,
      )
    }
    const verdicts = await verdictsFor(card)
    const owner = card.hasOwner
      ? await ownerKeyFor(card.pubkey).catch(() => undefined)
      : undefined
    return runCardOperation(
      async (transceive) => {
        await openForLoading(transceive, card, { pin, owner })
        const reclaim = await reclaimSpentSlots(transceive, {
          maxSlots: card.maxSlots,
          cardPubkey: record.cardPubkey,
          mintUrl: record.mintUrl,
          verdicts,
        })
        try {
          const loaded = await loadTopUp(deps, {
            id: record.id,
            transceive,
            card,
            mintStates,
            // The reclaim's read of the card, when it still holds (no
            // CLEAR_SPENT went out): the load reads nothing twice.
            inventory: reclaim.inventory,
          })
          return { record: loaded, reclaim }
        } catch (err) {
          // The engine's own error, so its stack still points at the check
          // that refused; the reclaim rides along for the `slots` message.
          if (err instanceof TopUpError) err.reclaim = reclaim
          throw err
        }
      },
      record.cardPubkey,
      { changesSlots: true },
    )
  }

  return { deps, feeFor, checkPin, checkCard3, load, reclaimPlanFor }
}

/**
 * The card's top-ups still waiting for a payment, a mint or a tap, re-read
 * each time the screen is focused: at once, then again once the mint has had
 * its say (`advanceTopUps` mints what landed and drops what never can). A
 * store that cannot be read shows none here and writes nothing.
 *
 * `dismiss` drops one whose quote the mint still holds unpaid well after it
 * expired; it refuses anything that may still be paid. A refused dismiss
 * reads the top-ups again, the same way (one the mint holds as paid is saved
 * as paid by then, and gets minted), and still rejects, so the screen can
 * say why it stays.
 */
export const useUnfinishedTopUps = (cardPubkey: string | undefined) => {
  const [records, setRecords] = useState<TopUpRecord[]>([])
  const recordsRef = useRef(records)
  recordsRef.current = records
  // The focused screen's read-again; none while it is not focused.
  const refresh = useRef<(() => Promise<unknown>) | undefined>(undefined)
  useFocusEffect(
    useCallback(() => {
      if (!cardPubkey) return undefined
      let live = true
      const list = () =>
        unfinishedTopUps({ store }, cardPubkey)
          .then((found) => live && setRecords(found))
          .catch(() => live && setRecords([]))
      const readAgain = () =>
        list()
          // Every mint with work: the card's top-ups are at its own (ENG-787).
          .then(() => advanceEveryMint())
          .then(list, () => undefined)
      refresh.current = readAgain
      readAgain()
      return () => {
        live = false
        refresh.current = undefined
      }
    }, [cardPubkey]),
  )
  const dismiss = useCallback(async (id: string) => {
    try {
      // Through the mint that issued it, which alone can say it was not paid.
      const mintUrl =
        recordsRef.current.find((record) => record.id === id)?.mintUrl ?? cardMintUrl()
      await cancelTopUp(cardFreeDeps(topUpMint(mintUrl)), id)
    } catch (err) {
      refresh.current?.()
      throw err
    }
    setRecords((current) => current.filter((record) => record.id !== id))
  }, [])
  return { records, dismiss }
}

/** How often, in the foreground, the mint is asked about a payment on its way. */
export const TOP_UP_POLL_MS = 15_000

let nudgeMinter: (() => void) | undefined

/** Ask the mint about every saved top-up now: a payment just went out. */
export const nudgeTopUpMinter = () => nudgeMinter?.()

/**
 * Mounted once, for the whole app (app.tsx). Mints a paid top-up without the
 * card, and drops quotes nobody can pay any more, at launch, on each return
 * to the foreground, on a nudge, and every `TOP_UP_POLL_MS` while a payment
 * may still land (`createMinterLoop`). Nutshell refuses to mint a paid quote
 * once its expiry has passed, so this cannot wait for the user to come back
 * to the top-up with the card.
 */
export const useTopUpMinter = () => {
  useEffect(() => {
    const loop = createMinterLoop({
      // A card tidy the card signed is swapped without the card too (ENG-702),
      // and each one still signed keeps the loop asking, as a top-up does.
      // One pass per mint with work (ENG-787): a card at Minibits is
      // minted at Minibits, and a mint that is down holds up no other.
      run: advanceEveryMint,
      pollMs: TOP_UP_POLL_MS,
      isActive: () => AppState.currentState === "active",
    })
    nudgeMinter = loop.nudge
    loop.nudge()
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") loop.nudge()
      else loop.pause()
    })
    return () => {
      subscription.remove()
      loop.stop()
      nudgeMinter = undefined
    }
  }, [])
}
