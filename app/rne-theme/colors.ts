import { obsidian, porcelain } from "./style-guide"

const light = {
  transparent: "rgba(0, 0, 0, 0)",

  _white: "#FFFFFF",
  _black: "#000000",
  _lightGrey: "#CFD9E2",
  _lighterGrey: "#E6EBEf",
  _lightBlue: "#3553FF",
  _borderBlue: "#335fff",
  _lighterBlue: "rgba(51, 95, 255, .07)",
  _darkGrey: "#1d1d1d",
  _blue: "#3050C4",
  _orange: "#FF7e1c",
  _sky: "#C3CCFF",
  _gold: "#fff200",
  _green: "#60aa55",
  _lightpurple: "#e5e5ff",

  // adjusted
  white: "#FFFFFF",
  black: "#000000",

  primary: "#007856",
  primary3: "#000000",
  primary4: "#fe990d",
  primary5: "#ffad0d",

  blue5: "#4453E2",

  grey0: "#3A3C51", // grey1
  grey1: "#61637A", // grey3
  grey2: "#9292A0", // grey4
  grey3: "#AEAEB8", // grey5
  grey4: "#E2E2E4", // grey8-ish
  grey5: "#F2F2F4", // grey9-ish

  loaderForeground: "#ecebeb",
  loaderBackground: "#f3f3f3",

  green: "#00A700",

  // not adjusted
  error: "#DC2626",
  error9: "#FEE2E2",

  // same as error
  red: "#DC2626",

  warning: "#F59E0B",
  warning9: "#fff1d8",

  accent01: "#E8D315",
  accent02: "#007856",
  border01: "#DDE3E1",
  border02: "#002118",
  background: porcelain.color.page,
  layer: "#FFFFFF",
  text01: porcelain.color.text,
  text02: porcelain.color.textMuted,
  textInverse: "#FFFFFF",
  textPlaceholder: porcelain.color.textMuted,
  placeholder: porcelain.color.textMuted,
  icon01: porcelain.color.text,
  icon02: porcelain.color.textMuted,
  iconInverse: "#FFFFFF",
  button01: "#002118",
  button02: "#E3E3E3",
  buttonInverse: "#FFFFFF",
  tabActive: "#002118",
  tabInactive: "#83899B",
}

const dark = {
  transparent: "rgba(0, 0, 0, 0)",

  _white: "#FFFFFF",
  _black: "#000000",
  _lightGrey: "#CFD9E2",
  _lighterGrey: "#E6EBEf",
  _lightBlue: "#3553FF",
  _borderBlue: "#335fff",
  _lighterBlue: "rgba(51, 95, 255, .07)",
  _darkGrey: "#1d1d1d",
  _blue: "#3050C4",
  _orange: "#FF7e1c",
  _sky: "#C3CCFF",
  _gold: "#fff200",
  _green: "#60aa55",
  _lightpurple: "#e5e5ff",

  // adjusted
  white: "#000000",
  black: "#FFFFFF",

  primary: "#007856",
  primary3: "#ffffff",
  primary4: "#fd800b",
  primary5: "#fc5805",

  blue5: "#F0F0F7",

  grey0: "#FAF9F9", // grey1
  grey1: "#E9E8E8", // grey2
  grey2: "#CCCCCC", // grey3
  grey3: "#949494", // grey5
  grey4: "#393939", // grey8
  grey5: "#1d1d1d", // after grey9

  loaderBackground: "#131313",
  loaderForeground: "#3c3b3b",

  green: "#00A700",

  // not adjusted
  error: "#DC2626",
  error9: "#7F1D1D",

  // same as error
  red: "#DC2626",

  warning: "#F59E0B",
  warning9: "#ab6d02",

  accent01: "#E8D315",
  accent02: "#02c48d",
  border01: "#212121",
  border02: "#002118",
  background: obsidian.color.page,
  layer: "#212121",
  text01: obsidian.color.text,
  text02: obsidian.color.textMuted,
  textInverse: "#212121",
  textPlaceholder: obsidian.color.textMuted,
  placeholder: obsidian.color.textMuted,
  icon01: obsidian.color.text,
  icon02: obsidian.color.textMuted,
  iconInverse: "#FFFFFF",
  button01: "#FFFFFF",
  button02: "#212121",
  buttonInverse: "#002118",
  tabActive: "#FFFFFF",
  tabInactive: "#83899B",
}

export { light, dark }
