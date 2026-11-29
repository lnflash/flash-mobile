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

const useStyles = makeStyles(({ colors }) => ({
  container: {
    marginBottom: 15,
  },
  input: {
    padding: 15,
    marginTop: 5,
    marginBottom: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.grey4,
    backgroundColor: colors.grey5,
    fontSize: 16,
    fontFamily: "Inter-Regular",
    color: colors.black,
  },
}))
