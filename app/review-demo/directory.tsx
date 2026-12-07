import { layout } from "./layout"
import seed from "@app/assets/btc-map/world.json"
import React, { useMemo, useState } from "react"
import { View } from "react-native"
import Svg, { Circle, Line, Rect } from "react-native-svg"
import { Chip, Field, Item, Txt, useColors } from "./controls"
// Read the same catalogue shipped on Home's map. No geolocation, tiles or refresh call.
type Place = [number, number, number, string, string?, string?]
let rows: Place[] | undefined
function directory(): Place[] {
  return rows ?? (rows = JSON.parse(seed.data))
}
export function Directory() {
  const [q, S] = useState(""),
    [focus, F] = useState<Place | undefined>(),
    [zoom, Z] = useState(1)
  const c = useColors(),
    data = useMemo(directory, [])
  const list = useMemo(() => {
    const out: Place[] = []
    const term = q.toLowerCase().trim()
    for (const row of data) {
      if (!term || (row[3] + " " + (row[4] ?? "")).toLowerCase().includes(term))
        out.push(row)
      if (out.length === 10) break
    }
    return out
  }, [q, data])
  const plot = useMemo(() => {
    const x = focus?.[2] ?? 0,
      y = focus?.[1] ?? 0,
      cells = new Map<string, { cx: number; cy: number; n: number; p: Place }>()
    data.forEach((p) => {
      const xx = 150 + ((((p[2] - x + 540) % 360) - 180) * zoom * 300) / 360
      const yy = 75 + ((y - p[1]) * zoom * 150) / 180
      if (xx < 0 || xx > 300 || yy < 0 || yy > 150) return
      const k = Math.floor(xx / 8) + "/" + Math.floor(yy / 8),
        prev = cells.get(k)
      if (prev) prev.n += 1
      else cells.set(k, { cx: xx, cy: yy, n: 1, p })
    })
    return [...cells.values()]
  }, [data, focus, zoom])
  return (
    <>
      <Txt kind="sub">
        BTC Map · {data.length.toLocaleString("en-US")} places in the offline catalogue.
      </Txt>
      <Field
        accessibilityLabel="Search the world map"
        placeholder="Search name or address"
        value={q}
        onChangeText={S}
      />
      <View style={[layout.mapFrame, { backgroundColor: c.tint }]}>
        <Svg width="100%" height={160} viewBox="0 0 300 150">
          <Rect width={300} height={150} fill={c.tint} />
          {[40, 80, 120].map((y) => (
            <Line key={y} x1={0} x2={300} y1={y} y2={y} stroke={c.line} />
          ))}
          {plot.map((a, i) => (
            <Circle
              key={i}
              cx={a.cx}
              cy={a.cy}
              r={Math.min(4, 1 + Math.log2(a.n + 1) * 0.5)}
              fill={c.brand}
              onPress={() => {
                F(a.p)
                Z(Math.min(64, Math.max(2, zoom * 2)))
              }}
            />
          ))}
        </Svg>
      </View>
      <View style={layout.row}>
        <Chip label="Zoom in" onPress={() => Z(Math.min(64, zoom * 2))} />
        <Chip
          label="World"
          onPress={() => {
            F(undefined)
            Z(1)
          }}
        />
      </View>
      {focus && (
        <Item
          label={focus[3]}
          detail={[focus[4], focus[5]].filter(Boolean).join(" · ") || "BTC Map location"}
        />
      )}
      {list.length ? (
        list.map((p) => (
          <Item
            key={p[0]}
            label={p[3]}
            detail={p[4] || "BTC Map"}
            onPress={() => {
              F(p)
              Z(32)
            }}
          />
        ))
      ) : (
        <Txt>No matching places.</Txt>
      )}
      <Txt kind="sub">Map data © OpenStreetMap contributors · BTC Map</Txt>
    </>
  )
}
