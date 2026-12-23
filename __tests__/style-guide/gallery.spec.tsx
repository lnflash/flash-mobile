// The component gallery shows every shared part of the style guide in both
// modes: a part that cannot render in one mode fails here.
import React from "react"
import { render, screen } from "@testing-library/react-native"

import { Obsidian, Porcelain } from "../../app/components/style-guide/style-guide.stories"

const parts: Array<[string, React.FC, string]> = [
  ["Porcelain", Porcelain, "flash-logo-bevel"],
  ["Obsidian", Obsidian, "flash-logo-lit"],
]

describe("the style guide's gallery", () => {
  parts.forEach(([name, Story, logo]) => {
    it(`shows every shared part in ${name}`, () => {
      render(<Story />)
      expect(screen.getByTestId(logo)).toBeTruthy()
      expect(screen.getByLabelText("Wallet").props.accessibilityRole).toBe("tablist")
      expect(screen.getByRole("button", { name: "Send" })).toBeTruthy()
      expect(screen.getByText("Back up")).toBeTruthy()
      expect(screen.getByText("+J$2,000.00")).toBeTruthy()
      expect(screen.getByTestId("tab-symbol-home")).toBeTruthy()
    })
  })
})
