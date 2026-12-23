// The Screen footer and the space under a Screen follow the keyboard through
// reanimated, which has no native half under Jest. Tests get the footer's content in a
// plain View, and no space.
jest.mock("@app/components/screen/screen-footer", () => {
  const React = jest.requireActual("react")
  const { View } = jest.requireActual("react-native")
  return {
    ScreenFooter: ({ children }) =>
      React.createElement(View, { testID: "screen-footer" }, children),
  }
})

jest.mock("@app/components/screen/keyboard-spacer", () => ({
  KeyboardSpacer: () => null,
}))
