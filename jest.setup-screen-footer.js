// The Screen footer follows the keyboard through reanimated, which has no
// native half under Jest. Tests get the footer's content in a plain View.
jest.mock("@app/components/screen/screen-footer", () => {
  const React = require("react")
  const { View } = require("react-native")
  return {
    ScreenFooter: ({ children }) =>
      React.createElement(View, { testID: "screen-footer" }, children),
  }
})
