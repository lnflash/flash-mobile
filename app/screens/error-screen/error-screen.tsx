import React, { useEffect, useRef, useState } from "react"
import { Pressable, ScrollView, Text, useWindowDimensions, View } from "react-native"
import { getReadableVersion } from "react-native-device-info"
import Clipboard from "@react-native-clipboard/clipboard"
import { getCrashlytics } from "@react-native-firebase/crashlytics"
import { makeStyles } from "@rneui/themed"

import ContactModal, {
  SupportChannels,
} from "@app/components/contact-modal/contact-modal"
import { Screen } from "@app/components/screen"
import { PillButton } from "@app/components/style-guide/pill-button"
import { Surface } from "@app/components/style-guide/surface"
import { SuccessTitle } from "@app/components/success-animation/success-title"
import { useAppConfig } from "@app/hooks"
import { useConfirmWalletLoss } from "@app/hooks/use-confirm-wallet-loss"
import useLogout from "@app/hooks/use-logout"
import { useReduceMotion } from "@app/hooks/use-reduce-motion"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { isIos } from "@app/utils/helper"

import { LEAVE_MS } from "./config"
import { CrashStage, Jolt, LaunchFlash } from "./crash-stage"
import { Safely } from "./safely"

/** The stage takes the height the words and buttons leave, within these. */
const WORDS_AND_BUTTONS = 465
const MIN_STAGE = 180
const MAX_STAGE = 440

/** Blink's own channels: nobody at Flash answers there. */
const NOT_OURS = [SupportChannels.Mattermost, SupportChannels.StatusPage]

/**
 * What the app shows when it has crashed. It renders above the navigator, so
 * nothing here may use navigation (`Screen`'s footer does), and nothing above
 * catches a throw from it: the show is wrapped in `Safely`, and the buttons
 * run on plain timers and state, so they work without it.
 */
