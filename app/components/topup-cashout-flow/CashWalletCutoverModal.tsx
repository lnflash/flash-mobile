import React from "react"
import { useWindowDimensions, View } from "react-native"
import Modal from "react-native-modal"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { useI18nContext } from "@app/i18n/i18n-react"
import { PrimaryBtn } from "@app/components/buttons"
import { Surface } from "@app/components/style-guide"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import DollarIllustration from "@app/assets/illustrations/dollar.svg"
import { usePersistentStateContext } from "@app/store/persistent-state"
import {
  CashWalletCutoverState,
  useCashWalletCutoverQuery,
  useHomeAuthedQuery,
} from "@app/graphql/generated"

const CashWalletCutoverModal = () => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const guide = useStyleGuide()
  const { width } = useWindowDimensions()
  const { colors } = useTheme().theme
  const { persistentState, updateState } = usePersistentStateContext()
  const { data: cutoverData } = useCashWalletCutoverQuery()
  const { data: meData } = useHomeAuthedQuery()

  const cutoverState = cutoverData?.cashWalletCutover?.state
  const cutoverCompletedAt = cutoverData?.cashWalletCutover?.completedAt
  const accountCreatedAt = meData?.me?.createdAt

  // Show modal only for accounts created before the cutover completed
  const isOldAccount =
    cutoverState === CashWalletCutoverState.Complete &&
    cutoverCompletedAt &&
    accountCreatedAt &&
    accountCreatedAt < cutoverCompletedAt

  const visible = !persistentState.hasSeenCashWalletCutoverModal && Boolean(isOldAccount)

  const dismiss = () => {
    updateState((state) => {
      if (!state) return state
      return { ...state, hasSeenCashWalletCutoverModal: true }
    })
  }

  const illustrationSize = Math.min(width * 0.35, 140)

  return (
    <Modal
      isVisible={visible}
      backdropOpacity={0.5}
      backdropColor={colors.black}
      backdropTransitionOutTiming={0}
      onBackdropPress={dismiss}
      onSwipeComplete={dismiss}
      swipeDirection={["down"]}
      style={styles.modal}
      useNativeDriverForBackdrop
      /**
       * Render inline instead of through the native modal host. RCTModalHostView
       * is broken under Fabric/New Architecture on Android (see #545): it
       * wrongly measures the flex:1 content container, so this bottom-anchored
       * (justifyContent: "flex-end") sheet is positioned off-screen while its
       * full-screen backdrop keeps capturing touches — the dismiss button
       * becomes unreachable and the app appears frozen. coverScreen={false}
       * takes react-native-modal's inline render path and measures correctly.
       */
      coverScreen={false}
    >
      {/* No safe-area inset here (ENG-605): this sheet lives on the Home
          bottom-tab screen, so its inline absoluteFill ends at the tab bar,
          and BottomTabView already pads `insets.bottom` under the tab bar.
          Adding `useModalInsetStyle` would stack a second inset band. */}
      <Surface look={guide.sheet.surface} contentStyle={styles.sheet}>
        <View style={styles.handle} />

        <View style={styles.illustrationContainer}>
          <View style={styles.illustrationCircle}>
            <DollarIllustration width={illustrationSize} height={illustrationSize} />
          </View>
        </View>

        <Text type="h2" style={styles.title}>
          {LL.CashWalletCutover.title()}
        </Text>
        <Text type="p2" style={styles.body}>
          {LL.CashWalletCutover.body()}
        </Text>

        <View style={styles.buttonContainer}>
          <PrimaryBtn label={LL.CashWalletCutover.dismissButton()} onPress={dismiss} />
        </View>
      </Surface>
    </Modal>
  )
}

export default CashWalletCutoverModal

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)
  return {
    modal: {
      justifyContent: "flex-end",
      margin: 0,
    },
    sheet: {
      paddingHorizontal: sg.space.page + sg.space.xs,
      paddingBottom: 40,
      paddingTop: sg.firstOpen.handle.top,
      alignItems: "center",
    },
    handle: {
      width: sg.firstOpen.handle.width,
      height: sg.firstOpen.handle.height,
      borderRadius: sg.firstOpen.handle.radius,
      backgroundColor: sg.firstOpen.handle.color,
      marginBottom: sg.space.page,
    },
    illustrationContainer: {
      alignItems: "center",
      marginBottom: sg.space.page,
    },
    illustrationCircle: {
      width: 140,
      height: 140,
      borderRadius: 70,
      backgroundColor: sg.row.avatarFill,
      justifyContent: "center",
      alignItems: "center",
    },
    title: {
      textAlign: "center",
      marginBottom: sg.space.lg,
      color: sg.color.text,
      fontFamily: sg.font.bold,
    },
    body: {
      textAlign: "center",
      paddingHorizontal: sg.space.sm,
      marginBottom: 28,
      color: sg.color.textMuted,
    },
    buttonContainer: {
      width: "100%",
    },
  }
})
