import { gql } from "@apollo/client"
import {
  useAccountUpdateDefaultWalletIdMutation,
  useSetDefaultWalletScreenQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Text, makeStyles } from "@rneui/themed"
import * as React from "react"
import { ActivityIndicator, Pressable, View } from "react-native"
import { Screen } from "../../components/screen"
import { testProps } from "../../utils/testProps"
import { GaloyInfo } from "@app/components/atomic/galoy-info"
import { MenuSelect, MenuSelectItem } from "@app/components/menu-select"
import { useCloseOnChoice } from "./use-close-on-choice"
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
  const closing = useCloseOnChoice()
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
    return <ActivityIndicator style={styles.loadingText} color={sg.color.textMuted} />
  }

  if (!btcWalletId) {
    if (!externalWalletError && (breezLoading || externalWalletLoading)) {
      return <ActivityIndicator style={styles.loadingText} color={sg.color.textMuted} />
    }
    return (
      <View style={styles.container}>
        {externalWalletError ? (
          <Text style={styles.errorText}>{externalWalletError}</Text>
        ) : null}
        <Pressable
          accessibilityRole="button"
          style={styles.retry}
          onPress={retryExternalWalletRegistration}
        >
          <Text style={styles.retryText}>{LL.common.tryAgain()}</Text>
        </Pressable>
      </View>
    )
  }

  const handleSetDefaultWallet = async (id: string) => {
    let defaultWallet = usdWallet

    if (id === btcWalletId) {
      defaultWallet = btcWallet
    }

    if (!defaultWallet?.id) return false
    const { data: result } = await updateDefaultWalletId({
      variables: { input: { walletId: defaultWallet.id } },
    })
    const saved = result?.accountUpdateDefaultWalletId
    if (!saved?.account || saved.errors.length) {
      throw new Error("Default wallet preference was not saved")
    }
    // The server answers `defaultWalletId` with the Cash wallet whatever was
    // stored (the cash wallet presentation), so Bitcoin never reads back as
    // the default. The choice that counts in the app is the one kept below.

    updateState((state: any) => {
      if (state)
        return {
          ...state,
          defaultWallet,
          serverDefaultIsCash: defaultWallet?.id === usdWallet?.id,
        }
      return undefined
    })
  }

  const Wallets = [
    {
      name: LL.common.bitcoin(),
      id: btcWalletId,
    },
    {
      name: LL.common.stablesatsUsd(),
      id: usdWalletId,
    },
  ] as const

  return (
    <Screen preset="scroll" backgroundColor={sg.color.page} style={styles.container}>
      <MenuSelect
        value={defaultWalletId || ""}
        onChange={closing(handleSetDefaultWallet)}
      >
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
    retry: { minHeight: sg.size.headerButton, justifyContent: "center" },
    retryText: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },
    errorText: {
      padding: sg.space.page,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.nameCard.danger,
    },
  }
})
