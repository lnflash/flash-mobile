import { makeStyles } from "@rneui/themed"

import { styleGuideFor } from "@app/rne-theme/style-guide"

/** The chat screens' shared styles, drawn from the style guide in both modes. */
export const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)

  return {
    flex: {
      flex: 1,
    },

    screen: {
      flex: 1,
      backgroundColor: sg.color.page,
    },

    activityIndicatorContainer: {
      alignItems: "center",
      flex: 1,
      justifyContent: "center",
    },

    usernameContainer: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: sg.space.xs,
      marginHorizontal: sg.space.page,
      marginTop: sg.space.lg,
      marginBottom: sg.space.sm,
    },

    usernameText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
    },

    usernameName: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
    },

    /** The list card: a quiet Surface that holds neutral rows. */
    listCard: {
      flex: 1,
      marginHorizontal: sg.space.page,
      marginTop: sg.space.sm,
      marginBottom: sg.space.sm,
    },

    listCardContent: {
      flex: 1,
      paddingVertical: sg.space.tight,
    },

    listContainer: {
      flexGrow: 1,
    },

    separator: {
      height: 1,
      marginHorizontal: sg.space.lg,
      backgroundColor: sg.color.divider,
    },

    emptyStateContainer: {
      paddingHorizontal: sg.space.page,
      paddingTop: sg.space.xl,
    },

    emptyCardContent: {
      minHeight: 176,
      alignItems: "center",
      justifyContent: "center",
      gap: sg.space.sm,
      paddingHorizontal: sg.space.xl,
      paddingVertical: sg.space.xxl,
    },

    emptyListTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      textAlign: "center",
    },

    emptyListText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight + sg.space.xs,
      textAlign: "center",
    },

    loadingText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      lineHeight: sg.type.caption.lineHeight + sg.space.xs,
      textAlign: "center",
      margin: sg.space.md,
    },

    item: {},

    /** A neutral row: no fill, no shadow, a 56-point floor. */
    itemContainer: {
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
      backgroundColor: "transparent",
      borderRadius: 0,
    },

    itemDivider: {
      borderTopWidth: 1,
      borderTopColor: sg.color.divider,
    },

    pressed: {
      opacity: 0.85,
    },

    historyRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },

    avatarRow: {
      flexDirection: "row",
      gap: sg.space.xs,
    },

    historyText: {
      flex: 1,
      minWidth: 0,
      gap: sg.space.xs,
    },

    listItemHeader: {
      flexDirection: "row",
      alignItems: "flex-start",
      gap: sg.space.sm,
    },

    nameColumn: {
      flex: 1,
      minWidth: 0,
    },

    nameRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.tight,
    },

    /** Names lead the row: they shrink and wrap before the date gives way. */
    itemText: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      flexShrink: 1,
    },

    selfNoteText: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
    },

    messageText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
    },

    /** The date and other metadata stay quiet, with equal-width figures. */
    timestamp: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      flexShrink: 0,
      marginLeft: sg.space.sm,
      fontVariant: ["tabular-nums"],
    },

    unreadIndicator: {
      width: sg.space.sm,
      height: sg.space.sm,
      borderRadius: sg.space.xs,
      backgroundColor: sg.color.text,
      marginTop: sg.space.tight,
    },

    profilePicture: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
    },

    requestAvatar: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
      alignItems: "center",
      justifyContent: "center",
    },

    requestAvatarIcon: {
      color: sg.color.textMuted,
    },

    requestsRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },

    requestsCount: {
      color: sg.color.textMuted,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },

    selfNotePicture: {
      width: sg.size.rowAvatar,
      height: sg.size.rowAvatar,
      borderRadius: sg.size.rowAvatar / 2,
      backgroundColor: sg.row.avatarFill,
    },

    communityPicture: {
      width: sg.size.rowAvatar + sg.space.sm,
      height: sg.size.rowAvatar + sg.space.sm,
      borderRadius: (sg.size.rowAvatar + sg.space.sm) / 2,
      backgroundColor: sg.row.avatarFill,
    },

    groupCard: {
      marginHorizontal: sg.space.page,
      marginTop: sg.space.sm,
    },

    groupCardContent: {
      paddingVertical: sg.space.tight,
    },

    groupRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.md,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },

    groupText: {
      flex: 1,
      minWidth: 0,
    },

    groupName: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
    },

    groupMeta: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      marginTop: sg.space.xs,
    },

    verifiedIcon: {
      marginLeft: sg.space.tight,
      color: sg.color.textMuted,
    },

    groupsHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      minHeight: sg.size.listHeaderHeight,
      marginHorizontal: sg.space.page,
      marginTop: sg.space.sm,
      marginBottom: sg.space.xs,
    },

    groupsHeaderText: {
      color: sg.color.textMuted,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
      letterSpacing: 0.8,
      textTransform: "uppercase",
    },

    groupsHeaderAdd: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: sg.space.xs,
      minHeight: sg.size.tabItemHeight,
      minWidth: sg.size.tabItemHeight,
    },

    groupsHeaderAddText: {
      color: sg.color.accentText,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
    },

    searchBarContainer: {
      backgroundColor: sg.color.page,
      borderBottomColor: "transparent",
      borderTopColor: "transparent",
      marginHorizontal: sg.space.page,
      marginVertical: sg.space.sm,
      paddingHorizontal: 0,
      paddingVertical: 0,
    },

    searchBarInputContainerStyle: {
      backgroundColor: sg.row.avatarFill,
      borderColor: "transparent",
      borderBottomWidth: 0,
      borderRadius: sg.size.tabItemHeight / 2,
      minHeight: sg.size.tabItemHeight,
      paddingHorizontal: sg.space.md,
    },

    searchBarRightIconStyle: {
      padding: sg.space.xs,
    },

    searchBarText: {
      color: sg.color.text,
      fontFamily: sg.font.regular,
      fontSize: sg.type.label.size,
      textDecorationLine: "none",
    },

    searchClearButton: {
      width: sg.size.tabItemHeight,
      height: sg.size.tabItemHeight,
      alignItems: "center",
      justifyContent: "center",
    },

    icon: {
      color: sg.color.textMuted,
    },

    searchRow: {
      flexDirection: "row",
      alignItems: "center",
      minHeight: sg.size.rowHeight,
      paddingLeft: sg.space.lg,
      paddingRight: sg.space.xs,
    },

    searchRowMain: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      paddingVertical: sg.space.md,
    },

    searchRowText: {
      flex: 1,
      minWidth: 0,
    },

    searchAction: {
      width: sg.size.tabItemHeight,
      height: sg.size.tabItemHeight,
      alignItems: "center",
      justifyContent: "center",
    },

    avatarContainer: {
      position: "relative",
    },

    featuredRow: {
      borderLeftWidth: 3,
      borderLeftColor: sg.color.text,
    },

    featuredBadge: {
      position: "absolute",
      right: -2,
      bottom: -2,
      width: sg.size.rowBadge,
      height: sg.size.rowBadge,
      borderRadius: sg.size.rowBadge / 2,
      borderWidth: 2,
      borderColor: sg.row.badgeRing,
      backgroundColor: sg.row.outBadge,
      alignItems: "center",
      justifyContent: "center",
    },

    featuredTitle: {
      fontFamily: sg.font.semibold,
    },

    contactRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: sg.space.lg,
      minHeight: sg.size.rowHeight,
      paddingHorizontal: sg.space.lg,
      paddingVertical: sg.space.md,
    },

    contactSelfRow: {
      backgroundColor: sg.row.avatarFill,
    },

    contactText: {
      flex: 1,
      minWidth: 0,
    },

    contactName: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
      flexShrink: 1,
    },

    contactMeta: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.caption.size,
      lineHeight: sg.type.caption.lineHeight,
      marginTop: sg.space.xs,
    },

    contactSelfBadge: {
      backgroundColor: sg.row.avatarFill,
      borderRadius: sg.space.xs,
      paddingHorizontal: sg.space.tight,
      paddingVertical: 1,
      marginLeft: sg.space.sm,
    },

    contactSelfText: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.caption.size,
    },
  }
})
