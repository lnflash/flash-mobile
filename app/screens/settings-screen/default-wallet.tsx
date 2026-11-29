import { gql } from "@apollo/client"
import {
  useAccountUpdateDefaultWalletIdMutation,
  useSetDefaultWalletScreenQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Text, makeStyles } from "@rneui/themed"
import * as React from "react"
import { View } from "react-native"
import { Screen } from "../../components/screen"
import { testProps } from "../../utils/testProps"
import { GaloyInfo } from "@app/components/atomic/galoy-info"
import { MenuSelect, MenuSelectItem } from "@app/components/menu-select"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { getCashWallet } from "@app/graphql/wallets-utils"
import { useBreez } from "@app/hooks"
import { usePersistentStateContext } from "@app/store/persistent-state"

gql`
  mutation accountUpdateDefaultWalletId($input: AccountUpdateDefaultWalletIdInput!) {
    accountUpdateDefaultWalletId(input: $input) {
      errors {
        message
      }
      account {
        id
        defaultWalletId
      }
    }
  }

  query setDefaultWalletScreen {
    me {
      id
      defaultAccount {
        id
        defaultWalletId
        wallets {
          id
          balance
          walletCurrency
          isExternal
        }
      }
    }
  }
`

export const DefaultWalletScreen: React.FC = () => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const sg = useStyleGuide()
  const isAuthed = useIsAuthed()
  const {
    btcWallet,
    loading: breezLoading,
    externalWalletLoading,
    externalWalletError,
    retryExternalWalletRegistration,
  } = useBreez()

  const { persistentState, updateState } = usePersistentStateContext()

  const { data } = useSetDefaultWalletScreenQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })
  const [updateDefaultWalletId] = useAccountUpdateDefaultWalletIdMutation()

  const usdWallet = getCashWallet(data?.me?.defaultAccount?.wallets)

  const btcWalletId = btcWallet?.id
  const usdWalletId = usdWallet?.id

  const defaultWalletId = persistentState.defaultWallet?.id || usdWalletId

  if (!usdWalletId) {
    return <Text style={styles.loadingText}>{"Loading default account..."}</Text>
  }

  if (!btcWalletId) {
    if (externalWalletError) {
      return (
        <Text style={styles.errorText} onPress={retryExternalWalletRegistration}>
          {externalWalletError}
        </Text>
      )
    }

    if (breezLoading || externalWalletLoading) {
      return <Text style={styles.loadingText}>{"Loading BTC account..."}</Text>
    }

    return (
      <Text style={styles.loadingText} onPress={retryExternalWalletRegistration}>
        {"Tap to retry BTC account setup"}
      </Text>
    )
  }

  const handleSetDefaultWallet = async (id: string) => {
    let defaultWallet = usdWallet

    if (id === btcWalletId) {
      defaultWallet = btcWallet
    }

    if (defaultWallet.id) {
      await updateDefaultWalletId({
        variables: { input: { walletId: defaultWallet.id } },
      })
    }

    updateState((state: any) => {
      if (state)
        return {
          ...state,
          defaultWallet,
        }
      return undefined
    })
  }

  const Wallets = [
    {
      // TODO: translation
      name: "Bitcoin",
      id: btcWalletId,
    },
    {
      name: "Cash (USD)",
      id: usdWalletId,
    },
  ] as const

  return (
    <Screen
      preset="scroll"
      backgroundColor={sg.color.page}
      style={styles.container}
    >
      <MenuSelect value={defaultWalletId || ""} onChange={handleSetDefaultWallet}>
        {Wallets.map(({ name, id }) => (
          <MenuSelectItem key={id} value={id} {...testProps(name)}>
            {name}
          </MenuSelectItem>
        ))}
      </MenuSelect>
      <View style={styles.containerInfo}>
        <GaloyInfo>{LL.DefaultWalletScreen.info()}</GaloyInfo>
      </View>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    container: {
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.page,
    },
    containerInfo: {
      marginTop: sg.space.page,
    },
    loadingText: {
      padding: sg.space.page,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    errorText: {
      padding: sg.space.page,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.nameCard.danger,
    },
  }
})
