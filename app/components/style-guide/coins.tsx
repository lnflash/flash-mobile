import React from "react"
import { View } from "react-native"
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  RadialGradient,
  Stop,
} from "react-native-svg"

import { useStyleGuide } from "@app/rne-theme/style-guide"

/** The dollar sign on the Cash coin. */
const DOLLAR =
  "M24.0342 33.578C22.4049 33.578 21.0356 33.3353 19.9262 32.85C18.8342 32.3473 18.0022 31.6453 17.4302 30.744C16.8756 29.8253 16.5982 28.742 16.5982 27.494H19.9262C19.9262 28.0313 20.0649 28.5427 20.3422 29.028C20.6196 29.5133 21.0529 29.912 21.6422 30.224C22.2489 30.5187 23.0462 30.666 24.0342 30.666C25.3342 30.666 26.3222 30.4147 26.9982 29.912C27.6742 29.4093 28.0122 28.7853 28.0122 28.04C28.0122 27.364 27.7176 26.8007 27.1282 26.35C26.5562 25.8993 25.6636 25.622 24.4502 25.518L22.9942 25.388C21.2089 25.2147 19.7876 24.6773 18.7302 23.776C17.6729 22.8573 17.1442 21.5573 17.1442 19.876C17.1442 18.7147 17.4042 17.7353 17.9242 16.938C18.4616 16.1407 19.2242 15.5427 20.2122 15.144C21.2176 14.728 22.4049 14.52 23.7742 14.52C25.1956 14.52 26.4002 14.754 27.3882 15.222C28.3936 15.69 29.1562 16.366 29.6762 17.25C30.2136 18.1167 30.4822 19.174 30.4822 20.422H27.1542C27.1542 19.8847 27.0242 19.3907 26.7642 18.94C26.5216 18.4893 26.1489 18.1253 25.6462 17.848C25.1609 17.5707 24.5369 17.432 23.7742 17.432C23.0809 17.432 22.4916 17.536 22.0062 17.744C21.5209 17.952 21.1482 18.238 20.8882 18.602C20.6282 18.966 20.4982 19.3907 20.4982 19.876C20.4982 20.4827 20.7149 21.02 21.1482 21.488C21.5989 21.956 22.3182 22.2333 23.3062 22.32L24.7622 22.45C26.7556 22.6233 28.3502 23.178 29.5462 24.114C30.7596 25.05 31.3662 26.3587 31.3662 28.04C31.3662 29.2013 31.0716 30.198 30.4822 31.03C29.9102 31.8447 29.0782 32.4773 27.9862 32.928C26.8942 33.3613 25.5769 33.578 24.0342 33.578ZM22.4482 36.854V33.058H25.4642V36.854H22.4482ZM22.3442 15.794V11.998H25.3602V15.794H22.3442Z"

/** The Bitcoin sign on the Bitcoin coin, drawn rather than typed: its body and two ticks. */
const BITCOIN = [
  "M20.744 34.1301V31.1661H25.502C26.3687 31.1661 27.0274 30.9321 27.478 30.4641C27.9287 29.9788 28.154 29.3201 28.154 28.4881C28.154 27.6561 27.9287 27.0148 27.478 26.5641C27.0274 26.0961 26.3687 25.8621 25.502 25.8621H20.744V23.6001H25.242C26.5074 23.6001 27.634 23.7561 28.622 24.0681C29.6274 24.3628 30.4074 24.8655 30.962 25.5761C31.534 26.2868 31.82 27.2401 31.82 28.4361V28.8001C31.82 29.9268 31.5687 30.8888 31.066 31.6861C30.5807 32.4661 29.844 33.0728 28.856 33.5061C27.8854 33.9221 26.6807 34.1301 25.242 34.1301H20.744ZM17.65 34.1301V14.8901H21.264V34.1301H17.65ZM20.744 25.2641V23.0021H24.8C25.684 23.0021 26.334 22.7681 26.75 22.3001C27.166 21.8321 27.374 21.2081 27.374 20.4281C27.374 19.6481 27.166 19.0241 26.75 18.5561C26.334 18.0881 25.684 17.8541 24.8 17.8541H20.744V14.8901H24.462C26.6114 14.8901 28.2407 15.3408 29.35 16.2421C30.4767 17.1435 31.04 18.4348 31.04 20.1161V20.4801C31.04 21.6588 30.754 22.6035 30.182 23.3141C29.6274 24.0075 28.856 24.5101 27.868 24.8221C26.88 25.1168 25.7447 25.2641 24.462 25.2641H20.744Z",
  "M22.2604 12H25.2604V16H22.2604V12Z",
  "M22.2604 33H25.2604V37H22.2604V33Z",
]

