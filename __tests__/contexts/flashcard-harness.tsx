import React from "react"
import { render } from "@testing-library/react-native"
import { ThemeProvider } from "@rneui/themed"
import { Provider } from "react-redux"

import { FlashcardProvider } from "@app/contexts/Flashcard"
import { useFlashcard } from "@app/hooks/useFlashcard"
import { IsAuthedContextProvider } from "@app/graphql/is-authed-context"
import { PersistentStateContext } from "@app/store/persistent-state"
import { store } from "@app/store/redux"
import theme from "@app/rne-theme/theme"
import * as i18nReact from "@app/i18n/i18n-react"
import { loadLocale } from "@app/i18n/i18n-util.sync"

// The provider's own copy (the needs-update and AUTH toasts) comes from the
// app's dictionary, which TypesafeI18n renders nothing without.
loadLocale("en")
// A spec that mocks `@app/i18n/i18n-react` hands every `useI18nContext` its
// own LL, and has no component to mount (its mock has no default export, so
// the interop hands back the module object).
type I18nComponent = React.ComponentType<React.PropsWithChildren<{ locale: "en" }>>
const TypesafeI18n = (i18nReact as { default?: unknown }).default
const I18n = ({ children }: React.PropsWithChildren) => {
  if (typeof TypesafeI18n !== "function") return <>{children}</>
  const Component = TypesafeI18n as I18nComponent
  return <Component locale="en">{children}</Component>
}

/**
 * Shared harness for the FlashcardProvider specs. Mounts the provider under
 * the contexts it reads (theme, auth, persistent state, the redux store it
 * records tapped cards into) and hands every render's context value to
 * `onSnapshot`, so a spec can drive `readFlashcard` and read the resulting
 * state back without rendering any UI of its own. `children` render inside
 * the provider next to the probe, for a spec that drives a real screen, and
 * `container` wraps the provider inside those contexts, as app.tsx wraps it
 * in NavigationContainerWrapper.
 *
 * Module mocks (js-lnurl, axios, the toast) stay in each spec: `jest.mock`
 * is hoisted per test file, and the spec is what holds the mock references.
 */

export type FlashcardSnapshot = ReturnType<typeof useFlashcard>

/** First render pays the provider's module-load cost (rneui, nfc, animatable). */
export const PROVIDER_RENDER_TIMEOUT_MS = 30000

type ProbeProps = {
  onSnapshot: (snapshot: FlashcardSnapshot) => void
}

const Probe = ({ onSnapshot }: ProbeProps) => {
  onSnapshot(useFlashcard())
  return null
}

export type ProviderOptions = {
  /** Signed in unless a spec says otherwise; a signed-out read must not persist. */
  isAuthed?: boolean
  /** The persistent-state `updateState`, so a spec can see what was written. */
  updateState?: jest.Mock
  children?: React.JSX.Element
  /** What the provider mounts inside, e.g. the app's navigation container. */
  container?: React.ComponentType<React.PropsWithChildren>
}

export const renderProvider = (
  onSnapshot: (snapshot: FlashcardSnapshot) => void,
  {
    isAuthed = true,
    updateState = jest.fn(),
    children,
    container: Container = React.Fragment,
  }: ProviderOptions = {},
) =>
  render(
    <Provider store={store}>
      <I18n>
        <ThemeProvider theme={theme}>
          <IsAuthedContextProvider value={isAuthed}>
            <PersistentStateContext.Provider
              value={{
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                persistentState: {} as any,
                updateState,
                resetState: jest.fn(),
              }}
            >
              <Container>
                <FlashcardProvider>
                  <Probe onSnapshot={onSnapshot} />
                  {children ?? <></>}
                </FlashcardProvider>
              </Container>
            </PersistentStateContext.Provider>
          </IsAuthedContextProvider>
        </ThemeProvider>
      </I18n>
    </Provider>,
  )
