// Opening Support from Settings with Chat off turns the Chat tab on and goes to
// the conversation. The chat list has to be under it, or the tab only ever
// shows Support from then on (ENG-942).
import * as React from "react"
import { Text } from "react-native"
import { act, fireEvent, render, screen } from "@testing-library/react-native"
import {
  createNavigationContainerRef,
  NavigationContainer,
} from "@react-navigation/native"
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs"
import { createStackNavigator } from "@react-navigation/stack"

import { FloatingTabBar } from "@app/components/style-guide/floating-tab-bar"
import { useOpenSupportChat } from "@app/hooks/use-open-support-chat"

let mockChatEnabled = false
let mockRerender: () => void = () => undefined

jest.mock("@rneui/themed", () => ({
  ...jest.requireActual("@rneui/themed"),
  useTheme: () => ({ theme: { mode: "light" } }),
}))
jest.mock("@app/i18n/i18n-react", () => ({ useI18nContext: () => ({ LL: {} }) }))
jest.mock("@app/screens/chat/chatContext", () => ({
  useChatContext: () => ({ userPublicKey: "me" }),
}))
jest.mock("@app/hooks/use-app-config", () => ({
  useAppConfig: () => ({ appConfig: {} }),
}))
jest.mock("@app/utils/nostr", () => ({ getGroupId: () => "group" }))
jest.mock("@app/store/persistent-state", () => ({
  usePersistentStateContext: () => ({
    persistentState: { chatEnabled: mockChatEnabled },
    updateState: () => {
      mockChatEnabled = true
      mockRerender()
    },
  }),
}))

const Root = createStackNavigator()
const Tab = createBottomTabNavigator()
const Chat = createStackNavigator()
const ref = createNavigationContainerRef()
const plain = { animationEnabled: false, headerShown: false }

const ChatStack = () => (
  <Chat.Navigator screenOptions={plain}>
    <Chat.Screen name="chatList">{() => <Text>list</Text>}</Chat.Screen>
    <Chat.Screen name="messages">{() => <Text>conversation</Text>}</Chat.Screen>
  </Chat.Navigator>
)
const Tabs = () => (
  <Tab.Navigator
    screenOptions={({ route }) => ({
      headerShown: false,
      tabBarTestID: `tab-${route.name}`,
    })}
    tabBar={(props) => <FloatingTabBar {...props} />}
  >
    <Tab.Screen name="Home">{() => <Text>home</Text>}</Tab.Screen>
    {mockChatEnabled && <Tab.Screen name="Chat" component={ChatStack} />}
  </Tab.Navigator>
)
let open: () => void
const Settings = () => {
  open = useOpenSupportChat()
  return <Text>settings</Text>
}
const App = () => {
  const [, tick] = React.useReducer((n: number) => n + 1, 0)
  mockRerender = tick
  return (
    <NavigationContainer ref={ref}>
      <Root.Navigator screenOptions={plain}>
        <Root.Screen name="Primary">{() => <Tabs />}</Root.Screen>
        <Root.Screen name="settings">{() => <Settings />}</Root.Screen>
      </Root.Navigator>
    </NavigationContainer>
  )
}

it("goes back from Support to the chat list, not out of the Chat tab", async () => {
  render(<App />)
  await act(async () => ref.navigate("settings" as never))
  await act(async () => open())
  expect(screen.getByText("conversation")).toBeTruthy()

  await act(async () => ref.goBack())
  expect(screen.getByText("list")).toBeTruthy()
  expect(screen.queryByText("conversation")).toBeNull()
})

it("shows the chat list again after a visit to another tab", async () => {
  mockChatEnabled = false
  render(<App />)
  await act(async () => ref.navigate("settings" as never))
  await act(async () => open())
  await act(async () => ref.goBack())
  expect(screen.getByText("list")).toBeTruthy()

  await act(async () => fireEvent.press(screen.getByTestId("tab-Home")))
  await act(async () => fireEvent.press(screen.getByTestId("tab-Chat")))
  expect(screen.queryByText("conversation")).toBeNull()
  expect(screen.getByText("list")).toBeTruthy()
})
