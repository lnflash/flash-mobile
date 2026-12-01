import React from "react"
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const shapes = {
  home: "M3.1 11.2 11 4.3a1.5 1.5 0 0 1 2 0l7.9 6.9v8.1c0 .9-.6 1.5-1.5 1.5h-4.2v-6.5H8.8v6.5H4.6c-.9 0-1.5-.6-1.5-1.5z",
  chat: "M6.4 4.2h11.2a3.4 3.4 0 0 1 3.4 3.4V14a3.4 3.4 0 0 1-3.4 3.4h-6.4l-5.8 3.7.7-3.8A3.4 3.4 0 0 1 3 14V7.6a3.4 3.4 0 0 1 3.4-3.4z",
  map: "M12 21.4s-7.3-6.5-7.3-12a7.3 7.3 0 1 1 14.6 0c0 5.5-7.3 12-7.3 12z M15 9.4a3 3 0 1 0-6 0 3 3 0 1 0 6 0z",
  scan: "M8.4 3.5H5.8a2.3 2.3 0 0 0-2.3 2.3v2.6m12.1-4.9h2.6a2.3 2.3 0 0 1 2.3 2.3v2.6m0 7.2v2.6a2.3 2.3 0 0 1-2.3 2.3h-2.6m-7.2 0H5.8a2.3 2.3 0 0 1-2.3-2.3v-2.6",
} as const

export type TabArtworkName = keyof typeof shapes

const finishes = {
  light: {
    selected: ["#68D5AD", "#24A47F", "#087250"],
    idle: ["#8592A0", "#505D6D", "#343F4E"],
    selectedEdge: "#086548",
    idleEdge: "#646E7C",
  },
  dark: {
    selected: ["#B3FBE1", "#4CD5A4", "#28A57E"],
    idle: ["#F1F3F9", "#B4BDCB", "#8892A4"],
    selectedEdge: "#72E3BB",
    idleEdge: "#C5CBD5",
  },
} as const

export function TabArtwork({
  name,
  focused,
}: {
  name: TabArtworkName
  focused: boolean
}) {
  const sg = useStyleGuide()
  const finish = finishes[sg.mode]
  const id = `tab-metal-${name}`
  const metal = `url(#${id})`
  const ink = focused ? finish.selectedEdge : finish.idleEdge
  const colors = focused ? finish.selected : finish.idle
  const solid = focused && name !== "scan"
  return (
    <Svg
      width={sg.size.icon.tab}
      height={sg.size.icon.tab}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`tab-symbol-${name}`}
    >
      <Defs>
        <LinearGradient id={id} x1="26%" y1="0%" x2="68%" y2="100%">
          <Stop offset={0} stopColor={colors[0]} />
          <Stop offset={0.48} stopColor={colors[1]} />
          <Stop offset={1} stopColor={colors[2]} />
        </LinearGradient>
      </Defs>
      <Path
        d={shapes[name]}
        fill={solid ? metal : "none"}
        fillRule="evenodd"
        stroke={solid ? ink : metal}
        strokeWidth={solid ? 1.1 : focused ? 2.8 : 1.9}
      />
      {name === "chat" && (
        <Path
          d="M7.7 9.2h8.6M7.7 12.3h5.2"
          stroke={focused ? "#095F4C" : ink}
          strokeWidth={1.4}
        />
      )}
      {name === "scan" && (
        <Path
          d={focused ? "M6.6 10.3h10.8v3.4H6.6z" : "M6 12h12"}
          fill={focused ? metal : "none"}
          stroke={ink}
          strokeWidth={focused ? 0.8 : 1.7}
        />
      )}
    </Svg>
  )
}
