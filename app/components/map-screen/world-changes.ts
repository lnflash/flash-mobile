export type PackedPlace = [number, number, number, string, string?, string?]
export type Edit = PackedPlace | [number]
export type Changes = { cursor: string; checked: number; records: Edit[] }
const fields = "id,name,lat,lon,address,opening_hours,updated_at,deleted_at"
export async function refreshChanges(
  previous: Changes,
  get: (url: string) => Promise<unknown>,
  pageSize = 500,
): Promise<Changes> {
  const records = new Map(previous.records.map((row) => [row[0], row]))
  let cursor = Date.parse(previous.cursor)
  let limit = pageSize
  for (let page = 0; page < 20; page += 1) {
    // Replay the last millisecond because the API only accepts a timestamp cursor and
    // multiple edits can share it. Upserts and tombstones are keyed by permanent ID.
    const since = encodeURIComponent(new Date(cursor - 1).toISOString())
    const rows = await get(
      `https://api.btcmap.org/v4/places?updated_since=${since}&include_deleted=true&fields=${fields}&limit=${limit}`,
    )
    if (!Array.isArray(rows)) throw new Error("Invalid place feed")
    let last = cursor
    for (const r of rows) {
      const updated = Date.parse(r?.updated_at)
      if (!Number.isFinite(updated) || !Number.isSafeInteger(r?.id) || r.id <= 0)
        throw new Error("Invalid place update")
      last = Math.max(updated, last)
      if (
        r.deleted_at ||
        r.name === null ||
        r.name === undefined ||
        (typeof r.name === "string" && !r.name.trim())
      )
        records.set(r.id, [r.id])
      else {
        if (
          typeof r.name !== "string" ||
          !Number.isFinite(r.lat) ||
          Math.abs(r.lat) > 90 ||
          !Number.isFinite(r.lon) ||
          Math.abs(r.lon) > 180
        )
          throw new Error("Invalid place location")
        records.set(r.id, [
          r.id,
          r.lat,
          r.lon,
          r.name.trim(),
          typeof r.address === "string" ? r.address : "",
          typeof r.opening_hours === "string" ? r.opening_hours : "",
        ])
      }
    }
    if (rows.length < limit)
      return {
        cursor: new Date(last).toISOString(),
        checked: Date.now(),
        records: Array.from(records.values()),
      }
    if (last === cursor) {
      if (limit >= 5000) throw new Error("Place feed cursor did not advance")
      limit = Math.min(5000, limit * 2)
    } else {
      cursor = last
      limit = pageSize
    }
  }
  return {
    cursor: new Date(cursor).toISOString(),
    records: Array.from(records.values()),
    checked: 0,
  }
}
