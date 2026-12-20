import React, { useState } from "react"
import { Image, ImageSourcePropType, Text, View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"
import { makeStyles } from "@rneui/themed"

import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { initialsOf, textOf } from "./inbox-rows"

type Props = {
  /** The person's or group's own picture, when they have one. */
  uri?: string | null
  /** Their name, for the initials shown when there is no picture. */
  name?: string | null
  size?: number
  /** A picture shipped with the app, shown when they have none of their own. */
  fallback?: ImageSourcePropType
  testID?: string
}

/**
 * A round picture. Without one (or when it fails to load) it shows the name's
 * initials, or a person symbol when there is no name either. Nothing is
 * fetched from a third-party site to fill the gap.
 */
export const ChatAvatar: React.FC<Props> = ({
  uri: rawUri,
  name,
  size,
  fallback,
  testID,
}) => {
  // Profile fields are untyped JSON; only text can be a picture address.
  const uri = textOf(rawUri)
  const sg = useStyleGuide()
  const styles = useStyles()
  const [failedUri, setFailedUri] = useState<string | null>(null)
  const diameter = size ?? sg.size.rowAvatar
  const round = { width: diameter, height: diameter, borderRadius: diameter / 2 }

  if (uri.startsWith("https://") && failedUri !== uri) {
    return (
      <Image
        source={{ uri }}
        style={[styles.fill, round]}
        onError={() => setFailedUri(uri)}
        testID={testID}
      />
    )
  }
  if (fallback) {
    return <Image source={fallback} style={[styles.fill, round]} testID={testID} />
  }
  const initials = initialsOf(name)
  return (
    <View style={[styles.fill, styles.centered, round]} testID={testID}>
      {initials ? (
        <Text style={[styles.initials, { fontSize: diameter * 0.36 }]}>{initials}</Text>
      ) : (
        <Icon name="person" size={diameter * 0.5} color={sg.color.textMuted} />
      )}
    </View>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    fill: { backgroundColor: sg.row.avatarFill },
    centered: { alignItems: "center", justifyContent: "center" },
    initials: { color: sg.color.textMuted, fontFamily: sg.font.semibold },
  }
})
