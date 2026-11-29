import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { Dropdown } from "react-native-element-dropdown"
import { useI18nContext } from "@app/i18n/i18n-react"

type Props = {
  label: string
  placeholder: string
  data: any[]
  value: string
  errorMsg?: string
  isOptional?: boolean
  onChange: (val: string) => void
}

const DropDownField: React.FC<Props> = ({
  label,
  placeholder,
  data,
  value,
  errorMsg,
  isOptional,
  onChange,
}) => {
  const styles = useStyles()
  const { colors } = useTheme().theme
  const { LL } = useI18nContext()

  return (
    <View style={styles.wrapper}>
      <Text type="bl" bold>
        {label}
        {isOptional && (
          <Text type="caption" color={colors.grey2}>
            {LL.AccountUpgrade.optional()}
          </Text>
        )}
      </Text>
      <Dropdown
        style={styles.dropdown}
        containerStyle={styles.container}
        selectedTextStyle={{ color: colors.black }}
        itemTextStyle={{ color: colors.black }}
        placeholderStyle={{ color: colors.placeholder }}
        itemContainerStyle={{ backgroundColor: colors.grey5 }}
        activeColor={colors.grey4}
        data={data}
        search={false}
        maxHeight={300}
        labelField="label"
        valueField="value"
        placeholder={placeholder}
        value={value}
        onChange={(item) => onChange(item.value)}
      />
      {!!errorMsg && (
        <Text type="caption" color={colors.red}>
          {errorMsg}
        </Text>
      )}
    </View>
  )
}

export default DropDownField

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    wrapper: {
      marginBottom: g.space.xl,
    },
    dropdown: {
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
      fontFamily: "Inter-Regular",
    },
    container: {
      marginTop: 5,
    },
  }
})
