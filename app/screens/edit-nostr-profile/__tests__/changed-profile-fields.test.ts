/**
 * changedProfileFields — Edit profile sends only what the user changed, so a
 * field left as loaded, or a form that opened empty because the profile had
 * not loaded, never replaces what is on the relays.
 */
import { changedProfileFields } from "../edit-profile-ui"

jest.mock("@app/hooks/use-nostr-profile", () => ({
  __esModule: true,
  default: () => ({}),
}))

const loaded = {
  username: "marcia",
  name: "Marcia",
  nip05: "marcia@example.com",
  picture: "",
  lud16: "marcia@wallet.example",
  about: "hello",
  website: "",
  banner: "",
}

describe("changedProfileFields", () => {
  it("sends nothing when nothing was changed", () => {
    expect(changedProfileFields(loaded, { ...loaded })).toEqual({})
  })

  it("sends only the edited field", () => {
    expect(changedProfileFields(loaded, { ...loaded, name: "M" })).toEqual({ name: "M" })
  })

  it("sends a cleared field as empty", () => {
    expect(changedProfileFields(loaded, { ...loaded, nip05: "" })).toEqual({ nip05: "" })
  })

  it("sends no blanks from a form that opened empty", () => {
    const empty = {
      username: "",
      name: "",
      nip05: "",
      picture: "",
      lud16: "",
      about: "",
      website: "",
      banner: "",
    }
    expect(changedProfileFields(empty, { ...empty, name: "M" })).toEqual({ name: "M" })
  })

  it("treats a missing field as empty", () => {
    expect(changedProfileFields(loaded, { ...loaded, website: undefined })).toEqual({})
  })
})
