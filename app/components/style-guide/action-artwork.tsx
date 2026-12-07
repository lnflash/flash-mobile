import React from "react"
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from "react-native-svg"

import { BitcoinCoin } from "./coins"
import { SgIcon, SgIconName } from "./sg-icon"
import { useStyleGuide } from "@app/rne-theme/style-guide"

const enamel = {
  contactlessCard: ["#C7C2FF", "#7777E8", "#38367C"],
  topUpCashOut: ["#96EDDC", "#3AB99F", "#086955"],
  price: ["#9CE2FF", "#4C94D9", "#285584"],
  swap: ["#ACF3E3", "#44B7B0", "#167176"],
} as const

type EnamelAction = keyof typeof enamel

function design(name: EnamelAction, coat: string) {
  switch (name) {
    case "contactlessCard":
      return (
        <G rotation={-12} origin="16,16">
          <Rect x={3} y={7} width={26} height={19} rx={4} fill={coat} stroke="#44428B" />
          <Path d="M7 8h17" stroke="#F4EDFF" strokeOpacity={0.8} strokeLinecap="round" />
          <Rect x={7} y={13} width={6.4} height={5.2} rx={1.4} fill="#FFDC89" />
          <Path d="M7 15.6h3m.5-2.4v5" stroke="#865F29" strokeWidth={0.8} />
          <Path
            d="M19 14a3.1 3.1 0 0 1 0 4m3-6a6.3 6.3 0 0 1 0 8"
            fill="none"
            stroke="#FFF"
            strokeWidth={1.8}
            strokeLinecap="round"
          />
        </G>
      )
    case "topUpCashOut":
      return (
        <G strokeLinejoin="round">
          <Path
            d="M3.5 13V9.4c0-1.3.7-2.1 2-2.4l16-3.2c1.3-.2 2.1.5 2.1 1.6v7.1z"
            fill="#27776E"
            stroke="#155E51"
          />
          <Path d="m6 9 14.4-3" stroke="#B6F6D9" strokeLinecap="round" />
          <Rect
            x={3.5}
            y={10}
            width={25.5}
            height={18}
            rx={4}
            fill={coat}
            stroke="#196B61"
          />
          <Path d="M7 11.4h18" stroke="#D7FFF0" strokeLinecap="round" />
          <Path
            d="M11 23v-9m-3 3 3-3 3 3m6-2v9m-3-3 3 3 3-3"
            fill="none"
            stroke="#083F3D"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </G>
      )
    case "price":
      return (
        <G>
          <Rect x={3} y={4} width={26} height={24} rx={5} fill={coat} stroke="#326781" />
          <Path d="M8 5.5h15" stroke="#E1F7FF" strokeLinecap="round" />
          <Path
            d="M7.5 23.2h17"
            stroke="#163B64"
            strokeOpacity={0.55}
            strokeLinecap="round"
          />
          <Path
            d="m7.5 20 5.4-5.9 3.7 2.5 7.1-8"
            fill="none"
            stroke="#163D64"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m7.5 19.4 5.4-5.9 3.7 2.5 7.1-8"
            fill="none"
            stroke="#FFF"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={23.7}
            cy={8}
            r={2.5}
            fill="#B2FFDB"
            stroke="#275F70"
            strokeWidth={0.8}
          />
        </G>
      )
    case "swap":
      return (
        <G strokeLinejoin="round">
          <Path
            d="M5 12c0-3.3 2.1-5.4 5.5-5.4h10V3l7.2 6.3-7.2 6.2V12H11c-2 0-3 .8-3 2.7H5z"
            fill={coat}
            stroke="#16756B"
          />
          <Path
            d="M27 20c0 3.3-2.1 5.4-5.5 5.4h-10V29l-7.2-6.3 7.2-6.2V20H21c2 0 3-.8 3-2.7h3z"
            fill="#768FCA"
            stroke="#465783"
          />
          <Path
            d="M10 8h10m-8 14h8"
            stroke="#E3FCFF"
            strokeLinecap="round"
            strokeOpacity={0.8}
          />
        </G>
      )
  }
}

export function ActionArtwork({ name, size }: { name: SgIconName; size: number }) {
  const sg = useStyleGuide()
  if (name === "bitcoin") return <BitcoinCoin size={size} />
  if (!(name in enamel)) {
    return <SgIcon name={name} look={sg.secondaryButton.icon} size={size} />
  }
  const action = name as EnamelAction
  const colors = enamel[action]
  const id = `enamel-${action}`
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        <LinearGradient id={id} x1="10%" y1="0%" x2="72%" y2="100%">
          <Stop offset={0} stopColor={colors[0]} />
          <Stop offset={0.52} stopColor={colors[1]} />
          <Stop offset={1} stopColor={colors[2]} />
        </LinearGradient>
      </Defs>
      {design(action, `url(#${id})`)}
    </Svg>
  )
}
