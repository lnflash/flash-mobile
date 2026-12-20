import React, { useEffect, useState } from "react"
import { AccessibilityInfo, StyleSheet, Text, TextInput, View } from "react-native"
import { StackScreenProps } from "@react-navigation/stack"

import { Screen } from "@app/components/screen"
import { AddressPill } from "@app/components/style-guide/address-pill"
import { FlashLogo } from "@app/components/style-guide/flash-logo"
import { HeroSurface } from "@app/components/style-guide/hero-surface"
import { PillButton } from "@app/components/style-guide/pill-button"
import { RoundButton } from "@app/components/style-guide/round-button"
import { SgIcon, SgIconName } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { useAppConfig } from "@app/hooks"
import useLogout from "@app/hooks/use-logout"
import useNostrProfile from "@app/hooks/use-nostr-profile"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { useAppDispatch } from "@app/store/redux"
import { updateUserData } from "@app/store/redux/slices/userSlice"
import { SetAddressError } from "@app/types/errors"
import { validateLightningAddress } from "@app/utils/validations"

import {
  MyUserIdDocument,
  MyUserIdQuery,
  useUserUpdateUsernameMutation,
} from "../../graphql/generated"

type Props = StackScreenProps<RootStackParamList, "UsernameSet">

type NameStatus = "empty" | "short" | "valid" | "error"

/**
 * The error a name shows: the answer to the last Save, else the local
 * checks. Under three characters nothing is red; Save is off instead.
 */
export const nameError = (
  name: string,
  savedError?: SetAddressError,
): SetAddressError | undefined => {
  if (savedError) {
    return savedError
  }
  if (name.length < 3) {
    return undefined
  }
  const result = validateLightningAddress(name)
  return result.valid ? undefined : result.error
}

const statusOf = (name: string, error?: SetAddressError): NameStatus => {
  if (error) {
    return "error"
  }
  if (name.length === 0) {
    return "empty"
  }
  return name.length < 3 ? "short" : "valid"
}

/** A taken name shows the person struck out; every other error the alert. */
const errorSymbol = (error: SetAddressError): SgIconName =>
  error === SetAddressError.ADDRESS_UNAVAILABLE ? "personOff" : "alert"

