import { useI18nContext } from "@app/i18n/i18n-react"
import { SearchBar } from "@rneui/themed"
import { Event, nip05, nip19 } from "nostr-tools"
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react"
import { useChatContext } from "./chatContext"
import { fetchNostrUsers, getGroupId } from "@app/utils/nostr"
import { useStyles } from "./style"
import { useAppConfig } from "@app/hooks"
import { testProps } from "@app/utils/testProps"
import Icon from "react-native-vector-icons/Ionicons"
import { Pressable } from "react-native"
import { SubCloser } from "nostr-tools/abstract-pool"

interface UserSearchBarProps {
  setSearchedUsers: (q: Chat[]) => void
  /** Told when the field gains or loses focus. */
  onFocusChange?: (focused: boolean) => void
  /** Told what is typed, as typed. */
  onTextChange?: (text: string) => void
  /** Told where the lookup for the typed text stands. */
  onSearchStateChange?: (state: UserSearchState) => void
  placeholder?: string
}

/** "none": the lookup finished and found nobody. */
export type UserSearchState = "idle" | "searching" | "found" | "none"

const ALIAS_PATTERN = /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,6}$/
/** How long typing must pause before a lookup goes to the network. */
const SEARCH_DELAY_MS = 350

export type UserSearchBarHandle = {
  focus: () => void
  clear: () => void
  /** Puts the text in the field and looks it up, as if it had been typed. */
  search: (text: string) => void
}

export const UserSearchBar = forwardRef<UserSearchBarHandle, UserSearchBarProps>(
  function UserSearchBar(
    { setSearchedUsers, onFocusChange, onTextChange, onSearchStateChange, placeholder },
    ref,
  ) {
    const [searchText, setSearchText] = useState("")
    const inputRef = useRef<{ focus: () => void; blur: () => void } | null>(null)
    const { addEventToProfiles, profileMap, userPublicKey } = useChatContext()
    const [refreshing, setRefreshing] = useState(false)
    const styles = useStyles()
    const { appConfig } = useAppConfig()

    // Every keystroke starts a newer search; an older one's answer is dropped.
    const searchRun = useRef(0)
    const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    const report = (state: UserSearchState) => {
      setRefreshing(state === "searching")
      onSearchStateChange?.(state)
    }

    const reset = () => {
      searchRun.current += 1
      if (searchTimer.current) clearTimeout(searchTimer.current)
      setSearchText("")
      onTextChange?.("")
      setSearchedUsers([])
      report("idle")
    }

    useEffect(
      () => () => {
        searchRun.current += 1
        if (searchTimer.current) clearTimeout(searchTimer.current)
      },
      [],
    )

    useImperativeHandle(ref, () => ({
      focus: () => inputRef.current?.focus(),
      clear: () => {
        reset()
        inputRef.current?.blur()
      },
      search: (text: string) => updateSearchResults(text),
    }))

    const { LL } = useI18nContext()

    const groupIdWith = (pubkey: string) =>
      getGroupId([pubkey, userPublicKey].filter((p): p is string => Boolean(p)))

    const showProfileOf = (run: number) => (event: Event, closer: SubCloser) => {
      closer.close()
      if (run !== searchRun.current) return
      addEventToProfiles(event)
      try {
        const nostrProfile = JSON.parse(event.content)
        setSearchedUsers([
          { ...nostrProfile, id: event.pubkey, groupId: groupIdWith(event.pubkey) },
        ])
      } catch {
        // A profile that is not JSON: the bare result already shown stays.
      }
    }

    /** Looks one person up by npub or by name@domain. True when found. */
    const findUser = async (text: string, run: number): Promise<boolean> => {
      if (text.startsWith("npub1")) {
        let hexPubkey: string
        try {
          hexPubkey = nip19.decode(text).data as string
        } catch {
          return false
        }
        if (run !== searchRun.current) return true
        setSearchedUsers([{ id: hexPubkey, groupId: groupIdWith(hexPubkey) }])
        fetchNostrUsers([hexPubkey], showProfileOf(run))
        return true
      }
      const alias = (
        text.includes("@") ? text : `${text}@${appConfig.galoyInstance.lnAddressHostname}`
      ).toLocaleLowerCase()
      if (!ALIAS_PATTERN.test(alias)) return false
      const nostrUser = await nip05.queryProfile(alias).catch(() => null)
      if (run !== searchRun.current) return true
      if (!nostrUser) return false
      const nostrProfile = profileMap?.get(nostrUser.pubkey)
      setSearchedUsers([
        {
          id: nostrUser.pubkey,
          username: alias,
          ...nostrProfile,
          groupId: groupIdWith(nostrUser.pubkey),
        },
      ])
      if (!nostrProfile) fetchNostrUsers([nostrUser.pubkey], showProfileOf(run))
      return true
    }

    const updateSearchResults = (newSearchText: string) => {
      if (newSearchText === "") {
        reset()
        return
      }
      searchRun.current += 1
      const run = searchRun.current
      if (searchTimer.current) clearTimeout(searchTimer.current)
      setSearchText(newSearchText)
      onTextChange?.(newSearchText)
      setSearchedUsers([])
      report("searching")
      // Wait for a pause in typing before asking the network.
      searchTimer.current = setTimeout(async () => {
        const found = await findUser(newSearchText.trim(), run).catch(() => false)
        if (run === searchRun.current) report(found ? "found" : "none")
      }, SEARCH_DELAY_MS)
    }

    return userPublicKey ? (
      <SearchBar
        {...testProps(LL.common.chatSearch())}
        ref={inputRef as never}
        placeholder={placeholder ?? LL.common.chatSearch()}
        onFocus={() => onFocusChange?.(true)}
        onBlur={() => onFocusChange?.(false)}
        value={searchText}
        onChangeText={updateSearchResults}
        platform="default"
        round
        showLoading={refreshing && Boolean(searchText)}
        containerStyle={styles.searchBarContainer}
        inputContainerStyle={styles.searchBarInputContainerStyle}
        inputStyle={styles.searchBarText}
        rightIconContainerStyle={styles.searchBarRightIconStyle}
        searchIcon={<Icon name="search" size={24} color={styles.icon.color} />}
        // The bar tracks emptiness from typing only, so after a clear from
        // outside it would keep its X; show it only while there is text.
        clearIcon={
          searchText ? (
            <Pressable
              onPress={reset}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={LL.common.close()}
            >
              <Icon name="close" size={24} color={styles.icon.color} />
            </Pressable>
          ) : (
            <></>
          )
        }
      />
    ) : null
  },
)
