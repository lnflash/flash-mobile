import { StyleSheet, View } from "react-native"
import QRCode from "react-native-qrcode-svg"

import { useStyleGuide } from "@app/rne-theme/style-guide"

export const QrCodeComponent = ({ otpauth }: { otpauth: string }) => {
  const sg = useStyleGuide()

  return (
    <View style={[styles.field, { padding: sg.space.xl, borderRadius: sg.space.lg }]}>
      <QRCode
        value={otpauth}
        size={200}
        //   logo={require("./path/to/your/logo.png")} // Optional: If you want to include a logo within the QR code.
        //   logoSize={30}
        //   logoBackgroundColor="transparent"
      />
    </View>
  )
}

const QR_BACKGROUND = "#FFFFFF"

const styles = StyleSheet.create({
  field: {
    // The QR is drawn black on its invariant white background in either mode.
    backgroundColor: QR_BACKGROUND,
    alignSelf: "center",
  },
})