type Metal = {
  /** The rim: a diagonal sweep of five stops. */
  rim: [string, string, string, string, string]
  /** The face: a radial light from the upper left, three stops. */
  face: [string, string, string]
  /** The sign's drop shadow and its opacity. */
  signShadow: string
  signShadowOpacity: number
  /** The fine inner ring's opacity. */
  ringOpacity: number
}

const CASH: Metal = {
  rim: ["#C9F7CD", "#46B852", "#0F6420", "#5CCB67", "#2A8F37"],
  face: ["#7FE086", "#34A941", "#17702A"],
  signShadow: "#0B3D15",
  signShadowOpacity: 0.5,
  ringOpacity: 0.28,
}

const GOLD: Metal = {
  rim: ["#FFF3C2", "#E7B22C", "#8A5D00", "#F5CB55", "#B8860B"],
  face: ["#FFE895", "#EFBE3C", "#B07E08"],
  signShadow: "#6B4700",
  signShadowOpacity: 0.6,
  ringOpacity: 0.35,
}

const VIOLET: Metal = {
  rim: ["#F2E7FF", "#A57AFF", "#4B277E", "#D3B5FF", "#7042B1"],
  face: ["#B69AFF", "#8050D7", "#4A2796"],
  signShadow: "#301263",
  signShadowOpacity: 0.65,
  ringOpacity: 0.36,
}

const AQUA: Metal = {
  rim: ["#D4FFFA", "#40C7BB", "#045B62", "#8DE5D7", "#16877E"],
  face: ["#60D7CA", "#009393", "#006C70"],
  signShadow: "#004948",
  signShadowOpacity: 0.45,
  ringOpacity: 0.33,
}

const BOLT = ["M28.6 6.8 11.4 26.5h10l-2.1 15.7 17.4-22.8H26.6z"]

// Original white token artwork from https://tether.to/images/tetherTokenWhite.svg
const TETHER = [
  "M744.2,233.3L634.5,48.4c-4.5-7.6-12.8-12.2-21.8-12.2H236.2c-8.7,0-16.8,4.4-21.4,11.6L97.6,233.1 c-6.1,9.6-4.6,22.1,3.8,30.1l301.5,289c9.8,9.4,25.5,9.4,35.3,0l301.9-289.4C748.2,255,749.9,242.9,744.2,233.3z M589.2,284.7 c-0.4,18.9-56.9,34.7-132.3,38.6v88.3h-71.2v-88.3c-75.3-3.8-131.8-19.6-132.3-38.6l0-39.5c0.4-18.9,56.9-34.7,132.3-38.6v-36 H278.4v-51.9h285.7v51.9H456.9v36c75.3,3.8,131.8,19.6,132.3,38.6L589.2,284.7z",
  "M456.9,272.3c-11.5,0.6-23.4,0.9-35.6,0.9c-12.2,0-24.1-0.3-35.6-0.9v-37.7c-64,3.3-114.5,15.2-128.4,30.3 c16.4,17.8,83.6,31.2,164,31.2c80.4,0,147.6-13.4,164-31.2c-13.9-15.1-64.4-27-128.4-30.3V272.3z",
]

/** The sign at 78 % of the coin, about its centre (24, 24.5). */
const SIGN_TRANSFORM = "translate(5.28 5.39) scale(0.78)"

type CoinProps = { size: number; testID?: string }

const Coin: React.FC<
  CoinProps & {
    metal: Metal
    sign: string[]
    id: string
    signTransform?: string
    signFill?: string
  }
