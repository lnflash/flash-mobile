import * as React from "react"
import { Platform, Text } from "react-native"
import { act, render } from "@testing-library/react-native"
import {
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native"
import { createNativeStackNavigator } from "@react-navigation/native-stack"

import { ReturnGuard, useReturnGuard } from "@app/navigation/return-guard"

type Params = { home: undefined; details: undefined }
const Stack = createNativeStackNavigator<Params>()
const navigation = createNavigationContainerRef<Params>()
const Page = () => <Text>page</Text>

const App = () => {
  const { screenListeners, isReturning } = useReturnGuard()
  return (
    <NavigationContainer ref={navigation}>
      <ReturnGuard isReturning={isReturning}>
        <Stack.Navigator screenListeners={screenListeners}>
          <Stack.Screen name="home" component={Page} />
          <Stack.Screen name="details" component={Page} />
        </Stack.Navigator>
      </ReturnGuard>
    </NavigationContainer>
  )
}

const os = Platform.OS
let now: jest.SpyInstance
beforeEach(() => {
  now = jest.spyOn(performance, "now").mockReturnValue(1000)
})
afterEach(() => {
  now.mockRestore()
  Platform.OS = os
})

const open = () => {
  const view = render(<App />)
  act(() => navigation.navigate("details"))
  return () => view.getByTestId("return-guard").props.onStartShouldSetResponderCapture()
}

it("takes no taps while a closed screen slides away on Android", () => {
  Platform.OS = "android"
  const swallowsTap = open()
  // Opening a screen blocks nothing.
  expect(swallowsTap()).toBe(false)

  act(() => navigation.goBack())
  now.mockReturnValue(1300)
  expect(swallowsTap()).toBe(true)
  now.mockReturnValue(1500)
  expect(swallowsTap()).toBe(false)
})

it("leaves iOS alone", () => {
  Platform.OS = "ios"
  const swallowsTap = open()
  act(() => navigation.goBack())
  expect(swallowsTap()).toBe(false)
})
