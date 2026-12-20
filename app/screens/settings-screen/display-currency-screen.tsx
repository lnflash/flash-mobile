import React, { useState } from "react"
import { makeStyles, Text } from "@rneui/themed"
import { Pressable, ScrollView, TextInput, View } from "react-native"
import { gql } from "@apollo/client"
import { SgIcon } from "@app/components/style-guide/sg-icon"

// components
import { Screen } from "../../components/screen"
import { Loading } from "@app/contexts/ActivityIndicatorContext"
import { MenuSelect, MenuSelectItem } from "@app/components/menu-select"
import { useCloseOnChoice } from "./use-close-on-choice"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

// hooks
import { usePersistentStateContext } from "@app/store/persistent-state"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"

// gql
import {
  Currency,
  RealtimePriceDocument,
  useAccountUpdateDisplayCurrencyMutation,
  useCurrencyListQuery,
  useDisplayCurrencyQuery,
} from "@app/graphql/generated"

gql`
  mutation accountUpdateDisplayCurrency($input: AccountUpdateDisplayCurrencyInput!) {
    accountUpdateDisplayCurrency(input: $input) {
      errors {
        message
      }
      account {
        id
        displayCurrency
      }
    }
  }
`

export const DisplayCurrencyScreen: React.FC = () => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const closing = useCloseOnChoice()
  const sg = useStyleGuide()
  const isAuthed = useIsAuthed()

  const [newCurrency, setNewCurrency] = useState("")
  const [searchText, setSearchText] = useState("")

  const { updateState } = usePersistentStateContext()

  const [updateDisplayCurrency] = useAccountUpdateDisplayCurrencyMutation()
  const { data: dataAuthed } = useDisplayCurrencyQuery({ skip: !isAuthed })
  const { data, loading } = useCurrencyListQuery({
    fetchPolicy: "cache-and-network",
    skip: !isAuthed,
  })

  const displayCurrency = dataAuthed?.me?.defaultAccount?.displayCurrency

  const selection = newCurrency || displayCurrency || ""
  const currencies = data?.currencyList ?? []
  const matchingCurrencies = searchText.trim()
    ? getMatchingCurrencies(searchText, currencies)
    : [
        ...currencies.filter((c) => c.id === selection),
        ...currencies.filter((c) => c.id !== selection),
      ]

  const handleCurrencyChange = async (currencyId: string) => {
    const { data: result } = await updateDisplayCurrency({
      variables: { input: { currency: currencyId } },
      refetchQueries: [RealtimePriceDocument],
    })
    const saved = result?.accountUpdateDisplayCurrency
    if (
      !saved?.account ||
      saved.errors.length ||
      saved.account.displayCurrency !== currencyId
    ) {
      throw new Error("Currency preference was not saved")
    }
    updateState((state: any) => {
      if (state)
        return {
          ...state,
          currencyChanged: true,
        }
      return undefined
    })
    setNewCurrency(currencyId)
  }

  if (loading && !data?.currencyList) return <Loading />

  if (!data?.currencyList) {
    return (
      <View style={styles.errorContainer}>
        <Text type="h1" style={styles.errorText}>
          {LL.DisplayCurrencyScreen.errorLoading()}
        </Text>
      </View>
    )
  }

  return (
    <Screen backgroundColor={sg.color.page}>
      <View style={styles.searchField}>
        <TextInput
          accessibilityLabel={LL.common.search()}
          testID={LL.common.search()}
          placeholder={LL.common.search()}
          placeholderTextColor={sg.color.textMuted}
          value={searchText}
          onChangeText={setSearchText}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={styles.searchInput}
        />
        {Boolean(searchText) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={LL.DisplayCurrencyScreen.clearSearch()}
            style={styles.clearButton}
            onPress={() => setSearchText("")}
          >
            <SgIcon
              name="close"
              size={sg.size.icon.row}
              look={{ color: sg.color.text, strokeWidth: sg.list.seeAll.strokeWidth }}
            />
          </Pressable>
        )}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
        {matchingCurrencies.length ? (
          <MenuSelect value={selection} onChange={closing(handleCurrencyChange)}>
            {matchingCurrencies.map((currency) => (
              <MenuSelectItem key={currency.id} value={currency.id}>
                {currency.id} · {currency.name} {currency.flag}
              </MenuSelectItem>
            ))}
          </MenuSelect>
        ) : (
          <Text style={styles.noMatches} accessibilityLiveRegion="polite">
            {LL.DisplayCurrencyScreen.noMatches()}
          </Text>
        )}
      </ScrollView>
    </Screen>
  )
}

export const wordMatchesCurrency = (searchWord: string, currency: Currency): boolean => {
  const matchForName = currency.name.toLowerCase().includes(searchWord.toLowerCase())
  const matchForId = currency.id.toLowerCase().includes(searchWord.toLowerCase())

  return matchForName || matchForId
}

export const getMatchingCurrencies = (
  searchText: string,
  currencies: readonly Currency[],
) => {
  const searchWordArray = searchText.split(" ").filter((text) => text.trim().length > 0)

  return currencies.filter((currency) =>
    searchWordArray.some((word) => wordMatchesCurrency(word, currency)),
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    errorContainer: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: sg.color.page,
    },
    errorText: {
      color: sg.color.text,
    },
    searchField: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.headerButton,
      backgroundColor: sg.nameCard.field.fill,
      borderRadius: sg.list.surface.radius,
      marginHorizontal: sg.space.page,
      marginTop: sg.space.sm,
    },
    searchInput: {
      flex: 1,
      minHeight: sg.size.headerButton,
      paddingHorizontal: sg.space.xl,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      color: sg.color.text,
    },
    clearButton: {
      minWidth: sg.size.headerButton,
      minHeight: sg.size.headerButton,
      alignItems: "center",
      justifyContent: "center",
    },
    list: {
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.page,
    },
    noMatches: {
      marginVertical: sg.space.page,
      color: sg.color.textMuted,
      fontFamily: sg.font.medium,
      fontSize: sg.type.label.size,
    },
  }
})
