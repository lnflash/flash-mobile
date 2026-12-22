// Metro runs a default import as soon as the file loads, so one screen
// imported that way is read at every launch (see the note in root-navigator).
import { readFileSync } from "fs"
import path from "path"

it("root-navigator imports no screen by default", () => {
  const file = path.join(__dirname, "../../app/navigation/root-navigator.tsx")
  const source = readFileSync(file, "utf8")
  expect(source.match(/^import \w+ from "(@app|\.\.)\/screens\/.*/gm)).toBeNull()
})
