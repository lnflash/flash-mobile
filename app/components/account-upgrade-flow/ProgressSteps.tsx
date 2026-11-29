import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"
import { Icon, makeStyles, Text, useTheme } from "@rneui/themed"

type Props = {
  numOfSteps: number
  currentStep: number
}

const ProgressSteps: React.FC<Props> = ({ numOfSteps, currentStep }) => {
  const styles = useStyles()
  const { colors } = useTheme().theme

  const renderStep = (i: number) => {
    if (currentStep === i + 1) {
      return (
        <View style={[styles.step, styles.currentStep]}>
          <Text type="bl" style={styles.currentStepText}>
            {i + 1}
          </Text>
        </View>
      )
    } else if (currentStep > i + 1) {
      return (
        <Icon name={"checkmark-circle"} size={40} color={colors.green} type="ionicon" />
      )
    } else {
      return (
        <View style={styles.step}>
          <Text type="bl" color={colors.grey2}>
            {i + 1}
          </Text>
        </View>
      )
    }
  }

  return (
    <View style={styles.wrapper}>
      {Array(numOfSteps)
        .fill(0)
        .map((_, i) => (
          <>
            {renderStep(i)}
            {i + 1 < numOfSteps && (
              <View
                style={[
                  styles.separator,
                  currentStep <= i + 1 ? { backgroundColor: colors.grey2 } : {},
                ]}
              />
            )}
          </>
        ))}
    </View>
  )
}

export default ProgressSteps

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    wrapper: {
      flexDirection: "row",
      alignItems: "center",
      marginHorizontal: 20,
      marginVertical: 10,
    },
    separator: {
      flex: 1,
      height: 3,
      backgroundColor: g.color.divider,
      marginHorizontal: 5,
    },
    step: {
      backgroundColor: g.list.surface.fill,
      width: 35,
      height: 35,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 1000,
      borderWidth: 2,
      borderColor: g.nameCard.field.idleBorder,
    },
    currentStep: {
      backgroundColor: g.nameCard.pill.normal.fill,
      borderColor: g.color.accent,
    },
    currentStepText: {
      fontFamily: g.font.semibold,
      color: g.color.accentText,
    },
  }
})
