import React from "react"
import { View } from "react-native"
import { Input, makeStyles, Text } from "@rneui/themed"

import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { Surface } from "../style-guide/surface"

type Props = {
  title: string
  email?: string
  setEmail: (val: string) => void
}

const EmailInput: React.FC<Props> = ({ title, email, setEmail }) => {
  const styles = useStyles()
  const sg = useStyleGuide()

  return (
    <View style={styles.wrapper}>
      {title ? (
        <Text type={"p1"} style={styles.header}>
          {title}
        </Text>
      ) : null}
      <Surface
        look={sg.list.surface}
        style={styles.inputSurface}
        contentStyle={styles.inputContainer}
      >
        <Input
          placeholder={"friend@email.com"}
          placeholderTextColor={sg.color.textMuted}
          containerStyle={styles.inputComponentContainerStyle}
          inputContainerStyle={styles.inputContainerStyle}
          inputStyle={styles.inputStyle}
          renderErrorMessage={false}
          textContentType="emailAddress"
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
          autoFocus={true}
        />
      </Surface>
    </View>
  )
}

export default EmailInput

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    wrapper: {},
    header: {
      marginBottom: sg.space.tight,
      color: sg.color.textMuted,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
    inputSurface: {
      marginBottom: sg.space.md,
    },
    inputContainer: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.xl,
    },
    inputComponentContainerStyle: {
      flex: 1,
      marginLeft: 0,
      marginRight: 0,
      paddingLeft: 0,
      paddingRight: 0,
    },
    inputContainerStyle: {
      minHeight: sg.size.rowHeight,
      borderWidth: 0,
      borderBottomWidth: 0,
      backgroundColor: "transparent",
      paddingHorizontal: 0,
    },
    inputStyle: {
      minHeight: sg.size.rowHeight,
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.button.size,
      paddingHorizontal: 0,
      paddingVertical: 0,
      textAlignVertical: "center" as const,
    },
  }
})
