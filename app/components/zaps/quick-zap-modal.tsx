import { useStyleGuide } from "@app/rne-theme/style-guide"
import React, { useEffect, useRef, useState } from "react"
import {
  Modal,
  Pressable,
  TextInput,
  View,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from "react-native"
import { makeStyles, Text } from "@rneui/themed"
import AsyncStorage from "@react-native-async-storage/async-storage"
import Icon from "react-native-vector-icons/Ionicons"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useModalInsetStyle } from "@app/hooks/use-modal-insets"

const STORAGE_KEY = "@quick_zap_presets"
const TRANSPARENT = "transparent"
const INITIAL_PRESETS = [21, 100, 500, 1000]

type Props = {
  visible: boolean
  initialAmount?: number | null
  recipientName?: string
  onClose: () => void
  onZap: (amount: number, saveAsDefault: boolean) => Promise<void>
}

export const QuickZapModal: React.FC<Props> = ({
  visible,
  initialAmount,
  recipientName,
  onClose,
  onZap,
}) => {
  const guide = useStyleGuide()
  const styles = useStyles(guide)
  const { LL } = useI18nContext()
  const insetStyle = useModalInsetStyle(styles.sheet)

  const inputRef = useRef<TextInput>(null)
  const inFlightRef = useRef(false)
  const [amount, setAmount] = useState(initialAmount ? String(initialAmount) : "")
  const [saveAsDefault, setSaveAsDefault] = useState(true)
  const [loading, setLoading] = useState(false)
  const [presets, setPresets] = useState<number[]>([])

  // Load presets from storage on mount; seed with defaults only if nothing stored yet
  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
      if (raw) {
        try {
          setPresets(JSON.parse(raw))
        } catch {
          setPresets(INITIAL_PRESETS)
        }
      } else {
        setPresets(INITIAL_PRESETS)
      }
    })
  }, [])

  // Reset input when modal opens
  useEffect(() => {
    if (visible) {
      setAmount(initialAmount ? String(initialAmount) : "")
      setLoading(false)
      inFlightRef.current = false
      setTimeout(() => inputRef.current?.focus(), 100)
    }
  }, [visible])

  const sats = Number(amount) || 0
  const canAddToPresets = sats > 0 && !presets.includes(sats)

  const savePresets = (next: number[]) => {
    setPresets(next)
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  }

  const handleAddPreset = () => {
    if (!canAddToPresets) return
    savePresets([...presets, sats])
  }

  const handleRemovePreset = (preset: number) => {
    savePresets(presets.filter((p) => p !== preset))
  }

  const handleZap = async () => {
    if (sats <= 0 || inFlightRef.current) return
    inFlightRef.current = true
    setLoading(true)
    try {
      await onZap(sats, saveAsDefault)
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }

  const zapOpacity = loading ? 0.7 : 1

  return (
    // onRequestClose is the Android back button and gesture. Without it the
    // sheet could only be left by tapping the thin strip of backdrop that the
    // keyboard leaves, which on a small or large-text screen is nothing.
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        // Android: `undefined` on purpose. This sheet lives in a core Modal,
        // and ModalKeyboardInsets.kt lifts every Modal window above the
        // keyboard. A JS behavior here would stack on top of that. ENG-605.
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={[styles.sheet, insetStyle]} onPress={() => {}}>
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerText}>
                <Text style={styles.title}>Send Zap</Text>
                {recipientName ? (
                  <Text style={styles.subtitle}>to {recipientName}</Text>
                ) : null}
              </View>
              <Pressable
                onPress={onClose}
                hitSlop={12}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={LL.common.close()}
                testID="quick-zap-close"
              >
                <Icon name="close" size={24} color={guide.color.text} />
              </Pressable>
            </View>

            {/* Amount input */}
            <View style={styles.amountRow}>
              <TextInput
                ref={inputRef}
                style={[styles.amountInput, { color: guide.color.text }]}
                value={amount}
                onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ""))}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor={guide.color.textMuted}
                maxLength={8}
              />
              <Text style={styles.satsLabel}>sats</Text>
            </View>

            {/* Preset chips — scroll horizontally so custom amounts don't overflow */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.presets}
            >
              {presets.map((preset) => {
                const active = sats === preset
                return (
                  <Pressable
                    key={preset}
                    style={[
                      styles.chip,
                      {
                        borderColor: active ? guide.color.accent : guide.color.divider,
                        backgroundColor: active ? guide.row.avatarFill : "transparent",
                      },
                    ]}
                    onPress={() => setAmount(String(preset))}
                    onLongPress={() => handleRemovePreset(preset)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        { color: active ? guide.color.accent : guide.color.textMuted },
                      ]}
                    >
                      {preset}
                    </Text>
                    <Icon
                      name="close-circle"
                      size={13}
                      color={guide.color.textMuted}
                      style={styles.chipX}
                    />
                  </Pressable>
                )
              })}

              {/* Add current amount as a preset */}
              {canAddToPresets && (
                <Pressable
                  style={[
                    styles.chip,
                    styles.chipAdd,
                    { borderColor: guide.color.accent },
                  ]}
                  onPress={handleAddPreset}
                >
                  <Icon name="add" size={14} color={guide.color.accent} />
                  <Text
                    style={[
                      styles.chipText,
                      styles.chipTextAdd,
                      { color: guide.color.accent },
                    ]}
                  >
                    {sats}
                  </Text>
                </Pressable>
              )}
            </ScrollView>

            <Text style={styles.hintText}>Long press a custom amount to remove it</Text>

            {/* Save as default */}
            <Pressable
              style={styles.defaultRow}
              onPress={() => setSaveAsDefault((v) => !v)}
            >
              <View
                style={[
                  styles.checkbox,
                  {
                    borderColor: guide.color.accent,
                    backgroundColor: saveAsDefault ? guide.color.accent : TRANSPARENT,
                  },
                ]}
              />
              <Text style={styles.defaultText}>Save as default quick zap</Text>
            </Pressable>

            {/* Zap button */}
            <Pressable
              style={[
                styles.zapBtn,
                {
                  backgroundColor: sats > 0 ? guide.color.accent : guide.color.divider,
                  opacity: zapOpacity,
                },
              ]}
              onPress={handleZap}
              disabled={sats <= 0 || loading}
            >
              {loading ? (
                <ActivityIndicator color={guide.color.accentOnFill} />
              ) : (
                <Text style={styles.zapBtnText}>
                  {sats > 0 ? `Zap ${sats} sats` : "Enter an amount"}
                </Text>
              )}
            </Pressable>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const useStyles = makeStyles((_theme, guide: ReturnType<typeof useStyleGuide>) => ({
  flex: { flex: 1 },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: guide.color.page,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 40,
  },
  header: { flexDirection: "row", alignItems: "flex-start", marginBottom: 24 },
  headerText: { flex: 1 },
  closeBtn: {
    width: guide.size.headerButton,
    height: guide.size.headerButton,
    alignItems: "center",
    justifyContent: "center",
    marginTop: -8,
    marginRight: -8,
  },
  title: { fontSize: 20, fontFamily: guide.font.bold, color: guide.color.text },
  subtitle: { fontSize: 14, color: guide.color.textMuted, marginTop: 2 },
  amountRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
    borderBottomWidth: 2,
    borderBottomColor: guide.color.accent,
    paddingBottom: 8,
  },
  amountInput: { flex: 1, fontSize: 40, fontFamily: guide.font.bold, padding: 0 },
  satsLabel: {
    fontSize: 18,
    fontFamily: guide.font.semibold,
    color: guide.color.textMuted,
    marginLeft: 8,
  },
  presets: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 6,
    paddingRight: 4,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
  },
  chipAdd: {
    borderStyle: "dashed",
  },
  chipText: { fontFamily: guide.font.semibold, fontSize: 15 },
  chipX: { marginLeft: 4 },
  chipTextAdd: { marginLeft: 2 },
  hintText: { fontSize: 11, color: guide.color.textMuted, marginBottom: 18 },
  defaultRow: { flexDirection: "row", alignItems: "center", marginBottom: 24 },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    marginRight: 10,
  },
  defaultText: { fontSize: 14, color: guide.color.textMuted },
  zapBtn: { borderRadius: 16, paddingVertical: 16, alignItems: "center" },
  zapBtnText: {
    color: guide.color.accentOnFill,
    fontSize: guide.type.button.size,
    fontFamily: guide.font.semibold,
  },
}))
