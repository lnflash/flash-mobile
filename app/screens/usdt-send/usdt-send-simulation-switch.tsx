import React, { useEffect, useState } from "react"
import { StyleSheet, Switch, View } from "react-native"
import { Text } from "@rneui/themed"
import {
  useApolloClient,
  type ApolloClient,
  type NormalizedCacheObject,
} from "@apollo/client"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks/use-app-config"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { accountScope } from "./usdt-send-access"
import { simulationInThisBuild } from "./local-simulation"
import { setSimulationOptIn, simulationOptedIn } from "./usdt-send-store"

/**
 * Developer screen switch for the on-device USDT Send simulation. Absent from
 * builds without USDT_SEND_SIMULATION (store builds refuse that key), and
 * stored per signed-in account: another account on this phone stays off.
 */
export function UsdtSendSimulationSwitch() {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const authed = useIsAuthed()
  const { appConfig } = useAppConfig()
  const endpoint = appConfig.galoyInstance.graphqlUri
  const client = useApolloClient() as ApolloClient<NormalizedCacheObject>
  const [scope, setScope] = useState<string>()
  const [on, setOn] = useState(false)
  const allowed = simulationInThisBuild()
  useEffect(() => {
    if (!allowed || !authed) return undefined
    let alive = true
    accountScope(client, endpoint)
      .then(async (me) => {
        if (!alive || !me) return
        setScope(me.scope)
        const value = await simulationOptedIn(me.scope)
        if (alive) setOn(value)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [allowed, authed, client, endpoint])
  if (!allowed || !authed || !scope) return null
  return (
    <View style={{ gap: sg.space.sm, paddingVertical: sg.space.md }}>
      <View style={[styles.row, { gap: sg.space.md }]}>
        <Text
          style={[styles.label, { color: sg.color.text, fontFamily: sg.font.semibold }]}
        >
          {LL.UsdtSend.simulationSwitch()}
        </Text>
        <Switch
          testID="usdt-send-simulation-switch"
          accessibilityLabel={LL.UsdtSend.simulationSwitch()}
          value={on}
          onValueChange={(next) => {
            setOn(next)
            setSimulationOptIn(scope, next).catch(() => setOn(!next))
          }}
        />
      </View>
      <Text style={{ color: sg.color.textMuted, fontSize: sg.type.caption.size }}>
        {LL.UsdtSend.simulationSwitchNote()}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  label: { flex: 1 },
})
