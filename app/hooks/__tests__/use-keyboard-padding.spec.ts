// The IME-tracking padding used by input-at-bottom screens on Android
// (ENG-605, ENG-570). The worklet itself needs the reanimated UI runtime; the
// arithmetic it applies is `keyboardPaddingFor`, tested here, and the hook is
// exercised against a mocked reanimated below.
//
// Heights are measured from the window edge, so they include the navigation-bar
// band (a 320dp keyboard over a 48dp bar reads 368). React Native reports the
// 320 alone.
import * as React from "react"
import { act, renderHook } from "@testing-library/react-native"

import { keyboardPaddingFor } from "@app/hooks/use-keyboard-padding"

describe("keyboardPaddingFor", () => {
  it("contributes nothing while the keyboard is closed", () => {
    // Screen's SafeAreaView already pads the 48dp navigation bar.
    expect(keyboardPaddingFor(0, 48)).toBe(0)
  })

  it("subtracts the inset an ancestor already applies from the IME height", () => {
    // IME inset is measured from the window edge and includes the nav-bar
    // band; the ancestor pads 48 of it, so the composer needs the remainder.
    expect(keyboardPaddingFor(368, 48)).toBe(320)
  })

  it("passes the whole IME height through when nothing is pre-applied", () => {
    expect(keyboardPaddingFor(320, 0)).toBe(320)
  })

  it("never goes negative when the IME is shorter than the applied inset", () => {
    // Transitional frames while the keyboard animates out.
    expect(keyboardPaddingFor(20, 48)).toBe(0)
  })
})

type HookModule = typeof import("@app/hooks/use-keyboard-padding")
type Listener = (event: { endCoordinates: { height: number } }) => void

const NAVIGATION_BAR = 48

// `Platform.OS` is read at module scope, so each case loads a fresh copy of the
// hook with its own platform. The keyboard is a stand-in that, like React
// Native's, knows its height whether or not anyone listens. Animations end at
// once.
const loadHook = (os: string, openHeight = 0) => {
  let height = openHeight
  const listeners = new Map<string, Set<Listener>>()
  const emit = (name: string) =>
    act(() => listeners.get(name)?.forEach((l) => l({ endCoordinates: { height } })))

  let loaded: HookModule | undefined
  jest.isolateModules(() => {
    // The copy the test renderer uses, or hooks have no dispatcher.
    jest.doMock("react", () => React)
    jest.doMock("react-native", () => ({
      Platform: { OS: os },
      Keyboard: {
        metrics: () => (height > 0 ? { height } : undefined),
        addListener: (name: string, listener: Listener) => {
          const set = listeners.get(name) ?? new Set<Listener>()
          listeners.set(name, set.add(listener))
          return { remove: () => set.delete(listener) }
        },
      },
    }))
    jest.doMock("react-native-safe-area-context", () => ({
      useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: NAVIGATION_BAR }),
    }))
    jest.doMock("react-native-reanimated", () => ({
      __esModule: true,
      default: {},
      useSharedValue: (initial: number) => {
        const [value, setValue] = React.useState(initial)
        const shared = React.useRef({}).current
        Object.defineProperty(shared, "value", {
          configurable: true,
          get: () => value,
          set: setValue,
        })
        return shared
      },
      withTiming: (value: number) => value,
      useAnimatedStyle: (updater: () => unknown) => updater(),
    }))
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    loaded = require("@app/hooks/use-keyboard-padding")
  })
  if (!loaded) throw new Error("use-keyboard-padding did not load")
  const { useKeyboardPaddingStyle } = loaded

  return {
    /** Every padding the hook returned, first render first. */
    mount: (appliedBottomInset: number) => {
      const paddings: number[] = []
      const view = renderHook(() => {
        const style = useKeyboardPaddingStyle(appliedBottomInset) as unknown as {
          paddingBottom: number
        }
        paddings.push(style.paddingBottom)
      })
      return { paddings, latest: () => paddings[paddings.length - 1], ...view }
    },
    show: (next: number) => {
      height = next
      emit("keyboardDidShow")
    },
    hide: () => {
      height = 0
      emit("keyboardDidHide")
    },
    listenerCount: () =>
      [...listeners.values()].reduce((count, set) => count + set.size, 0),
  }
}

describe("useKeyboardPaddingStyle", () => {
  afterEach(() => {
    jest.dontMock("react")
    jest.dontMock("react-native")
    jest.dontMock("react-native-reanimated")
    jest.dontMock("react-native-safe-area-context")
    jest.resetModules()
  })

  it("follows the keyboard as it opens, grows and closes", () => {
    const keyboard = loadHook("android")
    const view = keyboard.mount(NAVIGATION_BAR)
    expect(view.latest()).toBe(0)

    keyboard.show(320)
    expect(view.latest()).toBe(320)
    // Gboard's suggestion strip appears after the keyboard.
    keyboard.show(370)
    expect(view.latest()).toBe(370)

    keyboard.hide()
    expect(view.latest()).toBe(0)
  })

  it("covers the navigation bar too when no ancestor pads for it", () => {
    const keyboard = loadHook("android")
    const view = keyboard.mount(0)
    expect(view.latest()).toBe(0)
    keyboard.show(320)
    expect(view.latest()).toBe(368)
  })

  it("starts padded on a screen that opens under an open keyboard", () => {
    const view = loadHook("android", 320).mount(NAVIGATION_BAR)
    expect(view.paddings[0]).toBe(320)
    expect(view.latest()).toBe(320)
  })

  it("leaves nothing behind when a screen closes with the keyboard open", () => {
    const keyboard = loadHook("android")
    const chat = keyboard.mount(NAVIGATION_BAR)
    keyboard.show(320)
    chat.unmount()
    expect(keyboard.listenerCount()).toBe(0)

    keyboard.hide()
    expect(keyboard.mount(NAVIGATION_BAR).paddings).toEqual([0])
  })

  it("contributes nothing on iOS, keyboard open or not", () => {
    const keyboard = loadHook("ios", 300)
    const view = keyboard.mount(34)
    keyboard.show(320)
    expect(view.paddings.every((padding) => padding === 0)).toBe(true)
    expect(keyboard.listenerCount()).toBe(0)
  })
})
