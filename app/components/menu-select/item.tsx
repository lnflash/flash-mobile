import React from "react"
import { ActivityIndicator, View } from "react-native"

import { ListItem, ListItemProps, makeStyles } from "@rneui/themed"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"

export type ItemProps = {
  children: React.ReactNode
  value: string
  selected: boolean
  onChange: (optionKey: string) => Promise<void>
  loading: boolean
  setLoading: React.Dispatch<React.SetStateAction<boolean>>
  testPropId?: string
} & ListItemProps

export const Item: React.FC<ItemProps> = ({
  children,
  value,
  selected,
  onChange,
  loading,
  testPropId,
  setLoading,
  ...props
}) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles()

  const [showActivityIndicator, setShowActivityIndicator] = React.useState(false)

  const onPress = async () => {
    if (selected || loading) return

    setLoading(true)
    setShowActivityIndicator(true)

    try {
      await onChange(value)
    } catch {
      toastShow({ message: (ll) => ll.errors.generic(), currentTranslation: LL })
    } finally {
      setLoading(false)
      setShowActivityIndicator(false)
    }
  }

  return (
    <ListItem
      {...props}
      key={value}
      onPress={onPress}
      containerStyle={[styles.row, selected && styles.selected]}
      testID={testPropId ?? props.testID}
      accessible
      accessibilityRole="radio"
      disabled={loading}
      accessibilityState={{
        checked: selected,
        selected,
        disabled: loading,
        busy: showActivityIndicator,
      }}
    >
      <ListItem.Title style={styles.title}>{children}</ListItem.Title>
      <View style={styles.iconContainer}>
        {showActivityIndicator && (
          <ActivityIndicator color={sg.color.textMuted} size="small" />
        )}
        {selected && (
          <SgIcon
            name="check"
            size={sg.size.icon.row}
            look={{ color: sg.color.accent, strokeWidth: sg.list.seeAll.strokeWidth }}
          />
        )}
      </View>
    </ListItem>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    row: {
      backgroundColor: "transparent",
      minHeight: sg.size.rowHeight,
      paddingVertical: sg.space.sm,
      paddingHorizontal: sg.space.xl,
    },
    selected: {
      backgroundColor: sg.row.avatarFill,
    },
    iconContainer: {
      width: sg.size.icon.row,
      alignItems: "center",
    },
    title: {
      flex: 1,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
  }
})
