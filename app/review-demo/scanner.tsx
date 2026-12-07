import { layout } from "./layout"
import React, { useRef, useState } from "react"
import { View } from "react-native"
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  useCodeScanner,
} from "react-native-vision-camera"
import { Action, Txt } from "./controls"
export function DemoScanner({ scan }: { scan: (text: string) => boolean }) {
  const device = useCameraDevice("back"),
    perm = useCameraPermission(),
    [open, O] = useState(false),
    [error, E] = useState(""),
    last = useRef("")
  const scanner = useCodeScanner({
    codeTypes: ["qr"],
    onCodeScanned: (codes) => {
      const s = codes[0]?.value
      if (!s || last.current === s) return
      last.current = s
      if (scan(s)) {
        O(false)
        E("")
      } else E("Use a Flash demo QR. Real payment requests are ignored.")
    },
  })
  return (
    <>
      {open && perm.hasPermission && device ? (
        <>
          <View style={layout.camera}>
            <Camera style={layout.fill} device={device} isActive codeScanner={scanner} />
          </View>
          <Action secondary label="Close camera" onPress={() => O(false)} />
        </>
      ) : (
        <Action
          secondary
          label="Scan a demo QR"
          onPress={async () => {
            if (!device) {
              E("Camera unavailable. Choose a sample below.")
              return
            }
            try {
              const ok = perm.hasPermission || (await perm.requestPermission())
              if (ok) {
                last.current = ""
                E("")
                O(true)
              } else E("Camera permission off. Choose a sample below.")
            } catch {
              E("Camera unavailable. Choose a sample below.")
            }
          }}
        />
      )}
      {error ? <Txt kind="sub">{error}</Txt> : null}
    </>
  )
}
