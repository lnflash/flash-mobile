// The layouts are built for fixed text sizes, so text ignores the phone's font size
// setting unless a component asks for it. React 19 ignores defaultProps on function
// components, so patches/react-native+*.patch sets the default instead.
import * as React from "react"
import type { Text, TextInput } from "react-native"
import { render } from "@testing-library/react-native"

// React Native's jest setup replaces both with stubs, so take the real ones.
const RealText: typeof Text = jest.requireActual(
  "react-native/Libraries/Text/Text",
).default
const RealTextInput: typeof TextInput = jest.requireActual(
  "react-native/Libraries/Components/TextInput/TextInput",
).default

it("ignores the phone's font size in text and fields unless asked", () => {
  const view = render(
    <>
      <RealText testID="text" />
      <RealTextInput testID="field" />
      <RealText testID="scaled" allowFontScaling />
    </>,
  )
  expect(view.getByTestId("text").props.allowFontScaling).toBe(false)
  expect(view.getByTestId("field").props.allowFontScaling).toBe(false)
  expect(view.getByTestId("scaled").props.allowFontScaling).toBe(true)
})
