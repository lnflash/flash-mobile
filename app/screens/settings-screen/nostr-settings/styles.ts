import { styleGuideFor } from "@app/rne-theme/style-guide"
import { makeStyles } from "@rneui/themed"

export const useStyles = makeStyles(({ colors, mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      backgroundColor: g.color.page,
      flex: 1,
      padding: 16,
    },
    profileHeader: {
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: 20,
      marginBottom: 10,
    },
    profileIcon: {
      marginRight: 16,
    },
    profileInfo: {
      flex: 1,
    },
    menuContainer: {
      marginBottom: 10,
    },
    menuItem: {
      minHeight: g.size.rowHeight,
      paddingHorizontal: g.space.xl,
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: g.space.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    advancedContainer: {
      backgroundColor: colors.white,
      borderRadius: 8,
      marginBottom: 16,
      overflow: "hidden",
    },
    advancedMenuItem: {
      minHeight: g.size.rowHeight,
      flexDirection: "row",
      alignItems: "center",
      paddingVertical: g.space.sm,
      paddingHorizontal: g.space.xl,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
    },
    menuIconContainer: {
      width: 40,
      height: 40,
      justifyContent: "center",
      alignItems: "center",
      marginRight: 16,
    },
    menuText: {
      fontFamily: g.font.regular,
      flex: 1,
      fontSize: 16,
      color: g.color.text,
    },
    menuSubtext: {
      fontFamily: g.font.regular,
      fontSize: 12,
      color: g.color.textMuted,
    },
    nostrLearnCard: {
      backgroundColor:
        mode === "dark"
          ? `${colors.primary}25` // 15% opacity in dark mode
          : `${colors.primary}15`, // 10% opacity in light mode
    },
    nostrLearnIcon: {
      color: colors.primary,
    },
    profileCopyButton: {
      flexDirection: "row",
      alignItems: "center",
    },
    profileText: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      marginRight: 8,
    },
    profileCopyIcon: {
      color: colors.grey3,
    },
    generateButton: {
      backgroundColor: colors.grey5 + "40",
    },
    modalContainer: {
      backgroundColor: mode === "dark" ? "black" : "white",
      borderRadius: 12,
      padding: 20,
      maxHeight: "80%",
    },
    keyContainer: {
      minHeight: g.size.headerButton,
      borderColor: g.nameCard.field.idleBorder,
      borderRadius: g.space.lg,
      borderWidth: g.nameCard.field.border,
      paddingHorizontal: g.space.lg,
      backgroundColor: g.nameCard.field.fill,
    },
    modalButton: {
      minHeight: g.size.headerButton,
      backgroundColor: colors.grey5 + "40",
    },
    modalButtonCancel: {
      backgroundColor: colors.grey5 + "60",
    },
    modalButtonsRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      columnGap: 10,
      marginTop: 20,
    },
    modalButtonText: {
      fontSize: 14,
      fontWeight: "500",
    },
    modalTitle: {
      color: g.color.text,
      fontFamily: g.font.semibold,
      fontSize: 18,
      fontWeight: "600",
      marginBottom: 16,
      textAlign: "center",
    },
  }
})