export const ErrorScreen = ({
  error,
  resetError,
}: {
  error: Error
  resetError: () => void
}) => {
  const [isContactModalVisible, setIsContactModalVisible] = useState(false)
  const [isErrorShown, setIsErrorShown] = useState(false)
  const [isCopied, setIsCopied] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const leave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const scroller = useRef<ScrollView>(null)
  const { logout } = useLogout()
  const confirmWalletLoss = useConfirmWalletLoss()
  const { LL } = useI18nContext()
  const { appConfig } = useAppConfig()
  const { name: bankName } = appConfig.galoyInstance
  const reduceMotion = useReduceMotion()
  const { width, height } = useWindowDimensions()
  const sg = useStyleGuide()
  const styles = useStyles(sg)

  useEffect(() => {
    try {
      getCrashlytics().recordError(error)
    } catch {
      // Reporting must not break the one screen that is left.
    }
  }, [error])

  useEffect(() => () => clearTimeout(leave.current), [])

  const tryAgain = () => {
    if (leaving) return
    if (reduceMotion) {
      resetError()
      return
    }
    setLeaving(true)
    leave.current = setTimeout(resetError, LEAVE_MS)
  }

  const resetApp = async () => {
    await logout()
    resetError()
  }

  const toggleIsContactModalVisible = () => setIsContactModalVisible((shown) => !shown)

  const copyError = () => {
    Clipboard.setString(
      `${getReadableVersion()}\n${String(error)}\n${error?.stack ?? ""}`,
    )
    setIsCopied(true)
  }

  const contactMessageBody = LL.support.defaultSupportMessage({
    os: isIos ? "iOS" : "Android",
    version: getReadableVersion(),
    bankName,
  })

  const contactMessageSubject = LL.support.defaultEmailSubject({
    bankName,
  })

  const title = LL.errors.crashTitle()

  return (
    <Screen preset="fixed" style={styles.screen}>
      <ScrollView
        ref={scroller}
        contentContainerStyle={styles.content}
        alwaysBounceVertical={false}
        // The error opens below the words, out of sight on most phones.
        onContentSizeChange={() => isErrorShown && scroller.current?.scrollToEnd()}
      >
        <Safely>
          <CrashStage
            width={width}
            height={Math.min(MAX_STAGE, Math.max(MIN_STAGE, height - WORDS_AND_BUTTONS))}
            reduceMotion={reduceMotion}
            leaving={leaving}
          />
        </Safely>
        <View style={styles.words}>
          <Safely
            fallback={
              <Text accessibilityRole="header" style={styles.plainTitle}>
                {title}
              </Text>
            }
          >
            <Jolt reduceMotion={reduceMotion}>
              <SuccessTitle fontSize={36}>{title}</SuccessTitle>
            </Jolt>
          </Safely>
          <Text style={styles.body}>{LL.errors.crashBody()}</Text>
        </View>
        {isErrorShown && (
          <Surface
            look={sg.list.surface}
            style={styles.details}
            contentStyle={styles.detailsContent}
            testID="crash-details"
          >
            <Text selectable style={styles.detailsText}>
              {String(error)}
            </Text>
            <Pressable
              onPress={copyError}
              accessibilityRole="button"
              style={styles.quietButton}
            >
              <Text style={styles.copy}>
                {isCopied ? LL.errors.crashCopied() : LL.AccountScreen.copy()}
              </Text>
            </Pressable>
          </Surface>
        )}
      </ScrollView>
      <View style={styles.actions}>
        <View style={styles.row}>
          <PillButton
            variant="primary"
            icon="bolt"
            label={LL.common.tryAgain()}
            onPress={tryAgain}
            glint
            testID="crash-try-again"
          />
        </View>
        <View style={styles.row}>
          <PillButton
            variant="secondary"
            icon="chat"
            label={LL.errors.crashContact()}
            onPress={toggleIsContactModalVisible}
            testID="crash-contact"
          />
        </View>
        <View style={styles.quietRow}>
          <Pressable
            onPress={() => setIsErrorShown((shown) => !shown)}
            accessibilityRole="button"
            accessibilityState={{ expanded: isErrorShown }}
            style={styles.quietButton}
          >
            <Text style={styles.quiet}>{LL.errors.showError()}</Text>
          </Pressable>
          <Pressable
            onPress={() => confirmWalletLoss(resetApp)}
            disabled={leaving}
            accessibilityRole="button"
            style={styles.quietButton}
          >
            <Text style={[styles.quiet, styles.danger]}>{LL.errors.clearAppData()}</Text>
          </Pressable>
        </View>
      </View>
      {leaving && (
        <Safely>
          <LaunchFlash />
        </Safely>
      )}
      <ContactModal
        isVisible={isContactModalVisible}
        toggleModal={toggleIsContactModalVisible}
        messageBody={contactMessageBody}
        messageSubject={contactMessageSubject}
        supportChannelsToHide={NOT_OURS}
      />
    </Screen>
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  screen: { flex: 1 },
  content: { flexGrow: 1, justifyContent: "center" },
  words: { paddingHorizontal: sg.space.page, marginTop: sg.space.lg },
  plainTitle: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: 36,
    textAlign: "center",
  },
  body: {
    color: sg.color.textMuted,
    fontFamily: sg.font.regular,
    fontSize: sg.type.button.size,
    lineHeight: 23,
    textAlign: "center",
    marginTop: sg.space.md,
    paddingHorizontal: sg.space.lg,
  },
  details: { margin: sg.space.page, marginBottom: sg.space.sm },
  detailsContent: { padding: sg.space.xl, paddingBottom: sg.space.xs },
  detailsText: {
    color: sg.color.text,
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    lineHeight: 20,
  },
  copy: {
    color: sg.color.text,
    fontFamily: sg.font.semibold,
    fontSize: sg.type.label.size,
  },
  actions: {
    paddingHorizontal: sg.space.page,
    paddingTop: sg.space.lg,
    gap: sg.space.lg,
  },
  row: { flexDirection: "row" },
  quietRow: { flexDirection: "row", justifyContent: "space-between", gap: sg.space.xl },
  quietButton: { minHeight: 48, justifyContent: "center", flexShrink: 1 },
  quiet: {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.rowTitle.size,
  },
  danger: { color: sg.nameCard.danger, textAlign: "right" },
}))
