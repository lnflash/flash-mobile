import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import React from "react"
import { View } from "react-native"

import { gql } from "@apollo/client"
import { Screen } from "@app/components/screen"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import {
  getLightningAddress,
  getPosUrl,
  getPrintableQrCodeUrl,
} from "@app/utils/pay-links"
import { makeStyles, Text } from "@rneui/themed"

import { useAddressScreenQuery } from "../../graphql/generated"
import AddressComponent from "./address-component"
import { AddressExplainerModal } from "./address-explainer-modal"
import { PayCodeExplainerModal } from "./paycode-explainer-modal"
import { PosExplainerModal } from "./pos-explainer-modal"

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      paddingHorizontal: g.space.page,
      padding: 20,
    },
    addressInfoContainer: {
      flexDirection: "column",
      justifyContent: "space-between",
      alignItems: "center",
      marginTop: 32,
      rowGap: 60,
    },
    buttonContainerStyle: {
      marginTop: 20,
    },
  }
})

gql`
  query addressScreen {
    me {
      id
      username
    }
  }
`

export const GaloyAddressScreen = () => {
  const { LL } = useI18nContext()
  const isAuthed = useIsAuthed()
  const styles = useStyles()
  const { data } = useAddressScreenQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })

  const { appConfig } = useAppConfig()
  const { name: bankName } = appConfig.galoyInstance

  const [explainerModalVisible, setExplainerModalVisible] = React.useState(false)
  const [isPosExplainerModalOpen, setIsPosExplainerModalOpen] = React.useState(false)
  const [isPaycodeExplainerModalOpen, setIsPaycodeExplainerModalOpen] =
    React.useState(false)

  const username = data?.me?.username || ""

  const lightningAddress = getLightningAddress(
    appConfig.galoyInstance.lnAddressHostname,
    username,
  )
  const posUrl = getPosUrl(appConfig.galoyInstance.posUrl, username)
  const payCodeUrl = getPrintableQrCodeUrl(appConfig.galoyInstance.posUrl, username)

  const togglePosExplainerModal = () => {
    setIsPosExplainerModalOpen(!isPosExplainerModalOpen)
  }

  const togglePaycodeExplainerModal = () => {
    setIsPaycodeExplainerModalOpen(!isPaycodeExplainerModalOpen)
  }

  const toggleExplainerModal = () => {
    setExplainerModalVisible(!explainerModalVisible)
  }

  return (
    <Screen preset="scroll">
      <View style={styles.container}>
        {username && (
          <>
            <Text type={"h1"} bold>
              {LL.GaloyAddressScreen.title()}
            </Text>
            <WalletSection style={styles.addressInfoContainer}>
              <AddressComponent
                addressType={"lightning"}
                address={lightningAddress}
                title={LL.GaloyAddressScreen.yourAddress({ bankName })}
                onToggleDescription={toggleExplainerModal}
              />
              <AddressComponent
                addressType={"pos"}
                address={posUrl}
                title={LL.GaloyAddressScreen.yourCashRegister()}
                useGlobeIcon={true}
                onToggleDescription={togglePosExplainerModal}
              />
              <AddressComponent
                addressType={"paycode"}
                address={payCodeUrl}
                title={LL.GaloyAddressScreen.yourPaycode()}
                useGlobeIcon={true}
                onToggleDescription={togglePaycodeExplainerModal}
              />
            </WalletSection>
          </>
        )}
      </View>
      <AddressExplainerModal
        modalVisible={explainerModalVisible}
        toggleModal={toggleExplainerModal}
      />
      <PosExplainerModal
        modalVisible={isPosExplainerModalOpen}
        toggleModal={togglePosExplainerModal}
      />
      <PayCodeExplainerModal
        modalVisible={isPaycodeExplainerModalOpen}
        toggleModal={togglePaycodeExplainerModal}
      />
    </Screen>
  )
}
