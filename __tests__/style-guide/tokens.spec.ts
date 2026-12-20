// The style guide's design values: Porcelain and Obsidian carry the same
// values by name, their text meets 4.5:1, and gradient angles map as in CSS.
import {
  gradientPoints,
  obsidian,
  porcelain,
  styleGuideFor,
} from "../../app/rne-theme/style-guide"

const keysOf = (value: unknown, prefix = ""): string[] => {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [prefix]
  return Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) =>
    keysOf(inner, prefix ? `${prefix}.${key}` : key),
  )
}

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
/** The card's lightest stop, where its light ink is hardest to read. */
const litStop = (sg: typeof porcelain) =>
  sg.visaCard.surface.gradient?.colors[0] ?? "#FFFFFF"

const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe("the style guide's design values", () => {
  it("name the same values in Porcelain and Obsidian, except where a mode has none", () => {
    // Obsidian has a top edge line where Porcelain has none, and no ring highlight;
    // a surface may go without a fill, a shadow or an inset, a glint without an outline.
    const optional = ["hero.edgeLine", "hero.ring.inset"]
    const light = keysOf(porcelain).filter((k) => !optional.some((o) => k.startsWith(o)))
    const dark = keysOf(obsidian).filter((k) => !optional.some((o) => k.startsWith(o)))
    const surfaceParts = /\.(shadow|inset|fill|gradient|stroke)(\.|$)/
    expect(dark.filter((k) => !surfaceParts.test(k))).toEqual(
      light.filter((k) => !surfaceParts.test(k)),
    )
  })

  it("pick Porcelain for light mode and Obsidian for dark", () => {
    expect(styleGuideFor("light")).toBe(porcelain)
    expect(styleGuideFor("dark")).toBe(obsidian)
    expect(styleGuideFor(undefined)).toBe(porcelain)
    expect(porcelain.logo).toBe("bevel")
    expect(obsidian.logo).toBe("lit")
  })

  it("use Inter, in the four weights the app bundles", () => {
    expect(Object.values(porcelain.font)).toEqual([
      "Inter-Regular",
      "Inter-Medium",
      "Inter-SemiBold",
      "Inter-Bold",
    ])
  })

  it("keep every text colour at 4.5:1 or more against what it sits on", () => {
    const pairs: Array<[string, string, string]> = [
      ["light text on page", porcelain.color.text, porcelain.color.page],
      ["light muted on page", porcelain.color.textMuted, porcelain.color.page],
      ["light username on page", porcelain.color.handle, porcelain.color.page],
      ["light fraction on the card's darkest", porcelain.color.fraction, "#E2E7ED"],
      ["light money in on the list", porcelain.row.inAmount, "#FFFFFF"],
      ["light idle tab on the bar", porcelain.tabBar.idle.color, "#FFFFFF"],
      ["light Send text on its lightest", porcelain.primaryButton.text, "#078560"],
      ["dark text on page", obsidian.color.text, obsidian.color.page],
      ["dark username on page", obsidian.color.handle, obsidian.color.page],
      ["dark muted on the list", obsidian.color.textMuted, "#121418"],
      ["dark fraction on the card's lightest", obsidian.color.fraction, "#1F242A"],
      ["dark money in on the list", obsidian.row.inAmount, "#121418"],
      ["dark Send text on its darkest", obsidian.primaryButton.text, "#0E9E6E"],
      ["light recipient initial on its lightest", porcelain.recipient.initial, "#078560"],
      ["dark recipient initial on its darkest", obsidian.recipient.initial, "#0E9E6E"],
      ["dark Receive text on its lightest", obsidian.secondaryButton.text, "#25292F"],
      ["light card ink on its lightest", porcelain.visaCard.ink, litStop(porcelain)],
      [
        "light card muted ink on its lightest",
        porcelain.visaCard.inkMuted,
        litStop(porcelain),
      ],
      [
        "light card frost word on the frost",
        porcelain.visaCard.frost.text,
        litStop(porcelain),
      ],
      ["light test tag", porcelain.visaCard.tag.text, porcelain.visaCard.tag.fill],
      ["light declined on the list", porcelain.visaCard.danger, "#FFFFFF"],
      ["dark card ink on its lightest", obsidian.visaCard.ink, litStop(obsidian)],
      [
        "dark card muted ink on its lightest",
        obsidian.visaCard.inkMuted,
        litStop(obsidian),
      ],
      ["dark test tag", obsidian.visaCard.tag.text, obsidian.visaCard.tag.fill],
      ["dark declined on the list", obsidian.visaCard.danger, "#121418"],
    ]
    pairs.forEach(([name, fg, bg]) => {
      expect({ name, ok: contrast(fg, bg) >= 4.5 }).toEqual({ name, ok: true })
    })
  })

  it("make the Visa card the same black metal on either page", () => {
    expect(porcelain.visaCard.surface.gradient).toEqual(
      obsidian.visaCard.surface.gradient,
    )
    expect(porcelain.visaCard.ink).toBe(obsidian.visaCard.ink)
    const lum = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    // Every stop is dark metal, well below the Porcelain page.
    const stops = porcelain.visaCard.surface.gradient?.colors ?? []
    expect(stops).toHaveLength(5)
    stops.forEach((stop) => {
      expect(lum(stop)).toBeLessThan(80)
    })
  })

  it("make every touch target 48 points or more", () => {
    const { size } = porcelain
    expect(
      [
        size.headerButton,
        size.actionHeight,
        size.switchThumbHeight,
        size.cardPillHeight,
        size.promptHeight,
        size.listHeaderHeight,
        size.rowHeight,
        size.tabItemHeight,
      ].every((s) => s >= 48),
    ).toBe(true)
  })

  it("turn CSS gradient angles into start and end points", () => {
    expect(gradientPoints(180)).toEqual({
      start: { x: 0.5, y: 0 },
      end: { x: 0.5, y: 1 },
    })
    expect(gradientPoints(90)).toEqual({ start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } })
    expect(gradientPoints(165)).toEqual({
      start: { x: 0.371, y: 0.017 },
      end: { x: 0.629, y: 0.983 },
    })
  })
})
