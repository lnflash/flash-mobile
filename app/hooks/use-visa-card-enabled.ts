import { useFeatureFlags } from "@app/config/feature-flags-context"
import { useVisaCardGlobalsQuery } from "@app/graphql/generated"
import { useAppConfig } from "@app/hooks/use-app-config"

/**
 * The Visa card is on only when the app-wide switch, the server's own switch
 * and a non-Main deployment all agree. Any one of them can keep the screen
 * out of Home.
 */
export const useVisaCardEnabled = (): boolean => {
  const { virtualCardEnabled } = useFeatureFlags()
  const {
    appConfig: { galoyInstance },
  } = useAppConfig()
  // Main never asks: its server may not know the field, and a schema error
  // there would surface as a network error for every user who opens More.
  const { data } = useVisaCardGlobalsQuery({
    skip: !virtualCardEnabled || galoyInstance.id === "Main",
  })

  return Boolean(
    virtualCardEnabled &&
      data?.globals?.virtualCardEnabled &&
      galoyInstance.id !== "Main",
  )
}
