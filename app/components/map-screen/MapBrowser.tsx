import React, { useCallback } from "react"
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  ActivityIndicator,
  StyleSheet,
} from "react-native"
import Ionicons from "react-native-vector-icons/Ionicons"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import type { Place, Source } from "./map-places"
import { useI18nContext } from "@app/i18n/i18n-react"

type Filter = Source | "all"

export interface MapBrowserProps {
  query: string
  onQuery: (s: string) => void
  filter: Filter
  onFilter: (f: Filter) => void
  list: boolean
  onList: () => void
  onRefresh: () => void
  busy: boolean
  failed: boolean
  places: Place[]
  onSelect: (p: Place) => void
}

const SOURCE_LABEL: Record<Source, string> = {
  flash: "Flash",
  blink: "Blink",
  btcmap: "BTC Map",
}

export default function MapBrowser(props: MapBrowserProps) {
  const {
    query,
    onQuery,
    filter,
    onFilter,
    list,
    onList,
    onRefresh,
    busy,
    failed,
    places,
    onSelect,
  } = props

  const { LL } = useI18nContext()
  const FILTERS: { key: Filter; label: string }[] = [
    { key: "all", label: LL.MapScreen.allPlaces() },
    { key: "flash", label: "Flash" },
    { key: "blink", label: "Blink" },
    { key: "btcmap", label: "BTC Map" },
  ]

  const sg = useStyleGuide()
  const styles = React.useMemo(() => makeStyles(sg), [sg])

  const renderItem = useCallback(
    ({ item }: { item: Place }) => {
      const secondary = item.address || SOURCE_LABEL[item.source]
      return (
        <Pressable
          testID={"place-" + item.key}
          accessibilityRole="button"
          accessibilityLabel={item.name + (secondary ? ", " + secondary : "")}
          onPress={() => onSelect(item)}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <View style={styles.rowBadge}>
            <Ionicons
              name={item.source === "btcmap" ? "logo-bitcoin" : "storefront-outline"}
              size={20}
              color={sg.color.accentText}
            />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {item.name}
            </Text>
            {secondary ? (
              <Text style={styles.rowSubtitle} numberOfLines={1}>
                {secondary}
              </Text>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={18} color={sg.color.textMuted} />
        </Pressable>
      )
    },
    [onSelect, styles, sg.color.textMuted],
  )

  const keyExtractor = useCallback((item: Place) => item.key, [])

  const showEmpty = !busy && !failed && places.length === 0

  return (
    <View style={[styles.container, list && styles.containerList]}>
      <View style={styles.header}>
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <Ionicons
              name="search"
              size={18}
              color={sg.color.textMuted}
              style={styles.searchIcon}
            />
            <TextInput
              testID="map-search"
              value={query}
              onChangeText={onQuery}
              placeholder={LL.MapScreen.merchantSearch()}
              placeholderTextColor={sg.color.textMuted}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              accessibilityLabel={LL.MapScreen.merchantSearch()}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => onQuery("")}
                accessibilityRole="button"
                accessibilityLabel={LL.common.close()}
                hitSlop={8}
                style={styles.clearBtn}
              >
                <Ionicons name="close-circle" size={18} color={sg.color.textMuted} />
              </Pressable>
            ) : null}
          </View>
          <Pressable
            testID="map-list-toggle"
            onPress={onList}
            accessibilityRole="button"
            accessibilityState={{ selected: list }}
            accessibilityLabel={list ? LL.MapScreen.mapView() : LL.MapScreen.listView()}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.iconBtnPressed]}
          >
            <Ionicons
              name={list ? "map-outline" : "list-outline"}
              size={22}
              color={sg.color.text}
            />
          </Pressable>
          <Pressable
            testID="map-refresh"
            onPress={onRefresh}
            accessibilityRole="button"
            accessibilityLabel={LL.MapScreen.refresh()}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.iconBtnPressed]}
          >
            <Ionicons name="refresh" size={22} color={sg.color.text} />
          </Pressable>
        </View>

        <View style={styles.filterStrip}>
          {FILTERS.map((f) => {
            const selected = filter === f.key
            return (
              <Pressable
                key={f.key}
                testID={"map-filter-" + f.key}
                onPress={() => onFilter(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={f.label}
                style={({ pressed }) => [
                  styles.chip,
                  selected && styles.chipSelected,
                  pressed && styles.chipPressed,
                ]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {f.label}
                </Text>
              </Pressable>
            )
          })}
        </View>

        {failed ? (
          <Text style={styles.failedText}>{LL.MapScreen.btcUnavailable()}</Text>
        ) : null}

        {busy ? (
          <View style={styles.busyRow}>
            <ActivityIndicator size="small" color={sg.color.textMuted} />
          </View>
        ) : null}
      </View>

      {list ? (
        <FlatList
          style={styles.list}
          contentContainerStyle={styles.listContent}
          data={places}
          keyExtractor={keyExtractor}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={12}
          ListEmptyComponent={
            showEmpty ? (
              <Text style={styles.emptyText}>{LL.MapScreen.noPlaces()}</Text>
            ) : null
          }
        />
      ) : null}
    </View>
  )
}

const makeStyles = (sg: ReturnType<typeof useStyleGuide>) =>
  StyleSheet.create({
    container: {
      backgroundColor: sg.color.page,
    },
    containerList: {
      flex: 1,
    },
    header: {
      paddingHorizontal: sg.space.page,
      paddingTop: 8,
      paddingBottom: 8,
      gap: 8,
    },
    searchRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    searchBox: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      minHeight: 44,
      paddingHorizontal: 10,
      borderRadius: 16,
      backgroundColor: sg.nameCard.field.fill,
      borderWidth: 1,
      borderColor: sg.nameCard.field.borderColor,
    },
    searchIcon: {
      marginRight: 6,
    },
    searchInput: {
      flex: 1,
      minHeight: 44,
      paddingVertical: 0,
      color: sg.color.text,
      fontSize: sg.type.rowTitle.size,
    },
    clearBtn: {
      padding: 4,
    },
    iconBtn: {
      minWidth: 44,
      minHeight: 44,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 16,
      backgroundColor: sg.nameCard.field.fill,
      borderWidth: 1,
      borderColor: sg.nameCard.field.borderColor,
    },
    iconBtnPressed: {
      opacity: 0.7,
    },
    filterStrip: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    chip: {
      minHeight: 44,
      paddingHorizontal: 14,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 22,
      backgroundColor: sg.nameCard.field.fill,
      borderWidth: 1,
      borderColor: sg.nameCard.field.borderColor,
    },
    chipSelected: {
      backgroundColor: sg.color.accent,
      borderColor: sg.color.accent,
    },
    chipPressed: {
      opacity: 0.8,
    },
    chipText: {
      fontSize: 14,
      color: sg.color.text,
    },
    chipTextSelected: {
      color: sg.color.accentOnFill,
      fontFamily: sg.font.semibold,
    },
    failedText: {
      fontSize: 13,
      color: sg.color.textMuted,
    },
    busyRow: {
      paddingVertical: 4,
      alignItems: "flex-start",
    },
    list: {
      flex: 1,
    },
    listContent: {
      paddingHorizontal: sg.space.page,
      paddingBottom: 16,
    },
    row: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: 56,
      paddingVertical: 10,
      paddingHorizontal: sg.space.page,
      borderRadius: 16,
      backgroundColor: sg.color.page,
      marginBottom: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: sg.nameCard.field.borderColor,
    },
    rowPressed: {
      opacity: 0.7,
    },
    rowBadge: {
      width: 40,
      height: 40,
      borderRadius: 14,
      backgroundColor: sg.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
      marginRight: sg.space.md,
    },
    rowText: {
      flex: 1,
      marginRight: 8,
    },
    rowTitle: {
      fontSize: sg.type.rowTitle.size,
      fontFamily: sg.font.semibold,
      color: sg.color.text,
    },
    rowSubtitle: {
      fontSize: 13,
      color: sg.color.textMuted,
      marginTop: 2,
    },
    emptyText: {
      fontSize: 14,
      color: sg.color.textMuted,
      textAlign: "center",
      paddingVertical: 24,
    },
  })
