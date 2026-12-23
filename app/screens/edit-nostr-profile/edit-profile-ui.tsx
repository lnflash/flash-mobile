import useNostrProfile from "@app/hooks/use-nostr-profile"
import { useI18nContext } from "@app/i18n/i18n-react"
import { ProfileUnconfirmedError } from "@app/nostr/ensure-profile"
import { makeStyles, Button, Input } from "@rneui/themed"
import { Event, nip19 } from "nostr-tools"
import React, { useState, useEffect, useRef } from "react"
import {
  View,
  Alert,
  Text,
  ActivityIndicator,
  TouchableOpacity,
  Clipboard,
  ScrollView,
} from "react-native"
import { Image } from "react-native"

import { KeyboardSpacer } from "@app/components/screen/keyboard-spacer"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type NostrProfile = {
  pubkey?: string
  username?: string
  name?: string
  nip05?: string
  picture?: string
  lud16?: string
  about?: string
  website?: string
  banner?: string
}

interface EditProfileUIProps {
  profileEvent: Event | null
}

const EMPTY_FORM: NostrProfile = {
  username: "",
  name: "",
  nip05: "",
  picture: "",
  lud16: "",
  about: "",
  website: "",
  banner: "",
}

/**
 * Only the fields the user changed on this screen. The save lays these over
 * the profile on the relays, so a field left as it was loaded (or a form that
 * opened empty because the profile had not loaded) never replaces anything.
 */
export const changedProfileFields = (
  loaded: NostrProfile,
  form: NostrProfile,
): Partial<NostrProfile> => {
  const changes: Partial<NostrProfile> = {}
  const fields = Object.keys(EMPTY_FORM) as (keyof NostrProfile)[]
  fields.forEach((field) => {
    const value = form[field] ?? ""
    if (value !== (loaded[field] ?? "")) changes[field] = value
  })
  return changes
}

export const EditProfileUI: React.FC<EditProfileUIProps> = ({ profileEvent }) => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const [formData, setFormData] = useState<NostrProfile>(EMPTY_FORM)
  // What the form was filled with; a save sends only what differs from it.
  const loadedForm = useRef<NostrProfile>(EMPTY_FORM)

  let { updateNostrProfile, generateProfileImages } = useNostrProfile()
  const [isFormVisible, setIsFormVisible] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [generatingImages, setGeneratingImages] = useState(false)
  const [imageProgressMessage, setImageProgressMessage] = useState("")

  useEffect(() => {
    if (profileEvent?.content) {
      try {
        const parsedContent = JSON.parse(profileEvent.content)
        const text = (value: unknown) => (typeof value === "string" ? value : "")
        const loaded: NostrProfile = {
          username: text(parsedContent.username),
          name: text(parsedContent.name),
          nip05: text(parsedContent.nip05),
          picture: text(parsedContent.picture),
          lud16: text(parsedContent.lud16),
          about: text(parsedContent.about),
          website: text(parsedContent.website),
          banner: text(parsedContent.banner),
        }
        loadedForm.current = loaded
        setFormData(loaded)
        setIsFormVisible(true)
      } catch (error) {
        console.error("Error parsing content:", error)
      }
    }
  }, [profileEvent])

  const handleInputChange = (field: keyof NostrProfile, value: string) => {
    setFormData({
      ...formData,
      [field]: value,
    })
  }

  const copyToClipboard = async () => {
    if (profileEvent?.pubkey) {
      await Clipboard.setString(profileEvent.pubkey)
      Alert.alert("Copied to Clipboard", "The pubkey has been copied to your clipboard.")
    }
  }

  const handleGenerateImages = async () => {
    try {
      setGeneratingImages(true)
      setImageProgressMessage("Starting image generation...")

      const result = await generateProfileImages(formData, (message) => {
        setImageProgressMessage(message)
      })

      if (result) {
        // Update form data with generated image URLs
        // Already published by the generator: not a pending change.
        loadedForm.current = {
          ...loadedForm.current,
          picture: result.picture || loadedForm.current.picture,
          banner: result.banner ?? loadedForm.current.banner,
        }
        setFormData({
          ...formData,
          picture: result.picture || formData.picture,
          banner: result.banner,
        })
        Alert.alert("Success!", "Profile picture and banner generated successfully!")
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to generate images"
      Alert.alert("Error", message)
    } finally {
      setGeneratingImages(false)
      setImageProgressMessage("")
    }
  }

  return (
    <>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <>
          {/* Identity: the picture and the key it belongs to */}
          <Surface
            look={sg.list.surface}
            style={styles.panel}
            contentStyle={styles.identityContent}
          >
            <Surface look={sg.nameCard.avatar.surface} style={styles.profileImageFrame}>
              <Image
                source={{
                  uri:
                    formData.picture ||
                    "https://pfp.nostr.build/520649f789e06c2a3912765c0081584951e91e3b5f3366d2ae08501162a5083b.jpg",
                }}
                style={styles.profileImage}
                resizeMode="cover"
              />
            </Surface>
            {profileEvent?.pubkey && (
              <TouchableOpacity
                onPress={copyToClipboard}
                style={styles.pubkeyButton}
                accessibilityRole="button"
              >
                <Surface
                  look={sg.nameCard.pill.normal}
                  contentStyle={styles.pubkeyContainer}
                >
                  <Text
                    style={styles.pubkeyText}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                  >
                    {profileEvent?.pubkey ? nip19.npubEncode(profileEvent.pubkey) : null}
                  </Text>
                </Surface>
              </TouchableOpacity>
            )}
          </Surface>

          <ProfileForm
            formData={formData}
            handleInputChange={handleInputChange}
            updating={updating}
            generatingImages={generatingImages}
            imageProgressMessage={imageProgressMessage}
            onSubmit={async () => {
              const changes = changedProfileFields(loadedForm.current, formData)
              if (Object.keys(changes).length === 0) return
              setUpdating(true)
              try {
                await updateNostrProfile({ content: changes })
                loadedForm.current = { ...loadedForm.current, ...changes }
              } catch (error) {
                Alert.alert(
                  LL.Nostr.profileNotSavedTitle(),
                  error instanceof ProfileUnconfirmedError
                    ? LL.Nostr.profileNotSavedUnconfirmed()
                    : LL.Nostr.profileNotSavedFailed(),
                )
              } finally {
                setUpdating(false)
              }
            }}
            onGenerateImages={handleGenerateImages}
          />
        </>
      </ScrollView>
      {/* This screen has no Screen around it, so it makes room for the Android
          keyboard itself. */}
      <KeyboardSpacer unsafe />
    </>
  )
}

