import React from "react"
import { Modal, Pressable, StyleSheet, Text, View } from "react-native"
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context"

import {
  ActivityRow,
  FlashLogo,
  HeroSurface,
  PillButton,
  PromptPill,
  RoundButton,
  Surface,
} from "@app/components/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { TransactionRoute } from "@app/types/transactions"

import { ActivityFrame, ActivityMemory, ActivityPanel } from "./activity-panel"

export const activityGalleryCounts = [0, 1, 3, 8] as const

const SAMPLES: Array<{
  route: TransactionRoute
  direction: "in" | "out"
  title: string
  subtitle: string
  amount: string
}> = [
  {
    route: "flash",
    direction: "in",
    title: "received from @tanya",
    subtitle: "9:41",
    amount: "$20.00",
  },
  {
    route: "lightning",
    direction: "out",
    title: "Coffee",
    subtitle: "8:12",
    amount: "$3.50",
  },
  {
    route: "usdt",
    direction: "in",
    title: "Received",
    subtitle: "26/11",
    amount: "$150.00",
  },
  {
    route: "flash",
    direction: "out",
    title: "sent to @bola",
    subtitle: "25/11",
    amount: "$12.00",
  },
  {
    route: "bitcoin",
    direction: "in",
    title: "Received",
    subtitle: "24/11",
    amount: "$64.10",
  },
  {
    route: "lightning",
    direction: "out",
    title: "Rent",
    subtitle: "23/11",
    amount: "$400.00",
  },
  {
    route: "flash",
    direction: "in",
    title: "received from @ada",
    subtitle: "22/11",
    amount: "$5.00",
  },
  {
    route: "lightning",
    direction: "out",
    title: "Sent",
    subtitle: "21/11",
    amount: "$1.25",
  },
]

/**
 * Home's frame with stand-ins for the balance, the actions, the prompt and
 * the tab bar, and the real activity panel over fake rows: for design review
 * on test servers, where Home's own history is out of reach signed out.
 * A tap on the top row returns to the chips.
 */
export const ActivityStandIn: React.FC<{
  count: number | undefined
  onClose: () => void
}> = ({ count, onClose }) => (
  <Modal
    visible={count !== undefined}
    animationType="none"
    statusBarTranslucent
    navigationBarTranslucent
    onRequestClose={onClose}
    testID="activity-gallery"
  >
    <SafeAreaProvider style={styles.fill}>
      {count !== undefined && <StandInBody count={count} onClose={onClose} />}
    </SafeAreaProvider>
  </Modal>
)

const StandInBody: React.FC<{ count: number; onClose: () => void }> = ({
  count,
  onClose,
}) => {
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const insets = useSafeAreaInsets()
  // Each visit starts closed, like each start of the app.
  const memory = React.useRef<ActivityMemory>({ open: false }).current
  const noop = () => undefined
  // Stand-ins for the history screen and the prompt's own action.
  const [history, setHistory] = React.useState(false)
  const [promptTaps, setPromptTaps] = React.useState(0)

  return (
    <View
      style={[styles.fill, { backgroundColor: sg.color.page, paddingTop: insets.top }]}
    >
      <Pressable
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="back"
        testID="activity-gallery-back"
        style={[styles.header, { height: sg.size.headerHeight }]}
      >
        <FlashLogo width={sg.size.logo.width} />
      </Pressable>
      <ActivityFrame
        hero={
          <HeroSurface contentStyle={styles.centerFill}>
            <Text
              style={{
                color: sg.color.text,
                fontFamily: sg.font.semibold,
                fontSize: sg.type.balance.size,
                lineHeight: sg.type.balance.lineHeight,
              }}
            >
              $1,234
            </Text>
          </HeroSurface>
        }
        actions={
          <View style={[styles.row, { gap: sg.space.md }]}>
            <PillButton
              variant="primary"
              label={LL.HomeScreen.send()}
              icon="send"
              glint
              onPress={noop}
            />
            <PillButton
              variant="secondary"
              label={LL.HomeScreen.receive()}
              icon="receive"
              onPress={noop}
            />
            <RoundButton
              size="action"
              icon="more"
              accessibilityLabel={LL.HomeScreen.more()}
              onPress={noop}
            />
          </View>
        }
        memory={memory}
        activity={(dock) =>
          count === 0 ? null : (
            <ActivityPanel
              title={LL.HomeScreen.recentActivity()}
              seeAllLabel={LL.HomeScreen.seeAllActivity()}
              onSeeAll={() => setHistory(true)}
              memory={memory}
              {...dock}
              rows={SAMPLES.slice(0, count).map((sample, index) => ({
                key: `sample-${index}`,
                render: (guard) => (
                  <ActivityRow
                    {...sample}
                    onPress={guard(noop)}
                    testID={`gallery-row-${index}`}
                  />
                ),
              }))}
              testID="home-activity"
            />
          )
        }
      >
        <PromptPill
          icon="shield"
          label={LL.HomeScreen.promptBackUp()}
          accessibilityLabel={LL.HomeScreen.backupTitle()}
          onPress={() => setPromptTaps((taps) => taps + 1)}
          testID={`gallery-prompt-${promptTaps}`}
        />
      </ActivityFrame>
      <View
        style={{
          paddingHorizontal: sg.space.lg,
          paddingBottom: Math.max(insets.bottom, sg.space.lg),
        }}
      >
        <Surface look={sg.tabBar.surface} style={{ height: sg.size.tabBarHeight }} />
      </View>
      {history && (
        <Pressable
          onPress={() => setHistory(false)}
          accessibilityRole="button"
          accessibilityLabel="history"
          testID="activity-gallery-history"
          style={[
            StyleSheet.absoluteFill,
            styles.history,
            { backgroundColor: sg.color.page },
          ]}
        >
          <Text style={{ color: sg.color.text, fontFamily: sg.font.semibold }}>
            history
          </Text>
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { justifyContent: "center", paddingHorizontal: 20 },
  centerFill: { flexGrow: 1, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row" },
  history: { alignItems: "center", justifyContent: "center" },
})