> = ({ size, metal, sign, id, signTransform = SIGN_TRANSFORM, signFill, testID }) => {
  const sg = useStyleGuide()
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        boxShadow: sg.coinShadow,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      <Svg width={size} height={size} viewBox="0 0.5 48 48">
        <Defs>
          <LinearGradient id={`${id}M`} x1={0} y1={0} x2={1} y2={1}>
            {metal.rim.map((color, i) => (
              <Stop key={color} offset={[0, 0.3, 0.55, 0.8, 1][i]} stopColor={color} />
            ))}
          </LinearGradient>
          <RadialGradient id={`${id}F`} cx={0.38} cy={0.3} r={0.8}>
            <Stop offset={0} stopColor={metal.face[0]} />
            <Stop offset={0.55} stopColor={metal.face[1]} />
            <Stop offset={1} stopColor={metal.face[2]} />
          </RadialGradient>
          <LinearGradient id={`${id}S`} x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0.55} stopColor="#000000" stopOpacity={0} />
            <Stop offset={1} stopColor="#000000" stopOpacity={0.22} />
          </LinearGradient>
          <LinearGradient id={`${id}H`} x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0.62} />
            <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0.04} />
          </LinearGradient>
          <LinearGradient id={`${id}B`} x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0} stopColor="#FFFFFF" stopOpacity={0.95} />
            <Stop offset={0.35} stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset={0.7} stopColor="#000000" stopOpacity={0} />
            <Stop offset={1} stopColor="#000000" stopOpacity={0.35} />
          </LinearGradient>
          <LinearGradient id={`${id}R`} x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0} stopColor="#000000" stopOpacity={0.5} />
            <Stop offset={0.4} stopColor="#000000" stopOpacity={0} />
            <Stop offset={0.7} stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset={1} stopColor="#FFFFFF" stopOpacity={0.7} />
          </LinearGradient>
          <LinearGradient id={`${id}W`} x1={0} y1={0} x2={0} y2={1}>
            <Stop offset={0} stopColor="#FFFFFF" />
            <Stop offset={1} stopColor="#E9EEF2" />
          </LinearGradient>
        </Defs>
        <Circle cx={24} cy={24.5} r={24} fill={`url(#${id}M)`} />
        <Circle cx={24} cy={24.5} r={23.5} fill="none" stroke={`url(#${id}B)`} />
        <Circle cx={24} cy={24.5} r={19.5} fill={`url(#${id}F)`} />
        <Circle cx={24} cy={24.5} r={19.5} fill={`url(#${id}S)`} />
        <Ellipse cx={24} cy={14.5} rx={14} ry={8} fill={`url(#${id}H)`} />
        <Circle
          cx={24}
          cy={24.5}
          r={19}
          fill="none"
          stroke={`url(#${id}R)`}
          strokeWidth={1.2}
        />
        <Circle
          cx={24}
          cy={24.5}
          r={17.2}
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity={metal.ringOpacity}
          strokeWidth={0.7}
        />
        <G transform={signTransform}>
          {sign.map((d) => (
            <Path
              key={`shadow-${d.slice(0, 12)}`}
              d={d}
              fill={metal.signShadow}
              fillOpacity={metal.signShadowOpacity}
              translateY={1.5}
            />
          ))}
          {sign.map((d) => (
            <Path
              key={`sign-${d.slice(0, 12)}`}
              d={d}
              fill={signFill ?? `url(#${id}W)`}
            />
          ))}
        </G>
      </Svg>
    </View>
  )
}

/** The Cash coin: green, with the dollar sign. */
export const CashCoin: React.FC<CoinProps> = ({ size, testID }) => (
  <Coin size={size} metal={CASH} sign={[DOLLAR]} id="cash" testID={testID} />
)

/** The Bitcoin coin: gold, with the Bitcoin sign. */
export const BitcoinCoin: React.FC<CoinProps> = ({ size, testID }) => (
  <Coin size={size} metal={GOLD} sign={BITCOIN} id="btc" testID={testID} />
)

export const LightningCoin: React.FC<CoinProps> = (props) => (
  <Coin {...props} metal={VIOLET} sign={BOLT} id="lightning" />
)

export const TetherCoin: React.FC<CoinProps> = (props) => (
  <Coin
    {...props}
    metal={AQUA}
    sign={TETHER}
    id="tether"
    signTransform="translate(7.8 12.6) scale(0.0385)"
    signFill="#FFFFFF"
  />
)
