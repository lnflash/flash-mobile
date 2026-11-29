import { readFedimintFamily } from "@app/utils/fedimint-card"

const select = [
  0x00, 0xa4, 0x04, 0x00, 0x08, 0xf0, 0x46, 0x4d, 0x43, 0x41, 0x52, 0x44, 0x01, 0x00,
]

describe("Fedimint family identification", () => {
  it("reads a family and version from the exact applet selection alone", async () => {
    const transceive = jest.fn().mockResolvedValue([4, 7, 0x90, 0])
    await expect(readFedimintFamily(transceive)).resolves.toEqual({ version: "4.7" })
    expect(transceive.mock.calls).toEqual([[select]])
  })

  it("handles length correction and fragmented ISO responses", async () => {
    const transceive = jest
      .fn()
      .mockResolvedValueOnce([0x6c, 2])
      .mockResolvedValueOnce([4, 0x61, 1])
      .mockResolvedValueOnce([1, 0x90, 0])
    await expect(readFedimintFamily(transceive)).resolves.toEqual({ version: "4.1" })
    expect(transceive.mock.calls).toEqual([
      [select],
      [[...select.slice(0, -1), 2]],
      [[0, 0xc0, 0, 0, 1]],
    ])
  })

  it("leaves a missing applet to the NDEF reader", async () => {
    await expect(readFedimintFamily(async () => [0x6a, 0x82])).resolves.toBeUndefined()
  })

  for (const reply of [[0x90], [0x90, 0], [3, 0, 0x90, 0], [4, 0, 0, 0x90, 0]]) {
    it(`rejects an unsupported version response (${reply})`, async () => {
      await expect(readFedimintFamily(async () => reply)).rejects.toThrow()
    })
  }
})
