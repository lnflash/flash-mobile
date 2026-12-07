import { useState } from "react"

import { SetLightningAddressModal } from "@app/components/set-lightning-address-modal"
import { useSettingsScreenQuery } from "@app/graphql/generated"
import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { toastShow } from "@app/utils/toast"
import Clipboard from "@react-native-clipboard/clipboard"

import { SettingsRow } from "../row"

export const AccountLNAddress: React.FC = () => {
  const { appConfig } = useAppConfig()
  const hostName = appConfig.galoyInstance.lnAddressHostname

  // The editor opens the signer when mounted. Wait for the user to ask to set a username.
  const [isModalShown, setModalShown] = useState<boolean>()
  const toggleModalVisibility = () => setModalShown((x) => !x)

  const { data, loading } = useSettingsScreenQuery()

  const { LL } = useI18nContext()

  const hasUsername = Boolean(data?.me?.username)
  const lnAddress = `${data?.me?.username}@${hostName}`

  return (
    <>
      <SettingsRow
        loading={loading}
        title={
          hasUsername
            ? LL.GaloyAddressScreen.yourLightningAddress()
            : LL.SettingsScreen.setYourLightningAddress()
        }
        subtitle={hasUsername ? lnAddress : undefined}
        subtitleShorter={(data?.me?.username || "").length > 22}
        leftIcon="at"
        rightIcon={hasUsername ? "copy" : undefined}
        action={() => {
          if (hasUsername) {
            Clipboard.setString(lnAddress)
            toastShow({
              type: "success",
              message: (translations) =>
                translations.GaloyAddressScreen.copiedLightningAddressToClipboard(),
              currentTranslation: LL,
            })
          } else {
            toggleModalVisibility()
          }
        }}
      />
      {isModalShown !== undefined && (
        <SetLightningAddressModal
          isVisible={isModalShown}
          toggleModal={toggleModalVisibility}
        />
      )}
    </>
  )
}
