// The IME-tracking padding used by input-at-bottom screens on Android
// (ENG-605, ENG-570). The worklet itself needs the reanimated UI runtime; the
// arithmetic it applies is `keyboardPaddingFor`, tested here, and the hook is
// exercised against a mocked reanimated below.
//
// Numbers follow reanimated 3.18.2's `Keyboard.updateHeight`
// (android/.../reanimated/keyboard/Keyboard.java): with the navigation-bar
// translucent flag set the height is the raw IME inset, which includes the
// navigation-bar band (a 320dp keyboard over a 48dp bar reads 368); without
// it the system-bar inset is taken off first (the same keyboard reads 320).
import { keyboardPaddingFor } from "@app/hooks/use-keyboard-padding"

describe("keyboardPaddingFor, edge-to-edge height (Android 15+)", () => {
  it("contributes nothing while the keyboard is closed", () => {
    // Screen's SafeAreaView already pads the 48dp navigation bar.
    expect(keyboardPaddingFor(0, 48, true)).toBe(0)
  })

  it("subtracts the inset an ancestor already applies from the IME height", () => {
    // IME inset is measured from the window edge and includes the nav-bar
    // band; the ancestor pads 48 of it, so the composer needs the remainder.
    expect(keyboardPaddingFor(368, 48, true)).toBe(320)
  })

  it("passes the whole IME height through when nothing is pre-applied", () => {
    expect(keyboardPaddingFor(320, 0, true)).toBe(320)
  })

  it("never goes negative when the IME is shorter than the applied inset", () => {
    // Transitional frames while the keyboard animates out.
    expect(keyboardPaddingFor(20, 48, true)).toBe(0)
  })
})

describe("keyboardPaddingFor, height without the navigation bar (Android 14 and older)", () => {
  it("contributes nothing while the keyboard is closed", () => {
    expect(keyboardPaddingFor(0, 0, false)).toBe(0)
    expect(keyboardPaddingFor(0, 48, false)).toBe(0)
  })

  it("uses the height as is when reanimated's root margin covers the bar", () => {
    // The margin keeps the content above the bar, so the safe-area inset is 0.
    expect(keyboardPaddingFor(320, 0, false)).toBe(320)
  })

  it("does not take the ancestor's inset off a second time", () => {
    // No root margin: Screen pads the 48dp bar instead. Reanimated already
    // removed that band from the height, so the padding is still 320.
    expect(keyboardPaddingFor(320, 48, false)).toBe(320)
  })
})

type HookModule = typeof import("@app/hooks/use-keyboard-padding")

type KeyboardOptions = {
  isStatusBarTranslucentAndroid?: boolean
  isNavigationBarTranslucentAndroid?: boolean
}

type LoadedHook = {
  paddingStyleFor: HookModule["useKeyboardPaddingStyle"]
  keyboardOptions: () => KeyboardOptions | undefined
}

// `Platform.OS` and `Platform.Version` are read at module scope, so each case
// loads a fresh copy of the hook with its own platform and keyboard height.
// `useAnimatedStyle` runs its updater once, which is enough for a value read.
const loadHook = (os: string, version: number, keyboardHeight: number): LoadedHook => {
  const useAnimatedKeyboard = jest.fn((_options?: KeyboardOptions) => ({
    height: { value: keyboardHeight },
    state: { value: 0 },
  }))
  let loaded: HookModule | undefined
  jest.isolateModules(() => {
    jest.doMock("react-native", () => ({ Platform: { OS: os, Version: version } }))
    jest.doMock("react-native-reanimated", () => ({
      __esModule: true,
      default: {},
      useAnimatedKeyboard,
      useAnimatedStyle: (updater: () => unknown) => updater(),
    }))
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded = require("@app/hooks/use-keyboard-padding")
  })
  if (!loaded) throw new Error("use-keyboard-padding did not load")
  return {
    paddingStyleFor: loaded.useKeyboardPaddingStyle,
    keyboardOptions: () => useAnimatedKeyboard.mock.calls[0]?.[0],
  }
}

describe("useKeyboardPaddingStyle", () => {
  afterEach(() => {
    jest.dontMock("react-native")
    jest.dontMock("react-native-reanimated")
    jest.resetModules()
  })

  it("asks for the normal window on Android 14 (API 34)", () => {
    const hook = loadHook("android", 34, 320)
    expect(hook.paddingStyleFor(0)).toEqual({ paddingBottom: 320 })
    expect(hook.keyboardOptions()).toEqual({
      isStatusBarTranslucentAndroid: false,
      isNavigationBarTranslucentAndroid: false,
    })
  })

  it("on API 34, keeps the padding when Screen pads the bar instead of the margin", () => {
    const hook = loadHook("android", 34, 320)
    expect(hook.paddingStyleFor(48)).toEqual({ paddingBottom: 320 })
  })

  it("on API 34, contributes nothing while the keyboard is closed", () => {
    const hook = loadHook("android", 34, 0)
    expect(hook.paddingStyleFor(48)).toEqual({ paddingBottom: 0 })
  })

  it("asks for edge-to-edge on Android 15 (API 35)", () => {
    const hook = loadHook("android", 35, 368)
    expect(hook.paddingStyleFor(48)).toEqual({ paddingBottom: 320 })
    expect(hook.keyboardOptions()).toEqual({
      isStatusBarTranslucentAndroid: true,
      isNavigationBarTranslucentAndroid: true,
    })
  })

  it("on API 35, contributes nothing while the keyboard is closed", () => {
    const hook = loadHook("android", 35, 0)
    expect(hook.paddingStyleFor(48)).toEqual({ paddingBottom: 0 })
  })

  it("keeps edge-to-edge on Android 16 (API 36)", () => {
    const hook = loadHook("android", 36, 368)
    expect(hook.paddingStyleFor(48)).toEqual({ paddingBottom: 320 })
    expect(hook.keyboardOptions()).toEqual({
      isStatusBarTranslucentAndroid: true,
      isNavigationBarTranslucentAndroid: true,
    })
  })

  it("contributes nothing on iOS, keyboard open or not", () => {
    // The Android-only flags are off on iOS.
    const hook = loadHook("ios", 18, 300)
    expect(hook.paddingStyleFor(34)).toEqual({ paddingBottom: 0 })
    expect(hook.keyboardOptions()).toEqual({
      isStatusBarTranslucentAndroid: false,
      isNavigationBarTranslucentAndroid: false,
    })
  })
})
