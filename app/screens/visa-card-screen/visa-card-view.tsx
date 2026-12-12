import React, { useEffect, useRef, useState } from "react"
import {
  LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native"
import Animated, { FadeIn, FadeOut } from "react-native-reanimated"

import {
  ActivityCard,
  PillButton,
  RoundButton,
  SgIcon,
  Surface,
} from "@app/components/style-guide"
import type { Key } from "@app/components/amount-input-screen/number-pad-reducer"
import type { VirtualCardTermsKind } from "@app/graphql/generated"
import type { VisaCardLoadAttempt } from "@app/hooks/use-visa-card"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import type { TranslationFunctions } from "@app/i18n/i18n-types"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { RevealRing } from "./card-reveal"
import { LoadRegion, loadFit, useLoadMode } from "./load-mode"
import { VisaCardArt } from "./visa-card-art"
import {
  CountingBalance,
  LoadRow,
  PurchaseRow,
  Snowflake,
  StatusPill,
  SymbolDisc,
  TestTool,
  TestTray,
  haptic,
} from "./visa-card-parts"
import {
  recentActivity,
  toVisaCardPurchase,
  type VisaCardRecentPurchase,
  type VisaCardRecentPurchaseStatus,
  type VisaCardView as VisaCardViewModel,
  type VisaCardViewState,
} from "./view-model"

type Props = {
  view: VisaCardViewModel
  busy: boolean
  onStart: (name: string, termsVersion?: string) => void
  onOpenTerms: (url: string) => void
  onVerify: () => void
  onIssue: () => void
  onReveal: () => void
  /** The one-time link that draws the number on the card face while it shows. */
  revealUrl?: string
  /** The gallery's look of a shown number: placeholder dots, no link, no digits. */
  revealPreview?: boolean
  /** The number has been asked for and its link is not here yet. */
  revealPending?: boolean
  onHideNumber?: () => void
  onRevealFail?: () => void
  onFreeze: (frozen: boolean) => void
  onAddTestMoney: () => void
  onTestPurchase: () => void
  onSupport: () => void
  /** Opens the card's whole purchase history. */
  onSeeAll?: () => void
  /** Moves dollars from Cash onto the card: one call per confirm tap. */
  onLoad?: (amountCents: number) => Promise<VisaCardLoadAttempt>
  /** The amount a held load key was made for, until an outcome is seen. */
  loadHeldCents?: number
  /** A load call is out. */
  loadSending?: boolean
  /**
   * The gallery's scripted look of load mode, with no server behind it: the
   * mode opens on mount, types these keys, and confirms if `sending` is set.
   */
  loadPreview?: {
    keys: ReadonlyArray<Key>
    sending?: boolean
  }
}

/** A name is ready once it has a first and a last word. */
const hasTwoWords = (name: string): boolean =>
  name.trim().split(/\s+/).filter(Boolean).length >= 2

/** The testID of a served terms document, from its kind. */
const termsTestId = (kind: VirtualCardTermsKind): string =>
  `visa-card-terms-${kind.toLowerCase().replace(/_/g, "-")}`

const noop = () => undefined
const noLoad = async (): Promise<VisaCardLoadAttempt> => ({ kind: "network" })

/** The word under a purchase: its state, or Refund for money back. */
export const purchaseSubtitle = (
  purchase: VisaCardRecentPurchase,
  LL: TranslationFunctions,
): string => {
  if (purchase.status === "pending") return LL.VisaCard.pending()
  if (purchase.status === "declined") return LL.VisaCard.declined()
  if (purchase.credit) return LL.VisaCard.refund()
  return ""
}

/** The dollars and cents a drawn amount holds; anything else is zero. */
const centsOfAmount = (amount: string): number => {
  const match = /^(-?)\$(\d+)\.(\d{2})$/.exec(amount)
  if (!match) return 0
  const cents = Number(match[2]) * 100 + Number(match[3])
  return match[1] ? -cents : cents
}

type ServerPurchaseStatus = VisaCardViewState["purchases"][number]["status"]

const serverStatus = (status: VisaCardRecentPurchaseStatus): ServerPurchaseStatus => {
  if (status === "pending") return "PENDING"
  if (status === "done") return "SETTLED"
  return "DECLINED"
}

/**
 * The view's recent purchases in the activity list's form. The view keeps them
 * newest first but without times, so each one sits a step further back than
 * the one before it, and a load of this card comes before them: a load that
 * has just landed is the row the person must not miss.
 */
const recentPurchases = (
  recent: ReadonlyArray<VisaCardRecentPurchase>,
): VisaCardViewState["purchases"] =>
  recent.map((purchase, index) => ({
    id: purchase.id,
    merchant: purchase.merchant,
    amountCents: centsOfAmount(purchase.amount),
    isCredit: purchase.credit,
    createdAt: -(index + 1),
    status: serverStatus(purchase.status),
  }))

/**
 * The purchase card always keeps room for this many rows, so a row that comes
 * or goes slides into space that was already there and nothing above it moves.
 */
export const RECENT_ROWS = 3

/**
 * One phone screen of the Visa card, drawn from the view model alone. The card
 * is the one hero object; every state sets what it has to say right under it,
 * with its button beside the words, and nothing scrolls. Controls are symbols
 * with names for screen readers, and words come from the translation bundle.
 */
export const VisaCardView: React.FC<Props> = ({
  view,
  busy,
  onStart,
  onOpenTerms,
  onVerify,
  onIssue,
  onReveal,
  revealUrl,
  revealPreview,
  revealPending,
  onHideNumber = noop,
  onRevealFail = noop,
  onFreeze,
  onAddTestMoney,
  onTestPurchase,
  onSupport,
  onSeeAll = noop,
  onLoad = noLoad,
  loadHeldCents,
  loadSending = false,
  loadPreview,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const reduceMotion = useReduceMotion()
  const still = reduceMotion === true
  const [name, setName] = useState("")
  const [accepted, setAccepted] = useState(false)
  const loadMode = useLoadMode({
    view,
    busy,
    still,
    onLoad,
    heldCents: loadHeldCents,
    outstanding: loadSending,
  })
  // The card view's own box, so load mode can fit a short screen.
  const [box, setBox] = useState<{ width: number; height: number }>()
  const onBox = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout
    setBox((now) =>
      now && now.width === width && now.height === height ? now : { width, height },
    )
  }

  // The gallery's scripted load: open the mode and type the amount once.
  const previewKeys = loadPreview?.keys
  const previewSending = loadPreview?.sending === true
  const previewConfirmed = useRef(false)
  useEffect(() => {
    previewConfirmed.current = false
    if (!previewKeys) return
    loadMode.enter()
    previewKeys.forEach((key) => loadMode.press(key))
    // The script runs once per entry; the mode's callbacks are fresh each draw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKeys])
  // With the amount typed, the script's confirm goes out and is never answered.
  useEffect(() => {
    if (!previewSending || previewConfirmed.current) return
    if (!loadMode.open || !loadMode.canConfirm) return
    previewConfirmed.current = true
    loadMode.confirm().catch(() => undefined)
  }, [previewSending, loadMode])

  // The card that was being made has just arrived: it lands with a tap of success.
  const lastScreen = useRef(view.screen)
  const madeNow = useRef(false)
  if (lastScreen.current !== view.screen) {
    madeNow.current = lastScreen.current === "making" && view.screen === "card"
    lastScreen.current = view.screen
  }

  const canStart = hasTwoWords(name) && accepted
  const termLabels: Record<VirtualCardTermsKind, string> = {
    USER_TERMS: LL.VisaCard.termsUserTerms(),
    E_SIGN: LL.VisaCard.termsESign(),
    PRIVACY: LL.VisaCard.termsPrivacy(),
    OTHER: LL.VisaCard.termsOther(),
  }
  const subtitleFor = (purchase: VisaCardRecentPurchase): string =>
    purchaseSubtitle(purchase, LL)
  const stage = [styles.root, { gap: sg.space.xxl, paddingTop: sg.space.sm }]
  // A quiet footnote under the card, only where the sandbox's test tools are on.
  // Load mode on a short screen folds the line away. It stays mounted, so the
  // native views under the screen are the same ones in either mode.
  const footnote = (card: React.ReactNode, line = true) =>
    view.testTools ? (
      <View style={line ? { gap: sg.space.sm } : styles.unspaced}>
        {card}
        <Text
          numberOfLines={1}
          testID="visa-card-powered-by"
          accessibilityElementsHidden={line ? undefined : true}
          importantForAccessibility={line ? undefined : "no-hide-descendants"}
          style={[
            styles.centerText,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.regular,
              fontSize: sg.type.caption.size,
              lineHeight: sg.type.caption.lineHeight,
              height: sg.type.caption.lineHeight,
            },
            line ? null : styles.folded,
          ]}
        >
          {LL.VisaCard.poweredBy()}
        </Text>
      </View>
    ) : (
      card
    )
  const message = (text: string, tone: "text" | "muted") => (
    <Text
      style={[
        styles.centerText,
        {
          color: tone === "text" ? sg.color.text : sg.color.textMuted,
          fontFamily: tone === "text" ? sg.font.semibold : sg.font.medium,
          fontSize: sg.type.label.size,
        },
      ]}
    >
      {text}
    </Text>
  )

  const revealed = Boolean(revealUrl) || revealPreview === true
  // The newest purchases and loads as one list, three rows at most.
  const recentRows = recentActivity(recentPurchases(view.recent), view.loads)

  if (view.screen === "off") {
    return (
      <View style={stage}>
        <VisaCardArt frozen={false} shimmer={false} muted />
        <View style={[styles.cluster, { gap: sg.space.lg }]}>
          <SymbolDisc icon="alert" tone="plain" />
          {message(LL.VisaCard.errorUnavailable(), "muted")}
        </View>
      </View>
    )
  }

  if (view.screen === "start") {
    const tagline = (
      <Text
        style={[
          styles.centerText,
          {
            color: sg.color.textMuted,
            fontFamily: sg.font.medium,
            fontSize: sg.type.label.size,
          },
        ]}
      >
        {LL.VisaCard.tagline()}
      </Text>
    )
    if (view.ready) {
      return (
        <View style={stage}>
          {footnote(<VisaCardArt frozen={false} shimmer={false} />)}
          {tagline}
          <View style={styles.actionRow}>
            <PillButton
              variant="primary"
              label={LL.VisaCard.getCard()}
              icon="contactlessCard"
              onPress={onIssue}
              disabled={busy}
              loading={busy}
              glint
              testID="visa-card-get"
            />
          </View>
        </View>
      )
    }
    return (
      <View style={[styles.root, { gap: sg.space.xl, paddingTop: sg.space.sm }]}>
        {footnote(<VisaCardArt holder={name} frozen={false} shimmer={false} />)}
        {tagline}
        <Surface
          look={sg.list.surface}
          contentStyle={{ paddingHorizontal: sg.space.xl, paddingVertical: sg.space.xs }}
        >
          <View
            style={[styles.field, { gap: sg.space.md, minHeight: sg.size.rowHeight }]}
          >
            <SgIcon
              name="person"
              size={sg.size.icon.more}
              look={sg.nameCard.field.icon}
            />
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder={LL.VisaCard.namePlaceholder()}
              placeholderTextColor={sg.nameCard.field.placeholder}
              accessibilityLabel={LL.VisaCard.namePlaceholder()}
              autoCapitalize="words"
              autoCorrect={false}
              testID="visa-card-name"
              style={[
                styles.input,
                {
                  color: sg.color.text,
                  fontFamily: sg.font.medium,
                  fontSize: sg.type.button.size,
                },
              ]}
            />
            {hasTwoWords(name) ? (
              <SgIcon name="check" size={18} look={sg.nameCard.field.okIcon} />
            ) : null}
          </View>
          <View style={[styles.rule, { backgroundColor: sg.color.divider }]} />
          <Pressable
            onPress={() => {
              haptic("selection")
              setAccepted((value) => !value)
            }}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: accepted }}
            accessibilityLabel={LL.VisaCard.acceptTerms()}
            testID="visa-card-terms-tick"
            style={[
              styles.tickRow,
              { gap: sg.space.md, minHeight: sg.size.rowHeight, paddingTop: sg.space.sm },
            ]}
          >
            <View
              style={[
                styles.tickBox,
                accepted
                  ? { backgroundColor: sg.color.text, borderColor: sg.color.text }
                  : { borderColor: sg.color.textMuted },
              ]}
            >
              {accepted ? (
                <SgIcon
                  name="check"
                  size={15}
                  look={{ color: sg.color.page, strokeWidth: 3 }}
                />
              ) : null}
            </View>
            <Text
              style={[
                styles.tickText,
                {
                  color: sg.color.text,
                  fontFamily: sg.font.regular,
                  fontSize: sg.type.caption.size,
                  lineHeight: sg.type.caption.lineHeight,
                },
              ]}
            >
              {LL.VisaCard.acceptTerms()}
            </Text>
          </Pressable>
          <View style={[styles.links, { gap: sg.space.xs, paddingBottom: sg.space.md }]}>
            {view.termsLinks.map((link) => (
              <Pressable
                key={`${link.kind}-${link.url}`}
                onPress={() => onOpenTerms(link.url)}
                accessibilityRole="link"
                accessibilityLabel={termLabels[link.kind]}
                testID={termsTestId(link.kind)}
                hitSlop={10}
                style={[
                  styles.chip,
                  {
                    backgroundColor: sg.row.avatarFill,
                    borderColor: sg.row.avatarBorder,
                    gap: sg.space.xs,
                  },
                ]}
              >
                <SgIcon name="document" size={13} look={sg.row.glyph} />
                <Text
                  style={{
                    color: sg.color.text,
                    fontFamily: sg.font.medium,
                    fontSize: sg.type.caption.size,
                  }}
                >
                  {termLabels[link.kind]}
                </Text>
              </Pressable>
            ))}
          </View>
        </Surface>
        <View style={styles.actionRow}>
          <PillButton
            variant="primary"
            label={LL.VisaCard.getCard()}
            icon="contactlessCard"
            onPress={() => onStart(name.trim(), view.termsVersion)}
            disabled={busy || !canStart}
            loading={busy}
            glint
            testID="visa-card-get"
          />
        </View>
      </View>
    )
  }

  if (view.screen === "identity") {
    return (
      <View style={stage}>
        <VisaCardArt frozen={false} shimmer={false} />
        <View style={[styles.cluster, { gap: sg.space.xl }]}>
          <SymbolDisc icon="shield" tone="plain" />
          <View style={styles.actionRow}>
            <PillButton
              variant="primary"
              label={LL.VisaCard.verifyIdentity()}
              icon="shield"
              onPress={onVerify}
              disabled={busy}
              loading={busy}
              glint
              testID="visa-card-verify"
            />
          </View>
        </View>
      </View>
    )
  }

  if (view.screen === "checking") {
    return (
      <View style={stage}>
        <VisaCardArt frozen={false} shimmer={true} />
        <StatusPill text={LL.VisaCard.checking()} />
      </View>
    )
  }

  if (view.screen === "rejected") {
    return (
      <View style={stage}>
        <VisaCardArt frozen={false} shimmer={false} muted />
        <View style={[styles.cluster, { gap: sg.space.lg }]}>
          <SymbolDisc icon="alert" tone="danger" />
          {message(LL.VisaCard.rejected(), "text")}
          <View style={styles.actionRow}>
            <PillButton
              variant="secondary"
              label={LL.VisaCard.support()}
              icon="chat"
              onPress={onSupport}
              disabled={busy}
              testID="visa-card-support"
            />
          </View>
        </View>
      </View>
    )
  }

  if (view.screen === "making") {
    return (
      <View style={stage}>
        <VisaCardArt frozen={false} shimmer={true} />
        <StatusPill text={LL.VisaCard.making()} spinner />
      </View>
    )
  }

  const loading = loadMode.open && view.load !== undefined
  // Undefined wherever the keys already have room: the screen as drawn.
  const fit =
    loading && box
      ? loadFit({ ...box, footnote: Boolean(view.testTools), sg })
      : undefined
  const fade = still
    ? undefined
    : { entering: FadeIn.duration(150), exiting: FadeOut.duration(150) }
  const openLoad = () => {
    haptic("selection")
    if (revealed) onHideNumber()
    loadMode.enter()
  }

  return (
    // Anchored from the top: the card, the balance and the buttons keep their
    // places whatever the purchase card below them holds. Load mode swaps
    // everything under the balance for its own region. Where the keys have
    // room, the card and the balance stay exactly where they are; on a short
    // screen they are drawn smaller at once (loadFit).
    <View
      style={[
        styles.root,
        styles.top,
        {
          gap: fit ? fit.gap : sg.space.xl,
          paddingTop: sg.space.sm,
          // Load mode takes the room down to the safe area; the bottom padding
          // moves nothing above it, since the view is anchored from the top.
          paddingBottom: loading ? sg.space.xs : sg.space.xl,
        },
      ]}
      onLayout={onBox}
      testID="visa-card-view"
    >
      {footnote(
        <VisaCardArt
          last4={view.last4}
          expiry={view.expiry}
          frozen={view.frozen}
          shimmer={false}
          celebrate={madeNow.current}
          reveal={revealed ? revealUrl : undefined}
          revealPreview={revealed && !revealUrl}
          pending={revealPending}
          onRevealFail={onRevealFail}
          load={loading ? loadMode.face : undefined}
          fitWidth={fit?.cardWidth}
        />,
        !fit,
      )}
      <CountingBalance text={view.balance} still={still} scale={fit?.balanceScale} />
      {loading ? <LoadRegion mode={loadMode} still={still} /> : null}
      {loading ? null : (
        <Animated.View {...fade} style={[styles.controls, { gap: sg.space.lg }]}>
          {view.load ? (
            <RoundButton
              size="action"
              icon="topUpCashOut"
              accessibilityLabel={LL.VisaCard.load()}
              onPress={openLoad}
              disabled={busy}
              testID="visa-card-load"
            />
          ) : null}
          <View>
            <RoundButton
              size="action"
              icon={revealed ? "eyeOff" : "eye"}
              accessibilityLabel={
                revealed ? LL.VisaCard.hideNumber() : LL.VisaCard.showNumber()
              }
              accessibilityState={{ selected: revealed }}
              onPress={revealed ? onHideNumber : onReveal}
              disabled={busy && !revealed}
              testID="visa-card-eye"
            />
            {revealed ? (
              <RevealRing key={revealUrl ?? "preview"} size={sg.size.actionHeight} />
            ) : null}
          </View>
          <RoundButton
            size="action"
            icon="shield"
            accessibilityLabel={
              view.frozen ? LL.VisaCard.unfreeze() : LL.VisaCard.freeze()
            }
            onPress={() => onFreeze(!view.frozen)}
            disabled={busy}
            testID="visa-card-freeze"
          >
            {view.frozen ? (
              <View style={[styles.on, { backgroundColor: sg.color.text }]}>
                <Snowflake size={22} color={sg.color.page} strokeWidth={2.2} />
              </View>
            ) : (
              <Snowflake size={sg.size.icon.more} color={sg.secondaryButton.icon.color} />
            )}
          </RoundButton>
          {view.testTools ? (
            <TestTray>
              <TestTool>
                <RoundButton
                  size="action"
                  icon="invite"
                  accessibilityLabel={LL.VisaCard.addTestMoney()}
                  onPress={onAddTestMoney}
                  disabled={busy}
                  testID="visa-card-add-money"
                />
              </TestTool>
              <TestTool>
                <RoundButton
                  size="action"
                  icon="store"
                  accessibilityLabel={LL.VisaCard.testPurchase()}
                  onPress={onTestPurchase}
                  disabled={busy}
                  testID="visa-card-test-purchase"
                />
              </TestTool>
            </TestTray>
          ) : null}
        </Animated.View>
      )}
      {loading ? null : (
        <Animated.View {...fade}>
          <ActivityCard
            title={LL.VisaCard.title()}
            seeAllLabel={LL.VisaCard.title()}
            onSeeAll={onSeeAll}
            onHeaderPress={onSeeAll}
            testID="visa-card-recent"
          >
            <View
              style={{ minHeight: RECENT_ROWS * sg.size.rowHeight }}
              testID="visa-card-recent-rows"
            >
              {recentRows.length === 0 ? (
                <Text
                  style={[
                    styles.empty,
                    {
                      color: sg.color.textMuted,
                      fontFamily: sg.font.regular,
                      fontSize: sg.type.caption.size,
                      borderTopColor: sg.color.divider,
                    },
                  ]}
                >
                  {LL.VisaCard.noPurchases()}
                </Text>
              ) : (
                recentRows.map((row, index) => {
                  if (row.kind === "load") {
                    return (
                      <LoadRow
                        key={`load-${row.id}`}
                        load={row}
                        index={index}
                        still={still}
                        testID={`visa-card-recent-${index}`}
                      />
                    )
                  }
                  const purchase = toVisaCardPurchase(row)
                  return (
                    <PurchaseRow
                      key={`purchase-${purchase.id}`}
                      purchase={purchase}
                      subtitle={subtitleFor(purchase)}
                      index={index}
                      still={still}
                      testID={`visa-card-recent-${index}`}
                    />
                  )
                })
              )}
            </View>
          </ActivityCard>
        </Animated.View>
      )}
    </View>
  )
}

