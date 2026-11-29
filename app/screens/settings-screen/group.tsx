import { useState } from "react"
import { TouchableOpacity, View } from "react-native"
import { makeStyles, Text, Divider } from "@rneui/themed"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

export const SettingsGroup: React.FC<{
  name?: string
  items: React.FC[]
  initiallyExpanded?: boolean
}> = ({ name, items, initiallyExpanded = false }) => {
  const styles = useStyles()
  const sg = useStyleGuide()

  const [isExpanded, setIsExpanded] = useState(initiallyExpanded)

  const filteredItems = items.filter((x) => x({}) !== null)

  return (
    <View style={styles.container}>
      {name && (
        <TouchableOpacity
          onPress={() => setIsExpanded(!isExpanded)}
          style={styles.headerContainer}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={name}
          {...testProps(name + "-group")}
        >
          <Text style={styles.headerText}>{name}</Text>
          <View style={[styles.disclosure, isExpanded && styles.disclosureOpen]}>
            <SgIcon name="chevron" size={sg.size.icon.row} look={sg.list.headerIcon} />
          </View>
        </TouchableOpacity>
      )}
      {isExpanded && (
        <Surface
          look={sg.list.surface}
          style={styles.groupCard}
          contentStyle={styles.groupContent}
        >
          {filteredItems.map((Element, index) => (
            <View key={index}>
              <Element />
              {index < filteredItems.length - 1 && (
                <Divider color={sg.color.divider} style={styles.divider} />
              )}
            </View>
          ))}
        </Surface>
      )}
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    container: {
      marginBottom: sg.space.xs,
    },
    headerContainer: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      minHeight: sg.size.listHeaderHeight,
      paddingLeft: sg.space.md,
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
    groupCard: {
      marginTop: sg.space.sm,
    },
    groupContent: {
      paddingVertical: sg.space.xs,
    },
    divider: {
      marginHorizontal: sg.space.xl,
    },
  }
})
