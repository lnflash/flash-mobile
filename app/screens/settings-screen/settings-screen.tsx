import * as React from "react"
import { gql } from "@apollo/client"
import { makeStyles } from "@rneui/themed"
import { AccountLevel, useLevel } from "@app/graphql/level-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { Screen } from "../../components/screen"
import { VersionComponent } from "../../components/version"
import { AccountLNAddress } from "./settings/account-ln-address"
import { BankAccountsSetting } from "./settings/bank-accounts"
import { AccountLevelSetting } from "./settings/account-level"
import { AccountStaticQR } from "./settings/account-static-qr"
import { TxLimits } from "./settings/account-tx-limits"
import { PhoneSetting } from "./account/settings/phone"
import { AccountPOS } from "./settings/account-pos"
import { AccountFlashcard } from "./settings/account-flashcard"
import { AccountCardOrder } from "./settings/account-card-order"
import { DefaultWallet } from "./settings/account-default-wallet"
import { LanguageSetting } from "./settings/preferences-language"
import { CurrencySetting } from "./settings/preferences-currency"
import { ThemeSetting } from "./settings/preferences-theme"
import { OnDeviceSecuritySetting } from "./settings/sp-security"
import { NeedHelpSetting } from "./settings/community-need-help"
import { NotificationSetting } from "./settings/sp-notifications"
import { NostrSecret } from "./settings/nostr-secret"
import { BackupWallet } from "./settings/backup-wallet"
import { ImportWallet } from "./settings/import-wallet"
import { AdvancedModeToggle } from "./settings/advanced-mode-toggle"
import { ExportCsvSetting } from "./settings/advanced-export-csv"
import { GenerateReportsSetting, SettingsReportSheet } from "./settings/generate-reports"
import { ExportSparkLogsSetting } from "./settings/export-spark-logs"
import { SettingsGroup } from "./group"
import { EmailSetting } from "./account/settings/email"
// import { TotpSetting } from "./totp"

gql`
  query settingsScreen {
    me {
      id
      phone
      username
      language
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
      totpEnabled
      email {
        address
        verified
      }
    }
  }
`

export const SettingsScreen: React.FC = () => {
  const styles = useStyles()
  const sg = useStyleGuide()
  const { LL } = useI18nContext()
  const { currentLevel, isAtLeastLevelOne } = useLevel()

  const canGenerateReports =
    currentLevel === AccountLevel.Two || currentLevel === AccountLevel.Three

  const [reportOpen, setReportOpen] = React.useState(false)
  React.useEffect(() => {
    if (!canGenerateReports) setReportOpen(false)
  }, [canGenerateReports])

  return (
    <>
      <Screen
        preset="scroll"
        keyboardShouldPersistTaps="handled"
        style={styles.outer}
        backgroundColor={sg.color.page}
      >
        <SettingsGroup name={LL.HomeScreen.wallet()}>
          <AccountLevelSetting />
          <BackupWallet />
          <OnDeviceSecuritySetting />
          <AccountFlashcard />
          <AccountCardOrder />
        </SettingsGroup>

        <SettingsGroup name={LL.common.preferences()}>
          <CurrencySetting />
          <ThemeSetting />
          <LanguageSetting />
          <NotificationSetting />
          <NostrSecret />
        </SettingsGroup>

        <SettingsGroup name={LL.SettingsScreen.paymentsHeading()}>
          <BankAccountsSetting />
          <TxLimits />
          <AccountLNAddress />
          <AccountPOS />
          <AccountStaticQR />
          {canGenerateReports && (
            <GenerateReportsSetting onPress={() => setReportOpen(true)} />
          )}
        </SettingsGroup>

        {isAtLeastLevelOne && (
          <SettingsGroup name={LL.AccountScreen.loginMethods()} collapsible>
            <EmailSetting />
            <PhoneSetting />
          </SettingsGroup>
        )}

        <SettingsGroup name={LL.common.advanced()} collapsible>
          <AdvancedModeToggle />
          <DefaultWallet />
          <ImportWallet />
          <ExportCsvSetting />
          <ExportSparkLogsSetting />
        </SettingsGroup>

        <NeedHelpSetting />

        <VersionComponent />
      </Screen>
      {canGenerateReports && reportOpen && (
        <SettingsReportSheet close={() => setReportOpen(false)} />
      )}
    </>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    outer: {
      paddingTop: sg.space.xl,
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.page,
      rowGap: sg.space.page,
      flexGrow: 1,
    },
  }
})