/**
 * The card could not be read at all: the card stands veiled, a symbol and a
 * line say so, and Try again sits right beneath them.
 */
export const VisaCardErrorView: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  return (
    <View
      style={[styles.root, { gap: sg.space.xxl, paddingTop: sg.space.sm }]}
      testID="visa-card-error"
    >
      <VisaCardArt frozen={false} shimmer={false} muted />
      <View style={[styles.cluster, { gap: sg.space.lg }]}>
        <SymbolDisc icon="alert" tone="danger" />
        <Text
          style={[
            styles.centerText,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.medium,
              fontSize: sg.type.label.size,
            },
          ]}
        >
          {LL.VisaCard.errorUnavailable()}
        </Text>
        <View style={styles.actionRow}>
          <PillButton
            variant="secondary"
            icon="arrowRight"
            label={LL.common.tryAgain()}
            onPress={onRetry}
            testID="visa-card-retry"
          />
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  top: {
    justifyContent: "flex-start",
  },
  cluster: {
    alignItems: "center",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
  },
  centerText: {
    textAlign: "center",
  },
  unspaced: {
    gap: 0,
  },
  folded: {
    height: 0,
    opacity: 0,
  },
  field: {
    flexDirection: "row",
    alignItems: "center",
  },
  input: {
    flex: 1,
    paddingVertical: 0,
  },
  rule: {
    height: 1,
  },
  tickRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tickBox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  tickText: {
    flex: 1,
  },
  links: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 8,
  },
  controls: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  on: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: {
    paddingVertical: 14,
    textAlign: "center",
    borderTopWidth: 1,
  },
})
