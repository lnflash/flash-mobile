import { layout } from "./layout"
import React from "react"
import {
  Text,
  Pressable,
  View,
  TextInput,
  StyleSheet,
  TextInputProps,
  TextStyle,
} from "react-native"
import { useTheme } from "@rneui/themed"
import { PillButton } from "@app/components/style-guide/pill-button"
export function colors(dark: boolean) {
  return dark
    ? {
        bg: "#090b0e",
        surface: "#191d22",
        line: "#343a42",
        ink: "#f2f6f4",
        muted: "#acb5bd",
        brand: "#48dcb0",
        tint: "#16382f",
        danger: "#ff9b96",
      }
    : {
        bg: "#f5f8f6",
        surface: "#ffffff",
        line: "#d7e1dd",
        ink: "#112821",
        muted: "#50665d",
        brand: "#006e53",
        tint: "#def3e9",
        danger: "#a22e2a",
      }
}
export const useColors = () => colors(useTheme().theme.mode === "dark")
export function Txt({
  children,
  kind = "body",
  center = false,
  testID,
}: {
  children: React.ReactNode
  kind?: "body" | "title" | "sub" | "strong" | "amount" | "tag" | "error"
  center?: boolean
  testID?: string
}) {
  const c = useColors()
  const typography: TextStyle = {
    color:
      kind === "sub"
        ? c.muted
        : kind === "tag"
        ? c.brand
        : kind === "error"
        ? c.danger
        : c.ink,
    fontFamily: kind === "body" || kind === "sub" ? "Inter-Regular" : "Inter-SemiBold",
    fontSize: {
      body: 16,
      title: 31,
      sub: 14,
      strong: 17,
      amount: 40,
      tag: 12,
      error: 15,
    }[kind],
    textAlign: center ? "center" : "left",
  }
  return (
    <Text testID={testID} style={typography}>
      {children}
    </Text>
  )
}
export const Action = ({
  label,
  onPress,
  disabled = false,
  secondary = false,
  id,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  secondary?: boolean
  id?: string
}) => (
  <PillButton
    variant={secondary ? "secondary" : "primary"}
    label={label}
    icon="arrowRight"
    onPress={onPress}
    disabled={disabled}
    testID={id}
  />
)
export function Item({
  label,
  detail,
  onPress,
  left,
  id,
}: {
  label: string
  detail?: string
  onPress?: () => void
  left?: React.ReactNode
  id?: string
}) {
  const c = useColors()
  const content = (
    <>
      {left}
      <View style={layout.itemText}>
        <Txt kind="strong">{label}</Txt>
        {detail ? <Txt kind="sub">{detail}</Txt> : null}
      </View>
      {onPress ? <Text style={[layout.chevron, { color: c.muted }]}>›</Text> : null}
    </>
  )
  const style = {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
    borderRadius: 18,
    backgroundColor: c.surface,
    flexDirection: "row" as const,
    gap: 12,
    alignItems: "center" as const,
    minHeight: 55,
  }
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      testID={id}
      accessibilityLabel={[label, detail].filter(Boolean).join(", ")}
      onPress={onPress}
      style={({ pressed }) => [style, { opacity: pressed ? 0.72 : 1 }]}
    >
      {content}
    </Pressable>
  ) : (
    <View testID={id} style={style}>
      {content}
    </View>
  )
}
export function Field(p: TextInputProps) {
  const c = useColors()
  return (
    <TextInput
      autoCorrect={false}
      autoCapitalize="none"
      placeholderTextColor={c.muted}
      {...p}
      style={[
        [layout.input, { backgroundColor: c.surface, borderColor: c.line, color: c.ink }],
        p.style,
      ]}
    />
  )
}
export function Chip({
  label,
  onPress,
  selected = false,
  id,
}: {
  label: string
  onPress: () => void
  selected?: boolean
  id?: string
}) {
  const c = useColors()
  return (
    <Pressable
      testID={id}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[
        layout.chip,
        {
          backgroundColor: selected ? c.tint : c.surface,
          borderColor: selected ? c.brand : c.line,
        },
      ]}
    >
      <Text style={[layout.strong, { color: selected ? c.brand : c.ink }]}>{label}</Text>
    </Pressable>
  )
}
