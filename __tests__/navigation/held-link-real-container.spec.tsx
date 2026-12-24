/**
 * The other spec for this wrapper replaces NavigationContainer, so it cannot
 * see when the real one drops and re-adds its link listener. The PIN screen
 * unlocks and resets to Primary in one go. React then runs every effect
 * cleanup, the link listener's included, before the state change that opens
 * the held link, and the link was lost: Home opened instead of the scanner.
 */
import * as React from "react"
import { Linking, Text } from "react-native"
import { act, render, screen } from "@testing-library/react-native"
import { NavigationProp, useNavigation } from "@react-navigation/native"
import { createStackNavigator } from "@react-navigation/stack"

import {
  NavigationContainerWrapper,
  useAuthenticationContext,
} from "../../app/navigation/navigation-container-wrapper"
import { RootStackParamList } from "../../app/navigation/stack-param-lists"

jest.mock("@rneui/themed", () => ({
  ...jest.requireActual("@rneui/themed"),
  useTheme: () => ({ theme: { mode: "light" } }),
}))
jest.mock("../../app/navigation/app-entered", () => ({ markAppEntered: jest.fn() }))
jest.mock("react-native-bootsplash", () => ({ hide: jest.fn() }))
jest.mock("@react-native-firebase/analytics", () => ({
  getAnalytics: () => ({ logScreenView: jest.fn() }),
}))
jest.mock("../../app/graphql/is-authed-context", () => ({ useIsAuthed: () => true }))

const Stack = createStackNavigator<RootStackParamList>()

let toPin: () => void
let enterPin: () => Promise<void>

const Check = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  toPin = () => navigation.reset({ index: 0, routes: [{ name: "pin" as never }] })
  return <Text>check</Text>
}

/** What PinScreen does with a correct PIN, after reading it from the keystore. */
const Pin = () => {
  const navigation = useNavigation<NavigationProp<RootStackParamList>>()
  const { setAppUnlocked } = useAuthenticationContext()
  enterPin = async () => {
    await Promise.resolve()
    setAppUnlocked()
    navigation.reset({ index: 0, routes: [{ name: "Primary" }] })
  }
  return <Text>pin</Text>
}
const Home = () => <Text>home</Text>
const Scanner = () => <Text>scanner</Text>

it("opens a link that arrived on the PIN screen once the PIN is right", async () => {
  const handlers = new Set<(event: { url: string }) => void>()
  jest.spyOn(console, "log").mockImplementation(() => undefined)
  jest.spyOn(Linking, "getInitialURL").mockResolvedValue(null)
  jest.spyOn(Linking, "addEventListener").mockImplementation(((
    _event: string,
    handler: (event: { url: string }) => void,
  ) => {
    handlers.add(handler)
    return { remove: () => handlers.delete(handler) }
  }) as unknown as typeof Linking.addEventListener)

  render(
    <NavigationContainerWrapper>
      <Stack.Navigator screenOptions={{ animationEnabled: false, headerShown: false }}>
        <Stack.Screen name="authenticationCheck" component={Check} />
        <Stack.Screen name="pin" component={Pin} />
        <Stack.Screen name="Primary" component={Home} />
        <Stack.Screen name="scanningQRCode" component={Scanner} />
      </Stack.Navigator>
    </NavigationContainerWrapper>,
  )
  await act(async () => undefined)
  await act(async () => toPin())
  expect(screen.getByText("pin")).toBeTruthy()

  await act(async () =>
    handlers.forEach((handler) => handler({ url: "flash://widget/scan" })),
  )
  expect(screen.queryByText("scanner")).toBeNull()

  await act(async () => enterPin())
  expect(screen.getByText("scanner")).toBeTruthy()
})
