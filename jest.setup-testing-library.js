import { configure } from "@testing-library/react-native"

// The app hides its decorative parts (symbols, glints, letters) from screen readers,
// and the tests check those parts too, so queries have to see them.
configure({ defaultIncludeHiddenElements: true })
