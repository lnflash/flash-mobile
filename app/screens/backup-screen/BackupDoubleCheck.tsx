import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import React from "react"
import { StyleSheet } from "react-native"
import styled from "styled-components/native"
import { useI18nContext } from "@app/i18n/i18n-react"
import { StackScreenProps } from "@react-navigation/stack"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Text } from "@rneui/themed"

// components
import { PrimaryBtn } from "@app/components/buttons"

type Props = StackScreenProps<RootStackParamList, "BackupDoubleCheck">

const BackupDoubleCheck: React.FC<Props> = ({ navigation }) => {
  const bottom = useSafeAreaInsets().bottom
  const guide = useStyleGuide()
  const { LL } = useI18nContext()

  const onContinue = () => {
    navigation.navigate("BackupVerify")
  }

  return (
    <Wrapper style={{ backgroundColor: guide.color.page }}>
      <WalletSection>
        <Container>
          <Text type="h01" bold style={centered.text}>
            {LL.BackupDoubleCheck.title()}
          </Text>
          <Text type="p1" color={guide.color.textMuted} style={centered.text}>
            {LL.BackupDoubleCheck.description1()}
          </Text>
          <Text type="h01" bold style={centered.text}>
            {LL.BackupDoubleCheck.description2()}
          </Text>
        </Container>
      </WalletSection>
      <PrimaryBtn
        label={LL.BackupDoubleCheck.continue()}
        onPress={onContinue}
        btnStyle={{ marginBottom: bottom || 10 }}
      />
    </Wrapper>
  )
}

export default BackupDoubleCheck

const Wrapper = styled.View`
  flex: 1;
  justify-content: space-between;
  padding-horizontal: 20px;
`

const Container = styled.View`
  row-gap: 10px;
`

const centered = StyleSheet.create({
  text: { textAlign: "center" },
})
