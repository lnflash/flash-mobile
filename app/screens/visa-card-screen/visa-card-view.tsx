import React, { useEffect, useRef, useState } from "react"
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from "react-native"
import Svg, { Path } from "react-native-svg"

import {
  ActivityCard,
  ActivityRow,
  BigAmount,
  PillButton,
  RoundButton,
  SgIcon,
} from "@app/components/style-guide"
import type { VirtualCardTermsKind } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

import { VisaCardArt } from "./visa-card-art"
import type {
  VisaCardRecentPurchase,
  VisaCardView as VisaCardViewModel,
} from "./view-model"

type Props = {
  view: VisaCardViewModel
  busy: boolean
  onStart: (name: string, termsVersion?: string) => void
  onOpenTerms: (url: string) => void
  onVerify: () => void
  onIssue: () => void
  onReveal: () => void
  onFreeze: (frozen: boolean) => void
  onAddTestMoney: () => void
  onTestPurchase: () => void
  onSupport: () => void
}

/** A name is ready once it has a first and a last word. */
const hasTwoWords = (name: string): boolean =>
  name.trim().split(/\s+/).filter(Boolean).length >= 2

/** The testID of a served terms document, from its kind. */
const termsTestId = (kind: VirtualCardTermsKind): string =>
  `visa-card-terms-${kind.toLowerCase().replace(/_/g, "-")}`

const noop = () => undefined

/** The snowflake the guide has no symbol for. */
const Snowflake: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <Svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke={color}
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
  >
    <Path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />
    <Path d="M12 3l-2 2M12 3l2 2M12 21l-2-2M12 21l2-2" />
  </Svg>
)

/** A soft pulse while the identity check is in flight. */
const Pulse: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.72,
          duration: 900,
          useNativeDriver: false,
        }),
        Animated.timing(opacity, {
          toValue: 1,
          duration: 900,
          useNativeDriver: false,
        }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [opacity])
  return <Animated.View style={{ opacity }}>{children}</Animated.View>
}

/**
 * One phone screen of the Visa card, drawn from the view model alone. Every
 * state fits without scrolling; controls are symbols with names for screen
 * readers, and words come from the translation bundle.
 */
