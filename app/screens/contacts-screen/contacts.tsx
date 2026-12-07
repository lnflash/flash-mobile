import { StackNavigationProp } from "@react-navigation/stack"
import { SearchBar } from "@rneui/base"
import { ListItem, makeStyles } from "@rneui/themed"
import * as React from "react"
import { useCallback, useMemo, useState } from "react"
import { ActivityIndicator, StyleSheet, Text, View } from "react-native"
import { FlatList } from "react-native-gesture-handler"
import Icon from "react-native-vector-icons/Ionicons"

import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { Screen } from "../../components/screen"
import { ContactStackParamList } from "../../navigation/stack-param-lists"
import { testProps } from "../../utils/testProps"
import { toastShow } from "../../utils/toast"

import { gql } from "@apollo/client"
import { useContactsQuery } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"

gql`
  query contacts {
    me {
      id
      contacts {
        id
        username
        alias
        transactionsCount
      }
    }
  }
`

export const ContactsScreen: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()

  const navigation =
    useNavigation<StackNavigationProp<ContactStackParamList, "contactList">>()

  const isAuthed = useIsAuthed()

  const [matchingContacts, setMatchingContacts] = useState<Contact[]>([])
  const [searchText, setSearchText] = useState("")
  const { LL } = useI18nContext()
  const { loading, data, error } = useContactsQuery({
    skip: !isAuthed,
    fetchPolicy: "cache-and-network",
  })

  if (error) {
    toastShow({ message: error.message })
  }

  const contacts: Contact[] = useMemo(() => {
    return data?.me?.contacts.slice() ?? []
  }, [data])

  const reset = useCallback(() => {
    setSearchText("")
    setMatchingContacts(contacts)
  }, [contacts])

  React.useEffect(() => {
    setMatchingContacts(contacts)
  }, [contacts])

  // This implementation of search will cause a match if any word in the search text
  // matches the contacts name or prettyName.
  const updateMatchingContacts = useCallback(
    (newSearchText: string) => {
      setSearchText(newSearchText)
      if (newSearchText.length > 0) {
        const searchWordArray = newSearchText
          .split(" ")
          .filter((text) => text.trim().length > 0)
        const matchingContacts = contacts.filter((contact) =>
          searchWordArray.some((word) => wordMatchesContact(word, contact)),
        )
        setMatchingContacts(matchingContacts)
      } else {
        setMatchingContacts(contacts)
      }
    },
    [contacts],
  )

  const wordMatchesContact = (searchWord: string, contact: Contact): boolean => {
    let contactPrettyNameMatchesSearchWord: boolean

    const contactNameMatchesSearchWord = contact.username
      .toLowerCase()
      .includes(searchWord.toLowerCase())

    if (contact.alias) {
      contactPrettyNameMatchesSearchWord = contact.alias
        .toLowerCase()
        .includes(searchWord.toLowerCase())
    } else {
      contactPrettyNameMatchesSearchWord = false
    }

    return contactNameMatchesSearchWord || contactPrettyNameMatchesSearchWord
  }

  let SearchBarContent: React.ReactNode
  let ListEmptyContent: React.ReactNode

  if (contacts.length > 0) {
    SearchBarContent = (
      <SearchBar
        {...testProps(LL.common.search())}
        placeholder={LL.common.search()}
        value={searchText}
        onChangeText={updateMatchingContacts}
        platform="default"
        round
        showLoading={false}
        containerStyle={styles.searchBarContainer}
        inputContainerStyle={styles.searchBarInputContainerStyle}
        inputStyle={styles.searchBarText}
        rightIconContainerStyle={styles.searchBarRightIconStyle}
        placeholderTextColor={sg.color.textMuted}
        searchIcon={
          <Icon
            name="search"
            size={sg.size.icon.header}
            color={styles.icon.color}
            importantForAccessibility="no"
          />
        }
        clearIcon={
          <Icon
            name="close"
            size={sg.size.icon.header}
            onPress={reset}
            color={styles.icon.color}
            style={styles.clearIcon}
            accessibilityRole="button"
            accessibilityLabel={LL.FlashcardV2.pinPadClear()}
          />
        }
      />
    )
  } else {
    SearchBarContent = <></>
  }

  if (contacts.length > 0) {
    ListEmptyContent = (
      <View style={styles.emptyListNoMatching}>
        <Text style={styles.emptyListTitle}>
          {LL.ContactsScreen.noMatchingContacts()}
        </Text>
      </View>
    )
  } else if (loading) {
    ListEmptyContent = (
      <View style={styles.activityIndicatorContainer}>
        <ActivityIndicator size="large" color={sg.color.textMuted} />
      </View>
    )
  } else {
    ListEmptyContent = (
      <View style={styles.emptyListNoContacts}>
        <Text
          {...testProps(LL.ContactsScreen.noContactsTitle())}
          style={styles.emptyListTitle}
        >
          {LL.ContactsScreen.noContactsTitle()}
        </Text>
        <Text style={styles.emptyListText}>{LL.ContactsScreen.noContactsYet()}</Text>
      </View>
    )
  }

  return (
    <Screen backgroundColor={sg.color.page}>
      {SearchBarContent}
      <View style={styles.listSurface}>
        <Surface look={sg.list.surface} style={StyleSheet.absoluteFill} />
        <FlatList
          style={styles.listViewport}
          contentContainerStyle={styles.listContainer}
          data={matchingContacts}
          ListEmptyComponent={ListEmptyContent}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          renderItem={({ item }) => (
            <ListItem
              key={item.username}
              style={styles.item}
              containerStyle={styles.itemContainer}
              accessibilityRole="button"
              onPress={() => navigation.navigate("contactDetail", { contact: item })}
            >
              <View style={styles.avatar}>
                <Icon
                  name={"person-outline"}
                  size={sg.size.icon.row}
                  color={sg.row.glyph.color}
                />
              </View>
              <ListItem.Content>
                <ListItem.Title style={styles.itemText} numberOfLines={1}>
                  {item.alias}
                </ListItem.Title>
              </ListItem.Content>
              <Icon
                name="chevron-forward"
                size={sg.size.icon.row}
                color={sg.color.textMuted}
                importantForAccessibility="no"
              />
            </ListItem>
          )}
          keyExtractor={(item) => item.username}
        />
      </View>
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    activityIndicatorContainer: {
      alignItems: "center",
      flex: 1,
      justifyContent: "center",
      paddingVertical: sg.space.page,
    },

    emptyListNoContacts: {
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page,
      gap: sg.space.sm,
    },

    emptyListNoMatching: {
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page,
    },

    emptyListText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      textAlign: "center",
    },

    emptyListTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.button.size,
      textAlign: "center",
    },

    listSurface: {
      flexShrink: 1,
      marginHorizontal: sg.space.page,
      marginBottom: sg.space.page,
    },

    listViewport: {
      borderRadius: sg.list.surface.radius,
      overflow: "hidden",
    },

    item: {
      marginHorizontal: 0,
    },

    itemContainer: {
      backgroundColor: "transparent",
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.sm,
      gap: sg.space.lg,
    },

    avatar: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
    },

    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: sg.color.divider,
      marginLeft: sg.space.xl + sg.size.rowAvatar + sg.space.lg,
    },

    listContainer: { flexGrow: 1, paddingVertical: sg.space.sm },

    searchBarContainer: {
      backgroundColor: sg.color.page,
      borderBottomColor: sg.color.page,
      borderTopColor: sg.color.page,
      marginHorizontal: sg.space.page - sg.space.sm,
      marginVertical: sg.space.sm,
    },

    searchBarInputContainerStyle: {
      backgroundColor: sg.nameCard.pill.normal.fill,
      minHeight: sg.size.headerButton,
    },

    searchBarRightIconStyle: {
      padding: 0,
    },

    clearIcon: {
      padding: sg.space.lg,
    },

    searchBarText: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      textDecorationLine: "none",
    },

    itemText: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },

    icon: {
      color: sg.headerIcon.color,
    },
  }
})
