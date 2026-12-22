import AsyncStorage from "@react-native-async-storage/async-storage"
import { loadJson, saveJson } from "@app/utils/storage"
import { createContext, useContext, PropsWithChildren } from "react"
import {
  defaultPersistentState,
  migrateAndGetPersistentState,
  PersistentState,
} from "./state-migrations"
import * as React from "react"
import { shallowEqual } from "react-redux"

const PERSISTENT_STATE_KEY = "persistentState"

const loadPersistentState = async (): Promise<PersistentState> => {
  const data = await loadJson(PERSISTENT_STATE_KEY)
  return migrateAndGetPersistentState(data)
}

let firstLoad: Promise<PersistentState> | undefined

/** Starts the read before the provider mounts; the provider then picks it up. */
export const startLoadingPersistentState = () => {
  firstLoad = loadPersistentState()
}

const savePersistentState = async (state: PersistentState) => {
  return saveJson(PERSISTENT_STATE_KEY, state)
}

/**
 * The balances Home remembers for the next launch. They change with every
 * payment and price move, while the rest changes only when the user changes
 * something, so they have a context of their own (`useSavedBalances`): a new
 * balance must not redraw every screen that reads a setting.
 */
const SAVED_BALANCE_KEYS = [
  "breezBalance",
  "btcBalance",
  "cashBalance",
  "btcDisplayBalance",
  "cashDisplayBalance",
  "cardDisplayBalance",
] as const

type SavedBalanceKey = (typeof SAVED_BALANCE_KEYS)[number]
export type SavedBalances = Pick<PersistentState, SavedBalanceKey>
export type PersistentSettings = Omit<PersistentState, SavedBalanceKey>

const isSavedBalance = (key: string): boolean =>
  (SAVED_BALANCE_KEYS as readonly string[]).includes(key)

const pickState = (state: PersistentState, wanted: (key: string) => boolean) =>
  Object.fromEntries(Object.entries(state).filter(([key]) => wanted(key)))

const settingsOf = (state: PersistentState) =>
  pickState(state, (key) => !isSavedBalance(key)) as PersistentSettings

const balancesOf = (state: PersistentState) =>
  pickState(state, isSavedBalance) as SavedBalances

/** The previous object for as long as the next one holds the same values. */
const useUnchanged = <T extends object>(next: T): T => {
  const kept = React.useRef(next)
  if (!shallowEqual(kept.current, next)) kept.current = next
  return kept.current
}

/**
 * Put the signed-out state on disk now. resetState() saves too, but later, from
 * an effect: a sign-out has to know that the session is gone from the phone.
 */
export const saveSignedOutState = async (): Promise<boolean> => {
  if (await savePersistentState(defaultPersistentState)) return true
  // A full disk refuses the write but not the delete, and no state on disk
  // reads as signed out.
  try {
    await AsyncStorage.removeItem(PERSISTENT_STATE_KEY)
    return true
  } catch {
    return false
  }
}

// TODO: should not be exported
export type PersistentStateContextType = {
  /** Everything kept but the balances: read those with `useSavedBalances`. */
  persistentState: PersistentSettings
  updateState: (
    update: (state: PersistentState | undefined) => PersistentState | undefined,
  ) => void
  resetState: () => void
}

// TODO: should not be exported
export const PersistentStateContext = createContext<PersistentStateContextType | null>(
  null,
)

const SavedBalancesContext = createContext<SavedBalances>({})

export const PersistentStateProvider: React.FC<PropsWithChildren> = ({ children }) => {
  const [persistentState, setPersistentState] = React.useState<
    PersistentState | undefined
  >(undefined)

  React.useEffect(() => {
    if (persistentState) {
      savePersistentState(persistentState)
    }
  }, [persistentState])

  React.useEffect(() => {
    ;(async () => {
      // Only the first mount: a later one must read what was saved since.
      const load = firstLoad ?? loadPersistentState()
      firstLoad = undefined
      const loadedState = await load
      setPersistentState(loadedState)
    })()
  }, [])

  const resetState = React.useCallback(() => {
    setPersistentState(defaultPersistentState)
  }, [])

  // An update that changes nothing keeps the old state: no redraw, no write.
  const updateState = React.useCallback<PersistentStateContextType["updateState"]>(
    (update) =>
      setPersistentState((state) => {
        const next = update(state)
        return shallowEqual(state, next) ? state : next
      }),
    [],
  )

  const state = persistentState ?? defaultPersistentState
  const settings = useUnchanged(React.useMemo(() => settingsOf(state), [state]))
  const balances = useUnchanged(React.useMemo(() => balancesOf(state), [state]))
  const value = React.useMemo(
    () => ({ persistentState: settings, updateState, resetState }),
    [settings, updateState, resetState],
  )

  return persistentState ? (
    <PersistentStateContext.Provider value={value}>
      <SavedBalancesContext.Provider value={balances}>
        {children}
      </SavedBalancesContext.Provider>
    </PersistentStateContext.Provider>
  ) : null
}

export const usePersistentStateContext = (() =>
  useContext(PersistentStateContext)) as () => PersistentStateContextType

/** The balances as last shown, kept across launches. Redraws on each new one. */
export const useSavedBalances = (): SavedBalances => useContext(SavedBalancesContext)