interface ProfileFormProps {
  formData: NostrProfile
  handleInputChange: (field: keyof NostrProfile, value: string) => void
  updating: boolean
  generatingImages: boolean
  imageProgressMessage: string
  onSubmit: () => void
  onGenerateImages: () => void
}

const ProfileForm: React.FC<ProfileFormProps> = ({
  formData,
  handleInputChange,
  updating,
  generatingImages,
  imageProgressMessage,
  onSubmit,
  onGenerateImages,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()

  // Every field shares the guide's field look.
  const fieldProps = {
    containerStyle: styles.inputContainer,
    inputContainerStyle: styles.inputField,
    inputStyle: styles.inputText,
    placeholderTextColor: sg.nameCard.field.placeholder,
    selectionColor: sg.color.accent,
    renderErrorMessage: false,
  }

  return (
    <View style={styles.formContainer}>
      <Surface
        look={sg.list.surface}
        style={styles.panel}
        contentStyle={styles.fieldsContent}
      >
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Username</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="Username"
            value={formData.username}
            onChangeText={(text) => handleInputChange("username", text)}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Name</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="Name"
            value={formData.name}
            onChangeText={(text) => handleInputChange("name", text)}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>NIP-05</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="NIP-05"
            value={formData.nip05}
            onChangeText={(text) => handleInputChange("nip05", text)}
          />
        </View>
      </Surface>

      <Surface
        look={sg.list.surface}
        style={styles.panel}
        contentStyle={styles.fieldsContent}
      >
        <View style={styles.inputGroup}>
          <Text style={styles.label}>Picture URL</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="Picture URL"
            value={formData.picture}
            onChangeText={(text) => handleInputChange("picture", text)}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Banner URL</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="Banner URL"
            value={formData.banner}
            onChangeText={(text) => handleInputChange("banner", text)}
          />
        </View>

        {/* Generate Images Button */}
        <View style={styles.inputGroup}>
          {generatingImages ? (
            <View style={styles.generatingContainer} accessibilityLiveRegion="polite">
              <ActivityIndicator size="small" color={sg.color.textMuted} />
              <Text style={styles.generatingText}>{imageProgressMessage}</Text>
            </View>
          ) : (
            <Surface look={sg.secondaryButton.surface} style={styles.generateButton}>
              <Button
                title="Generate Profile Images"
                onPress={onGenerateImages}
                type="clear"
                buttonStyle={styles.surfaceButton}
                titleStyle={styles.generateTitle}
                icon={{
                  name: "image",
                  type: "ionicon",
                  size: sg.size.icon.row,
                  color: sg.secondaryButton.icon.color,
                }}
              />
            </Surface>
          )}
        </View>
      </Surface>

      <Surface
        look={sg.list.surface}
        style={styles.panel}
        contentStyle={styles.fieldsContent}
      >
        <View style={styles.inputGroup}>
          <Text style={styles.label}>LUD-16</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="LUD-16"
            value={formData.lud16}
            onChangeText={(text) => handleInputChange("lud16", text)}
          />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.label}>Website</Text>
          <Input
            {...fieldProps}
            style={styles.input}
            placeholder="Website"
            value={formData.website}
            onChangeText={(text) => handleInputChange("website", text)}
          />
        </View>
      </Surface>

      {updating ? (
        <View style={styles.savingContainer}>
          <ActivityIndicator size="large" color={sg.color.textMuted} />
        </View>
      ) : (
        <Surface look={sg.primaryButton.surface} style={styles.saveButton}>
          <Button
            title="Save Changes"
            onPress={onSubmit}
            type="clear"
            buttonStyle={styles.surfaceButton}
            titleStyle={styles.saveTitle}
          />
        </Surface>
      )}
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    scroll: {
      backgroundColor: sg.color.page,
    },
    container: {
      flexGrow: 1,
      paddingHorizontal: sg.space.page,
      paddingTop: sg.space.page,
      paddingBottom: sg.size.actionHeight,
    },
    panel: {
      marginBottom: sg.space.xl,
    },
    identityContent: {
      alignItems: "center",
      padding: sg.space.page,
      gap: sg.space.xl,
    },
    profileImageFrame: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
    },
    profileImage: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
      borderRadius: sg.nameCard.avatar.surface.radius,
    },
    pubkeyButton: {
      alignSelf: "stretch",
      borderRadius: sg.nameCard.pill.normal.radius,
    },
    pubkeyContainer: {
      minHeight: sg.nameCard.pill.height,
      paddingHorizontal: sg.nameCard.pill.paddingRight,
      justifyContent: "center",
    },
    pubkeyText: {
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.text,
      fontVariant: ["tabular-nums" as const],
      textAlign: "center",
    },
    formContainer: {
      width: "100%",
    },
    fieldsContent: {
      padding: sg.space.xl,
      gap: sg.space.xl,
    },
    inputGroup: {
      width: "100%",
    },
    label: {
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      color: sg.color.textMuted,
      marginBottom: sg.space.tight,
      marginLeft: sg.space.xs,
    },
    inputContainer: {
      paddingHorizontal: 0,
    },
    inputField: {
      minHeight: sg.size.cardPillHeight + sg.space.xs,
      paddingHorizontal: sg.space.lg,
      borderRadius: sg.space.lg,
      borderBottomWidth: 0,
      backgroundColor: sg.row.avatarFill,
    },
    inputText: {
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    input: {
      width: "100%",
    },
    surfaceButton: {
      minHeight: sg.size.actionHeight,
      gap: sg.space.sm,
    },
    generateButton: {
      alignSelf: "stretch",
    },
    generateTitle: {
      fontFamily: sg.font[sg.secondaryButton.weight],
      fontSize: sg.type.button.size,
      color: sg.secondaryButton.text,
    },
    generatingContainer: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      minHeight: sg.size.actionHeight,
      gap: sg.space.md,
    },
    generatingText: {
      flexShrink: 1,
      fontFamily: sg.font.medium,
      fontSize: sg.type.rowTitle.size,
      color: sg.color.textMuted,
    },
    savingContainer: {
      minHeight: sg.size.actionHeight,
      justifyContent: "center",
      marginBottom: sg.space.page,
    },
    saveButton: {
      marginBottom: sg.space.page,
    },
    saveTitle: {
      fontFamily: sg.font[sg.primaryButton.weight],
      fontSize: sg.type.button.size,
      color: sg.primaryButton.text,
    },
  }
})