export const UsernameSet: React.FC<Props> = ({ navigation, route }) => {
  const dispatch = useAppDispatch()
  const { lnAddressHostname } = useAppConfig().appConfig.galoyInstance
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const nc = sg.nameCard
  const { logout } = useLogout()
  const { saveNewNostrKey } = useNostrProfile()

  const [savedError, setSavedError] = useState<SetAddressError | undefined>()
  const [lnAddress, setLnAddress] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [updateUsername] = useUserUpdateUsernameMutation({
    update: (cache, { data }) => {
      if (data?.userUpdateUsername?.user) {
        const userIdQuery = cache.readQuery({
          query: MyUserIdDocument,
        }) as MyUserIdQuery

        const userId = userIdQuery.me?.id

        if (userId) {
          cache.modify({
            id: cache.identify({
              id: userId,
              __typename: "User",
            }),
            fields: {
              username: () => {
                return lnAddress
              },
            },
          })
        }
      }
    },
  })

  const sentences: Record<SetAddressError, string> = {
    [SetAddressError.TOO_SHORT]: LL.SetAddressModal.Errors.tooShort(),
    [SetAddressError.TOO_LONG]: LL.SetAddressModal.Errors.tooLong(),
    [SetAddressError.INVALID_CHARACTER]: LL.SetAddressModal.Errors.invalidCharacter(),
    [SetAddressError.STARTS_WITH_NUMBER]: LL.SetAddressModal.Errors.startsWithNumber(),
    [SetAddressError.ADDRESS_UNAVAILABLE]: LL.SetAddressModal.Errors.addressUnavailable(),
    [SetAddressError.UNKNOWN_ERROR]: LL.SetAddressModal.Errors.unknownError(),
  }

  const onChangeName = (text: string) => {
    setLnAddress(text)
    setSavedError(undefined)
  }

  const onSetLightningAddress = async () => {
    setIsSubmitting(true)
    setSavedError(undefined)
    const validationResult = validateLightningAddress(lnAddress)
    if (!validationResult.valid) {
      setSavedError(validationResult.error)
      setIsSubmitting(false)
      return
    }
    try {
      const { data } = await updateUsername({
        variables: {
          input: {
            username: lnAddress,
          },
        },
      })
      const errors = data?.userUpdateUsername?.errors ?? []
      if (errors.length > 0) {
        setSavedError(
          errors[0]?.code === "USERNAME_ERROR"
            ? SetAddressError.ADDRESS_UNAVAILABLE
            : SetAddressError.UNKNOWN_ERROR,
        )
        setIsSubmitting(false)
        return
      }
    } catch {
      setSavedError(SetAddressError.UNKNOWN_ERROR)
      setIsSubmitting(false)
      return
    }
    setIsSubmitting(false)
    dispatch(updateUserData({ username: lnAddress }))
    // Kick off nostr profile init (key, contact list, profile) in background so
    // it's ready before the user reaches the main app. The username is passed
    // in: the HomeAuthed data the hook holds predates it.
    saveNewNostrKey(undefined, undefined, { username: lnAddress }).catch((e) =>
      console.warn("Background nostr init failed:", e),
    )
    navigation.reset({
      index: 0,
      routes: [{ name: "Welcome" }],
    })
  }

  const onCancel = () => {
    if (route.params?.insideApp) {
      navigation.popToTop()
    } else {
      logout()
      navigation.reset({
        index: 0,
        routes: [{ name: "getStarted" }],
      })
    }
  }

  const error = nameError(lnAddress, savedError)
  const status = statusOf(lnAddress, error)
  const errorSentence = error ? sentences[error] : undefined

  // A view that appears is not read out on its own (iOS ignores live regions),
  // so each new error sentence is announced once.
  useEffect(() => {
    if (errorSentence) {
      AccessibilityInfo.announceForAccessibility(errorSentence)
    }
  }, [errorSentence])
  const letter = lnAddress.slice(0, 1)
  const ring = {
    empty: { border: nc.field.idleBorder, shadow: nc.field.shadow },
    short: { border: nc.field.idleBorder, shadow: nc.field.shadow },
    valid: { border: sg.color.accent, shadow: `${nc.field.okRing}, ${nc.field.shadow}` },
    error: { border: nc.danger, shadow: `${nc.field.errorRing}, ${nc.field.shadow}` },
  }[status]
  const statusBox = {
    width: nc.field.status,
    height: nc.field.status,
    borderRadius: nc.field.status / 2,
  }

  return (
    <Screen backgroundColor={sg.color.page}>
      <View
        style={[
          styles.page,
          { paddingHorizontal: sg.space.xl, paddingBottom: sg.space.page },
        ]}
      >
        <View
          style={[
            styles.header,
            { height: sg.size.headerHeight, paddingHorizontal: sg.space.xs },
          ]}
        >
          <RoundButton
            size="header"
            icon="close"
            accessibilityLabel={LL.common.cancel()}
            onPress={onCancel}
            testID="name-cancel"
          />
          <FlashLogo />
          <View style={{ width: sg.size.headerButton }} />
        </View>
        <View style={{ marginTop: sg.space.xl }}>
          <HeroSurface
            height={nc.height}
            ringColor={status === "error" ? nc.errorRing : undefined}
            contentStyle={[
              styles.center,
              { gap: sg.space.xl, paddingHorizontal: sg.space.xl },
            ]}
            testID="name-card"
          >
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Surface
                look={nc.avatar.surface}
                style={{ width: nc.avatar.size, height: nc.avatar.size }}
                contentStyle={styles.center}
              >
                {letter ? (
                  <Text
                    style={{
                      fontFamily: sg.font.bold,
                      fontSize: nc.avatar.letterSize,
                      color: status === "valid" ? nc.avatar.letter : nc.avatar.letterIdle,
                    }}
                    testID="name-letter"
                  >
                    {letter}
                  </Text>
                ) : (
                  <SgIcon name="person" size={nc.avatar.iconSize} look={nc.avatar.icon} />
                )}
              </Surface>
              {(status === "valid" || status === "error") && (
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={[
                    styles.badge,
                    {
                      right: nc.badge.offset,
                      bottom: nc.badge.offset,
                      width: nc.badge.size,
                      height: nc.badge.size,
                      borderRadius: nc.badge.size / 2,
                      borderWidth: nc.badge.border,
                      borderColor: nc.badge.borderColor,
                      backgroundColor:
                        status === "valid" ? nc.badge.okFill : nc.badge.errorFill,
                    },
                  ]}
                  testID={`name-badge-${status}`}
                >
                  {status === "valid" ? (
                    <SgIcon
                      name="check"
                      size={nc.badge.okIconSize}
                      look={nc.badge.okIcon}
                    />
                  ) : (
                    <SgIcon
                      name="close"
                      size={nc.badge.errorIconSize}
                      look={nc.badge.errorIcon}
                    />
                  )}
                </View>
              )}
            </View>
            <AddressPill
              name={lnAddress}
              host={lnAddressHostname}
              placeholder={LL.common.username().toLocaleLowerCase()}
              error={status === "error"}
              testID="name-address"
            />
          </HeroSurface>
        </View>
        <View style={{ paddingHorizontal: sg.space.xs }}>
          <Text
            style={{
              marginTop: nc.label.gap,
              paddingLeft: nc.label.indent,
              fontFamily: sg.font.semibold,
              fontSize: nc.label.size,
              letterSpacing: nc.label.tracking,
              color: sg.color.text,
            }}
          >
            {LL.SetAddressModal.whoAreYou()}
          </Text>
          <View
            style={[
              styles.row,
              {
                marginTop: nc.field.gap,
                height: nc.field.height,
                borderRadius: nc.field.height / 2,
                borderWidth: nc.field.border,
                borderColor: ring.border,
                backgroundColor: nc.field.fill,
                boxShadow: ring.shadow,
                gap: sg.space.lg,
                paddingLeft: nc.field.paddingLeft,
                paddingRight: sg.space.sm,
              },
            ]}
            testID="name-field"
          >
            <SgIcon name="person" size={nc.field.iconSize} look={nc.field.icon} />
            <TextInput
              // The name is the only thing to type: the keyboard is up on arrival.
              autoFocus
              autoCorrect={false}
              editable={!isSubmitting}
              autoComplete="off"
              autoCapitalize="none"
              keyboardType="default"
              value={lnAddress}
              onChangeText={onChangeName}
              placeholder={LL.SetAddressModal.placeholder()}
              placeholderTextColor={nc.field.placeholder}
              selectionColor={sg.color.accent}
              cursorColor={sg.color.accent}
              accessibilityLabel={LL.SetAddressModal.whoAreYou()}
              accessibilityHint={status === "short" ? sentences.TOO_SHORT : undefined}
              style={[
                styles.input,
                {
                  fontFamily: sg.font.regular,
                  fontSize: nc.field.text,
                  color: sg.color.text,
                },
              ]}
              testID="name-input"
            />
            {status === "valid" && (
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
                style={[styles.center, statusBox, { backgroundColor: nc.field.okSoft }]}
                testID="name-status-valid"
              >
                <SgIcon
                  name="check"
                  size={nc.field.statusIconSize}
                  look={nc.field.okIcon}
                />
              </View>
            )}
            {error && (
              <View
                accessible
                accessibilityRole="alert"
                accessibilityLabel={errorSentence}
                style={[
                  styles.center,
                  statusBox,
                  { backgroundColor: nc.field.errorSoft },
                ]}
                testID="name-status-error"
              >
                <SgIcon
                  name={errorSymbol(error)}
                  size={nc.field.statusIconSize}
                  look={nc.field.errorIcon}
                />
              </View>
            )}
          </View>
        </View>
        <View style={styles.grow} />
        <View style={{ paddingHorizontal: sg.space.xs }}>
          <PillButton
            variant="primary"
            label={LL.SetAddressModal.save()}
            icon="check"
            glint
            disabled={lnAddress.length < 3}
            loading={isSubmitting}
            onPress={onSetLightningAddress}
            style={styles.save}
            testID="name-save"
          />
        </View>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  badge: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flex: 1,
    padding: 0,
  },
  grow: {
    flex: 1,
  },
  save: {
    flex: 0,
  },
})
