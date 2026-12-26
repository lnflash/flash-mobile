import React, {
  useState,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react"
import { getRemoteConfig } from "@react-native-firebase/remote-config"
import { useAppConfig } from "@app/hooks"
import { useLevel } from "@app/graphql/level-context"
import {
  assistantInThisBuild,
  isTestBuild,
  useAssistantDevOverride,
  useAssistantRepliesDevOverride,
  useAssistantVoiceDevOverride,
} from "./assistant-dev-override"

const DeviceAccountEnabledKey = "deviceAccountEnabledRestAuth"
const BridgeTopupEnabledKey = "bridgeTopupEnabled"
const CardOrderEnabledKey = "cardOrderEnabled"
const VirtualCardEnabledKey = "virtualCardEnabled"
// Lets a Cashu card be topped up in USD as well as sats (ENG-616 D1). Off
// until flash-pos refuses or supports USD cards (ENG-619): today it prices
// every card proof as sats, so a USD card would be charged many times over.
const CashuCardUsdEnabledKey = "cashuCardUsdEnabled"
// The Flash assistant (ENG-684, docs/ai-assistant-tool-registry.md §1, rule 7):
// the assistant itself, voice input, spoken replies, the server-side model
// fallback, and the on-device model (ENG-690). All five stay off until
// Remote Config turns them on, on the Local instance too: dogfooding flips
// the remote flag.
const AssistantEnabledKey = "assistantEnabled"
const AssistantVoiceKey = "assistantVoice"
const AssistantVoiceRepliesKey = "assistantVoiceReplies"
const AssistantServerFallbackKey = "assistantServerFallback"
// The on-device model tier's own switch (ENG-690, architect decision 2): it
// rides on two beta SDKs (Foundation Models, ML Kit GenAI), and dogfooding
// compares the grammar alone with the grammar and the model. The tier runs
// only while assistantEnabled is on too (ask-flash-screen.tsx).
const AssistantOnDeviceModelKey = "assistantOnDeviceModel"
// Group chat. Off until Remote Config turns it on, on the Local instance and
// in test builds too. The flag alone shows nothing: the build also needs a
// group server address (app/screens/chat/GroupChat/constants.ts).
const GroupChatEnabledKey = "groupChatEnabled"

// The eCash Card order entries and route follow the build, not the instance
// picked on the developer screen: a store build shows them only when Remote
// Config turns them on; a test build (isTestBuild) always does.
export const cardOrderEnabledFor = ({
  remote,
  testBuild,
}: {
  remote: boolean
  testBuild: boolean
}): boolean => remote || testBuild

type FeatureFlags = {
  deviceAccountEnabled: boolean
  bridgeTopupEnabled: boolean
  cardOrderEnabled: boolean
  // Optional so older test fixtures that build a FeatureFlags literal do not
  // have to know about the card; the provider always supplies it.
  virtualCardEnabled?: boolean
  cashuCardUsdEnabled: boolean
  assistantEnabled: boolean
  assistantVoice: boolean
  assistantVoiceReplies: boolean
  assistantServerFallback: boolean
  assistantOnDeviceModel: boolean
  groupChatEnabled: boolean
}

type BooleanKey =
  | typeof DeviceAccountEnabledKey
  | typeof BridgeTopupEnabledKey
  | typeof CardOrderEnabledKey
  | typeof VirtualCardEnabledKey
  | typeof CashuCardUsdEnabledKey
  | typeof AssistantEnabledKey
  | typeof AssistantVoiceKey
  | typeof AssistantVoiceRepliesKey
  | typeof AssistantServerFallbackKey
  | typeof AssistantOnDeviceModelKey
  | typeof GroupChatEnabledKey

type RemoteConfig = {
  [DeviceAccountEnabledKey]: boolean
  [BridgeTopupEnabledKey]: boolean
  [CardOrderEnabledKey]: boolean
  [VirtualCardEnabledKey]: boolean
  [CashuCardUsdEnabledKey]: boolean
  [AssistantEnabledKey]: boolean
  [AssistantVoiceKey]: boolean
  [AssistantVoiceRepliesKey]: boolean
  [AssistantServerFallbackKey]: boolean
  [AssistantOnDeviceModelKey]: boolean
  [GroupChatEnabledKey]: boolean
}

const defaultRemoteConfig: RemoteConfig = {
  deviceAccountEnabledRestAuth: true,
  bridgeTopupEnabled: false,
  cardOrderEnabled: false,
  virtualCardEnabled: true,
  cashuCardUsdEnabled: false,
  assistantEnabled: false,
  assistantVoice: false,
  assistantVoiceReplies: false,
  assistantServerFallback: false,
  assistantOnDeviceModel: false,
  groupChatEnabled: false,
}

const defaultFeatureFlags: FeatureFlags = {
  deviceAccountEnabled: false,
  bridgeTopupEnabled: false,
  cardOrderEnabled: false,
  virtualCardEnabled: true,
  cashuCardUsdEnabled: false,
  assistantEnabled: false,
  assistantVoice: false,
  assistantVoiceReplies: false,
  assistantServerFallback: false,
  assistantOnDeviceModel: false,
  groupChatEnabled: false,
}

// Resolves once the native side has handed JS its values: the defaults above
// and whatever a previous launch fetched and activated. Until then the JS
// cache is empty and every getValue reads "static".
const nativeValuesLoaded = getRemoteConfig().setDefaults(defaultRemoteConfig)

getRemoteConfig().setConfigSettings({
  minimumFetchIntervalMillis: 0,
})

// How long a signed-out cold start waits on Remote Config before showing the
// app anyway, when no earlier launch fetched any (`hasFetchedValues`). Past this, the app runs on the values already active
// (`readActive`): what a previous launch fetched and activated, else the
// defaults above. The fetch keeps going and updates the flags in-session when
// it lands. Without the bound, a slow or dead network held the splash for the
// fetch's whole 60 s HTTP timeout, or forever (ENG-634).
export const REMOTE_CONFIG_GATE_MS = 5000

/**
 * The values active right now, without fetching: what a previous launch
 * fetched and activated, else the defaults above. A key the JS cache does not
 * hold yet (source "static", before `nativeValuesLoaded`) reads as its
 * default here, not as the static `false`.
 */
const readActive = (): RemoteConfig => {
  const read = (key: BooleanKey): boolean => {
    const value = getRemoteConfig().getValue(key)
    return value.getSource() === "static" ? defaultRemoteConfig[key] : value.asBoolean()
  }
  return {
    [DeviceAccountEnabledKey]: read(DeviceAccountEnabledKey),
    [BridgeTopupEnabledKey]: read(BridgeTopupEnabledKey),
    [CardOrderEnabledKey]: read(CardOrderEnabledKey),
    [VirtualCardEnabledKey]: read(VirtualCardEnabledKey),
    [CashuCardUsdEnabledKey]: read(CashuCardUsdEnabledKey),
    [AssistantEnabledKey]: read(AssistantEnabledKey),
    [AssistantVoiceKey]: read(AssistantVoiceKey),
    [AssistantVoiceRepliesKey]: read(AssistantVoiceRepliesKey),
    [AssistantServerFallbackKey]: read(AssistantServerFallbackKey),
    [AssistantOnDeviceModelKey]: read(AssistantOnDeviceModelKey),
    [GroupChatEnabledKey]: read(GroupChatEnabledKey),
  }
}

/** Whether an earlier launch fetched and activated values on this phone. */
const hasFetchedValues = (): boolean =>
  Object.keys(defaultRemoteConfig).some(
    (key) => getRemoteConfig().getValue(key).getSource() === "remote",
  )

export const FeatureFlagContext = createContext<FeatureFlags>(defaultFeatureFlags)

export const FeatureFlagContextProvider: React.FC<React.PropsWithChildren> = ({
  children,
}) => {
  const [remoteConfig, setRemoteConfig] = useState<RemoteConfig>(readActive)

  const { currentLevel } = useLevel()
  const [remoteConfigReady, setRemoteConfigReady] = useState(false)

  const {
    appConfig: { galoyInstance },
  } = useAppConfig()

  const mounted = useRef(true)
  // A debug or e2e build's switch for the assistant (ENG-689), and a local
  // phone build's with ASSISTANT_DEV_LINK (ENG-734); never meant for a store
  // build (assistant-dev-override.ts says where that is enforced).
  const assistantDevOverride = useAssistantDevOverride()
  const assistantVoiceDevOverride = useAssistantVoiceDevOverride()
  const assistantRepliesDevOverride = useAssistantRepliesDevOverride()

  useEffect(() => {
    mounted.current = true
    const gate = setTimeout(() => {
      if (mounted.current) setRemoteConfigReady(true)
    }, REMOTE_CONFIG_GATE_MS)

    // The previously activated values, as soon as the native side hands them
    // over (a local read, well inside the gate), so a gate that opens before
    // the fetch lands runs on them and not on the hard-coded defaults. Read
    // whenever it lands: the JS cache always holds the latest active values.
    nativeValuesLoaded.then(
      () => {
        if (!mounted.current) return
        setRemoteConfig(readActive())
        // A launch before this one fetched values: good enough to open with,
        // while the fetch below brings any change in-session.
        if (hasFetchedValues()) setRemoteConfigReady(true)
      },
      () => undefined,
    )
    ;(async () => {
      try {
        await getRemoteConfig().fetchAndActivate()
        if (!mounted.current) return
        setRemoteConfig(readActive())
      } catch (err) {
        console.error("Error fetching remote config: ", err)
      } finally {
        clearTimeout(gate)
        if (mounted.current) setRemoteConfigReady(true)
      }
    })()

    return () => {
      mounted.current = false
      clearTimeout(gate)
    }
  }, [])

  const featureFlags = useMemo<FeatureFlags>(
    () => ({
      deviceAccountEnabled:
        remoteConfig.deviceAccountEnabledRestAuth || galoyInstance.id === "Local",
      bridgeTopupEnabled: remoteConfig.bridgeTopupEnabled || galoyInstance.id === "Local",
      cardOrderEnabled: cardOrderEnabledFor({
        remote: remoteConfig.cardOrderEnabled,
        testBuild: isTestBuild(),
      }),
      virtualCardEnabled: remoteConfig.virtualCardEnabled,
      cashuCardUsdEnabled:
        remoteConfig.cashuCardUsdEnabled || galoyInstance.id === "Local",
      // No Local override for the assistant flags (spec §1, rule 7). A debug
      // or e2e build, or a local phone build with ASSISTANT_DEV_LINK, may turn
      // the assistant itself on with a dev link (assistant-dev-override.ts,
      // ENG-689 decision 3, ENG-734), never meant for a store build.
      // Debug links can explicitly opt into voice atomically with the assistant;
      // a Remote Config fetch cannot overwrite that test-session choice.
      // A store build leaves the assistant out, whatever Remote Config says
      // (assistantInThisBuild); voice, replies and the model are read only
      // together with assistantEnabled (ask-flash-screen.tsx).
      assistantEnabled:
        assistantInThisBuild() && (remoteConfig.assistantEnabled || assistantDevOverride),
      assistantVoice: remoteConfig.assistantVoice || assistantVoiceDevOverride,
      assistantVoiceReplies:
        remoteConfig.assistantVoiceReplies || assistantRepliesDevOverride,
      assistantServerFallback: remoteConfig.assistantServerFallback,
      assistantOnDeviceModel: remoteConfig.assistantOnDeviceModel,
      // Remote Config alone: no Local, test-build or dev override.
      groupChatEnabled: remoteConfig.groupChatEnabled,
    }),
    [
      remoteConfig,
      galoyInstance.id,
      assistantDevOverride,
      assistantVoiceDevOverride,
      assistantRepliesDevOverride,
    ],
  )

  if (!remoteConfigReady && currentLevel === "NonAuth") {
    return null
  }

  return (
    <FeatureFlagContext.Provider value={featureFlags}>
      {children}
    </FeatureFlagContext.Provider>
  )
}

export const useFeatureFlags = () => useContext(FeatureFlagContext)
