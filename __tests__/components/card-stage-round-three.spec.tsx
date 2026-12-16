import React from "react"
import { Dimensions, StyleProp, StyleSheet, ViewStyle } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"
import { render, screen, within } from "@testing-library/react-native"

import { CardStage, CardStageProps } from "../../app/components/card"
import { cardStageAmountHeight } from "../../app/components/card/card-stage"
import {
  FlashcardV2Art,
  flashcardV2ArtWidth,
} from "../../app/components/flashcard-v2-art"
import TypesafeI18n from "../../app/i18n/i18n-react"
import { loadLocale } from "../../app/i18n/i18n-util.sync"
import { porcelain } from "../../app/rne-theme/style-guide"

loadLocale("en")

const renderStage = (props: Partial<CardStageProps> = {}) =>
  render(
    <ThemeProvider theme={createTheme({ mode: "light" })}>
      <TypesafeI18n locale="en">
        <CardStage accessibilityLabel="eCash Card" testID="stage" {...props} />
      </TypesafeI18n>
    </ThemeProvider>,
  )

const flat = (style: unknown): ViewStyle =>
  StyleSheet.flatten(style as StyleProp<ViewStyle>) ?? {}

describe("CardStage round three", () => {
  it("the amount is drawn under the card, not on its face", () => {
    renderStage({ amount: "$5.00" })
    expect(
      within(screen.getByTestId("stage-face")).queryByTestId("stage-amount"),
    ).toBeNull()
    expect(within(screen.getByTestId("stage")).getByTestId("stage-amount")).toBeTruthy()
  })

  it("the amount line keeps the path the top-up spec reads", () => {
    renderStage({ amount: "$5.00" })
    expect(
      screen.getByTestId("stage-amount").props.children.props.children.props.text,
    ).toBe("$5.00")
  })

  it("maxHeight makes the card smaller, and without it the width is as before", () => {
    const windowWidth = Dimensions.get("window").width

    const small = renderStage({ amount: "$5.00", maxHeight: 150 })
    const withMaxHeight = small.UNSAFE_getByType(FlashcardV2Art).props.width
    small.unmount()

    renderStage({ amount: "$5.00" })
    const withoutMaxHeight = screen.UNSAFE_getByType(FlashcardV2Art).props.width

    expect(withMaxHeight).toBeLessThan(withoutMaxHeight)
    expect(withoutMaxHeight).toBe(flashcardV2ArtWidth(windowWidth))
  })

  it("cardStageAmountHeight is the amount line's height from the style guide", () => {
    expect(cardStageAmountHeight(porcelain)).toBe(
      Math.ceil(porcelain.type.balance.lineHeight * 0.5) + 2 * porcelain.space.sm,
    )
  })

  it("focus still rings the amount, now under the card", () => {
    renderStage({ amount: "$5.00", state: "focus" })
    expect(flat(screen.getByTestId("stage-ring").props.style).borderColor).toBe(
      porcelain.color.accent,
    )
  })
})