export const VisaCardView: React.FC<Props> = ({
  view,
  busy,
  onStart,
  onOpenTerms,
  onVerify,
  onIssue,
  onReveal,
  onFreeze,
  onAddTestMoney,
  onTestPurchase,
  onSupport,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [name, setName] = useState("")
  const [accepted, setAccepted] = useState(false)

  const canStart = hasTwoWords(name) && accepted
  const termLabels: Record<VirtualCardTermsKind, string> = {
    USER_TERMS: LL.VisaCard.termsUserTerms(),
    E_SIGN: LL.VisaCard.termsESign(),
    PRIVACY: LL.VisaCard.termsPrivacy(),
    OTHER: LL.VisaCard.termsOther(),
  }
  const subtitleFor = (purchase: VisaCardRecentPurchase): string => {
    if (purchase.status === "pending") return LL.VisaCard.pending()
    if (purchase.status === "declined") return LL.VisaCard.declined()
    if (purchase.credit) return LL.VisaCard.refund()
    return ""
  }

  if (view.screen === "off") {
    return (
      <View style={styles.root}>
        <VisaCardArt frozen={false} shimmer={false} />
        <View style={styles.grow} />
        <Text
          style={[
            styles.stateText,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.regular,
              fontSize: sg.type.label.size,
            },
          ]}
        >
          {LL.VisaCard.errorUnavailable()}
        </Text>
      </View>
    )
  }

  if (view.screen === "start") {
    if (view.ready) {
      return (
        <View style={styles.root}>
          <View style={styles.grow} />
          <View style={styles.actionRow}>
            <PillButton
              variant="primary"
              label={LL.VisaCard.getCard()}
              icon="contactlessCard"
              onPress={onIssue}
              disabled={busy}
              loading={busy}
              testID="visa-card-get"
            />
          </View>
          <View style={styles.grow} />
        </View>
      )
    }
    return (
      <View style={styles.root}>
        <VisaCardArt frozen={false} shimmer={false} />
        <Text
          style={[
            styles.tagline,
            {
              color: sg.color.textMuted,
              fontFamily: sg.font.medium,
              fontSize: sg.type.label.size,
            },
          ]}
        >
          {LL.VisaCard.tagline()}
        </Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={LL.VisaCard.namePlaceholder()}
          placeholderTextColor={sg.color.textMuted}
          accessibilityLabel={LL.VisaCard.namePlaceholder()}
          autoCapitalize="words"
          autoCorrect={false}
          testID="visa-card-name"
          style={[
            styles.input,
            {
              color: sg.color.text,
              borderColor: sg.color.divider,
              fontFamily: sg.font.regular,
              fontSize: sg.type.label.size,
              minHeight: sg.size.cardPillHeight,
            },
          ]}
        />
        <Pressable
          onPress={() => setAccepted((value) => !value)}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: accepted }}
          accessibilityLabel={LL.VisaCard.acceptTerms()}
          testID="visa-card-terms-tick"
          style={[styles.tickRow, { gap: sg.space.sm }]}
        >
          <View
            style={[
              styles.tickBox,
              {
                borderColor: accepted ? sg.color.text : sg.color.textMuted,
              },
            ]}
          >
            {accepted ? (
              <SgIcon
                name="check"
                size={16}
                look={{ color: sg.color.text, strokeWidth: 2.6 }}
              />
            ) : null}
          </View>
          <Text
            style={[
              styles.tickText,
              {
                color: sg.color.textMuted,
                fontFamily: sg.font.regular,
                fontSize: sg.type.caption.size,
                lineHeight: sg.type.caption.lineHeight,
              },
            ]}
          >
            {LL.VisaCard.acceptTerms()}
          </Text>
        </Pressable>
        <View style={[styles.links, { gap: sg.space.md }]}>
          {view.termsLinks.map((link) => (
            <Pressable
              key={`${link.kind}-${link.url}`}
              onPress={() => onOpenTerms(link.url)}
              accessibilityRole="link"
              accessibilityLabel={termLabels[link.kind]}
              testID={termsTestId(link.kind)}
            >
              <Text
                style={[
                  styles.link,
                  {
                    color: sg.color.textMuted,
                    fontFamily: sg.font.medium,
                    fontSize: sg.type.caption.size,
                  },
                ]}
              >
                {termLabels[link.kind]}
              </Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.grow} />
        <View style={styles.actionRow}>
          <PillButton
            variant="primary"
            label={LL.VisaCard.getCard()}
            icon="contactlessCard"
            onPress={() => onStart(name.trim(), view.termsVersion)}
            disabled={busy || !canStart}
            loading={busy}
            testID="visa-card-get"
          />
        </View>
      </View>
    )
  }

  if (view.screen === "identity") {
    return (
      <View style={styles.root}>
        <VisaCardArt frozen={false} shimmer={false} />
        <View style={styles.grow} />
        <View style={styles.actionRow}>
          <PillButton
            variant="primary"
            label={LL.VisaCard.verifyIdentity()}
            icon="shield"
            onPress={onVerify}
            disabled={busy}
            loading={busy}
            testID="visa-card-verify"
          />
        </View>
      </View>
    )
  }

  if (view.screen === "checking") {
    return (
      <View style={styles.root}>
        <Pulse>
          <VisaCardArt frozen={false} shimmer={false} />
        </Pulse>
        <View style={styles.grow} />
        <Text
          style={[
            styles.stateText,
            {
              color: sg.color.text,
              fontFamily: sg.font.medium,
              fontSize: sg.type.button.size,
            },
          ]}
        >
          {LL.VisaCard.checking()}
        </Text>
        <View style={styles.grow} />
      </View>
    )
  }

  if (view.screen === "rejected") {
    return (
      <View style={styles.root}>
        <VisaCardArt frozen={false} shimmer={false} />
        <View style={styles.grow} />
        <Text
          style={[
            styles.stateText,
            {
              color: sg.color.text,
              fontFamily: sg.font.medium,
              fontSize: sg.type.label.size,
            },
          ]}
        >
          {LL.VisaCard.rejected()}
        </Text>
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
    )
  }

  if (view.screen === "making") {
    return (
      <View style={styles.root}>
        <VisaCardArt frozen={false} shimmer={true} />
        <View style={styles.grow} />
        <Text
          style={[
            styles.stateText,
            {
              color: sg.color.text,
              fontFamily: sg.font.medium,
              fontSize: sg.type.button.size,
            },
          ]}
        >
          {LL.VisaCard.making()}
        </Text>
        <View style={styles.grow} />
      </View>
    )
  }

  return (
    <View style={styles.root} testID="visa-card-view">
      <VisaCardArt
        last4={view.last4}
        expiry={view.expiry}
        frozen={view.frozen}
        shimmer={false}
      />
      <BigAmount text={view.balance ?? ""} testID="visa-card-balance" />
      <View style={[styles.controls, { gap: sg.space.md }]}>
        <RoundButton
          size="action"
          icon="eye"
          accessibilityLabel={LL.VisaCard.showNumber()}
          onPress={onReveal}
          disabled={busy}
          testID="visa-card-eye"
        />
        <RoundButton
          size="action"
          icon="shield"
          accessibilityLabel={view.frozen ? LL.VisaCard.unfreeze() : LL.VisaCard.freeze()}
          onPress={() => onFreeze(!view.frozen)}
          disabled={busy}
          testID="visa-card-freeze"
        >
          <Snowflake size={sg.size.icon.more} color={sg.secondaryButton.icon.color} />
        </RoundButton>
        {view.testTools ? (
          <>
            <View style={styles.testTool}>
              <RoundButton
                size="action"
                icon="invite"
                accessibilityLabel={LL.VisaCard.addTestMoney()}
                onPress={onAddTestMoney}
                disabled={busy}
                testID="visa-card-add-money"
              />
              <View
                style={[styles.testBadge, { backgroundColor: sg.color.text }]}
                pointerEvents="none"
              >
                <Text
                  style={[
                    styles.testTag,
                    { color: sg.color.page, fontFamily: sg.font.bold },
                  ]}
                >
                  {LL.VisaCard.testTag()}
                </Text>
              </View>
            </View>
            <View style={styles.testTool}>
              <RoundButton
                size="action"
                icon="store"
                accessibilityLabel={LL.VisaCard.testPurchase()}
                onPress={onTestPurchase}
                disabled={busy}
                testID="visa-card-test-purchase"
              />
              <View
                style={[styles.testBadge, { backgroundColor: sg.color.text }]}
                pointerEvents="none"
              >
                <Text
                  style={[
                    styles.testTag,
                    { color: sg.color.page, fontFamily: sg.font.bold },
                  ]}
                >
                  {LL.VisaCard.testTag()}
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>
      <ActivityCard
        title={LL.VisaCard.title()}
        seeAllLabel={LL.VisaCard.title()}
        onSeeAll={noop}
        testID="visa-card-recent"
      >
        {view.recent.length === 0 ? (
          <Text
            style={[
              styles.empty,
              {
                color: sg.color.textMuted,
                fontFamily: sg.font.regular,
                fontSize: sg.type.caption.size,
              },
            ]}
          >
            {LL.VisaCard.noPurchases()}
          </Text>
        ) : (
          view.recent
            .slice(0, 3)
            .map((purchase, index) => (
              <ActivityRow
                key={purchase.id}
                route="flash"
                direction={purchase.credit ? "in" : "out"}
                title={purchase.merchant}
                subtitle={subtitleFor(purchase)}
                amount={purchase.amount.replace(/^-/, "")}
                onPress={noop}
                testID={`visa-card-recent-${index}`}
              />
            ))
        )}
      </ActivityCard>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  grow: {
    flex: 1,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tagline: {
    textAlign: "center",
  },
  stateText: {
    textAlign: "center",
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
  },
  tickRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tickBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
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
    justifyContent: "center",
  },
  link: {
    textDecorationLine: "underline",
  },
  controls: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "center",
  },
  testTool: {
    position: "relative",
  },
  testBadge: {
    position: "absolute",
    top: -4,
    right: -6,
    borderRadius: 6,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  testTag: {
    fontSize: 9,
    letterSpacing: 0.5,
  },
  empty: {
    paddingVertical: 12,
    textAlign: "center",
  },
})
