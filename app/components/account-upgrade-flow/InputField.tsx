import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useState } from "react"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { TextInput, TextInputProps, View } from "react-native"
import { useI18nContext } from "@app/i18n/i18n-react"

type Props = {
  label: string
  errorMsg?: string
  isOptional?: boolean
} & TextInputProps

const InputField: React.FC<Props> = ({
  label,
  errorMsg,
  isOptional,
  placeholder,
  value,
  editable,
  autoCapitalize,
  keyboardType,
  onChangeText,
}) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  const [isFocused, setIsFocused] = useState(false)

  return (
    <View style={styles.container}>
      <Text type="bl" bold>
        {label}
        {isOptional && (
          <Text type="caption" color={colors.grey2}>
            {LL.AccountUpgrade.optional()}
          </Text>
        )}
      </Text>
      <TextInput
        style={[styles.input, isFocused ? { borderColor: colors.primary } : {}]}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        value={value}
        editable={editable}
        onChangeText={onChangeText}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
      />
      {!!errorMsg && (
        <Text type="caption" color={colors.red}>
          {errorMsg}
        </Text>
      )}
    </View>
  )
}

export default InputField

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      marginBottom: g.space.xl,
    },
    input: {
      minHeight: g.size.headerButton,
      paddingHorizontal: g.space.lg,
      padding: 15,
      marginTop: 5,
      marginBottom: 2,
      borderRadius: g.space.lg,
      borderWidth: g.nameCard.field.border,
      borderColor: g.nameCard.field.idleBorder,
      backgroundColor: g.nameCard.field.fill,
      fontSize: 16,
      fontFamily: g.font.regular,
      color: g.color.text,
    },
  }
})
