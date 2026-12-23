import { configure } from "@testing-library/react-native"

configure({
  // The app hides its decorative parts (symbols, glints, letters) from screen readers,
  // and the tests check those parts too, so queries have to see them.
  defaultIncludeHiddenElements: true,
  // The first test of a file also loads the screen's modules. On a busy machine with no
  // transform cache that alone came to 0.84 s of the default 1 s. Stay under jest's own
  // 5 s, so that a wait that fails still says what it was waiting for.
  asyncUtilTimeout: 4000,
})
