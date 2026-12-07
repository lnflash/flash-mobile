import { useState } from "react"
import { Text, TouchableOpacity, View } from "react-native"
import { makeStyles } from "@rneui/themed"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

type Props = {
  name: string
  children: React.ReactNode
  collapsible?: boolean
}

export const SettingsGroup: React.FC<Props> = ({
  name,
  children,
  collapsible = false,
}) => {
  const styles = useStyles()
  const sg = useStyleGuide()

  const [isExpanded, setIsExpanded] = useState(false)
  const isOpen = !collapsible || isExpanded

  return (
    <View>
      {collapsible ? (
        <TouchableOpacity
          onPress={() => setIsExpanded((expanded) => !expanded)}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={name}
          testID={name + "-group"}
        >
          <Text style={styles.headerText}>{name}</Text>
          <View style={[styles.disclosure, isExpanded && styles.disclosureOpen]}>
            <SgIcon name="chevron" size={sg.size.icon.row} look={sg.list.headerIcon} />
          </View>
        </TouchableOpacity>
      ) : (
        <Text accessibilityRole="header" style={styles.staticHeaderText}>
          {name}
        </Text>
      )}
      {isOpen && (
        <Surface look={sg.list.surface} contentStyle={styles.surfaceContent}>
          {children}
        </Surface>
      )}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    headerButton: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      minHeight: sg.size.listHeaderHeight,
      paddingLeft: sg.space.md,
      marginBottom: sg.space.sm,
    },
    staticHeaderText: {
      paddingLeft: sg.space.md,
      marginBottom: sg.space.xs,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    headerText: {
      flex: 1,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    disclosure: {
      width: sg.size.headerButton,
      height: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    disclosureOpen: {
      transform: [{ rotate: "90deg" }],
    },
    surfaceContent: {
      paddingVertical: sg.space.xs,
    },
  }
})
