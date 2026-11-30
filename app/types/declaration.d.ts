declare module "*.svg" {
  import React from "react"
  import { SvgProps } from "react-native-svg"
  const content: React.FC<SvgProps>
  export default content
}

declare module "*.png" {
  import { ImageSourcePropType } from "react-native"
  const content: ImageSourcePropType
  export default content
}

declare module "*.json" {
  const content: string
  export default content
}

declare module "react-native-walkthrough-tooltip" {
  export interface TooltipProps {
    children: React.ReactNode
  }
}

declare module "@env" {
  export const APP_CHECK_IOS_DEBUG_TOKEN: string
  export const APP_CHECK_ANDROID_DEBUG_TOKEN: string
  export const INVITE_CODE: string
  export const MNEMONIC_WORDS: string
  export const API_KEY: string
  export const GREENLIGHT_PARTNER_CERT: string
  export const GREENLIGHT_PARTNER_KEY: string
  export const GOOGLE_PLACE_API_KEY: string
  export const BREEZ_LNURL_DOMAIN: string
  // Local phone builds only (ENG-734, app/config/assistant-dev-override.ts).
  export const ASSISTANT_DEV_LINK: string | undefined
  // Local phone builds only: the on-device USDT Send simulation
  // (app/screens/usdt-send/local-simulation.ts).
  export const USDT_SEND_SIMULATION: string | undefined
}
