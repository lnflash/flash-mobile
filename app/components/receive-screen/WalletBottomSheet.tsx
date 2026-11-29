import React, { useState } from "react"
import { StyleSheet, Modal } from "react-native"
import styled from "styled-components/native"
import { useTheme, Text, Icon } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { WalletCurrency } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useStyleGuide } from "@app/rne-theme/style-guide"

// assets
import Cash from "@app/assets/icons/cash.svg"
import Bitcoin from "@app/assets/icons/bitcoin.svg"

const icons: Record<string, any> = {
  USD: Cash,
  USDT: Cash,
  BTC: Bitcoin,
}

const wallets = [
  { title: "Cash", key: "USD" },
  { title: "Bitcoin", key: "BTC" },
]

type Props = {
  currency: WalletCurrency
  disabled: boolean
  onChange: (currency: WalletCurrency) => void
}

const WalletBottomSheet: React.FC<Props> = ({ currency, disabled, onChange }) => {
  const { LL } = useI18nContext()
  const { mode } = useTheme().theme
  const sg = useStyleGuide()

  const [modalVisible, setModalVisible] = useState(false)
  const bottom = useSafeAreaInsets().bottom

  const CurrencyIcon = icons[currency]

  const onChangeCurrency = (currency: string) => {
    onChange(currency as WalletCurrency)
    setModalVisible(false)
  }

  return (
    <>
      <Btn
        onPress={() => setModalVisible(true)}
        style={{
          flex: 1,
          minHeight: sg.size.rowHeight,
          borderColor: sg.color.divider,
          paddingHorizontal: sg.space.lg,
          paddingVertical: sg.space.sm,
        }}
        disabled={disabled}
      >
        <Row>
          <CurrencyIcon width={24} height={24} style={{ marginRight: sg.space.md }} />
          <Text
            type="bl"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              color: sg.color.text,
              fontFamily: sg.font.semibold,
              fontSize: sg.type.label.size,
            }}
          >
            {currency === "USD" || currency === "USDT" ? "Cash" : "Bitcoin"}
          </Text>
        </Row>
        <Icon
          name={modalVisible ? "chevron-up" : "chevron-down"}
          color={sg.color.textMuted}
          type="ionicon"
        />
      </Btn>
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <Backdrop onPress={() => setModalVisible(false)} activeOpacity={1} mode={mode}>
          <Container
            pb={bottom}
            style={{
              backgroundColor: sg.color.page,
              paddingTop: sg.space.xl,
              paddingHorizontal: sg.space.page,
            }}
          >
            <TitleWrapper>
              <Text
                type="h01"
                numberOfLines={1}
                adjustsFontSizeToFit
                style={{
                  ...paymentLayout.flex1,
                  color: sg.color.text,
                  fontFamily: sg.font.bold,
                }}
              >
                {LL.ReceiveScreen.selectWallet()}
              </Text>
              <Close
                accessibilityRole="button"
                accessibilityLabel={LL.common.close()}
                onPress={() => setModalVisible(false)}
              >
                <Icon
                  name={"close"}
                  size={sg.size.icon.header}
                  color={sg.color.text}
                  type="ionicon"
                />
              </Close>
            </TitleWrapper>
            {wallets.map((el) => {
              const CurrencyIcon = icons[el.key as keyof typeof icons]
              return (
                <Btn
                  key={el.key}
                  onPress={() => onChangeCurrency(el.key)}
                  style={{
                    ...paymentLayout.justifyFlexStart,
                    borderColor: sg.color.divider,
                    minHeight: sg.size.rowHeight,
                    marginBottom: sg.space.md,
                    paddingHorizontal: sg.space.lg,
                  }}
                >
                  <CurrencyIcon
                    width={28}
                    height={28}
                    style={{ marginRight: sg.space.md }}
                  />
                  <Text
                    type="bl"
                    numberOfLines={1}
                    style={{
                      color: sg.color.text,
                      fontFamily: sg.font.medium,
                      fontSize: sg.type.label.size,
                    }}
                  >
                    {el.title}
                  </Text>
                </Btn>
              )
            })}
          </Container>
        </Backdrop>
      </Modal>
    </>
  )
}

export default WalletBottomSheet

const Btn = styled.TouchableOpacity`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  border-radius: 15px;
  border-width: 1px;
  padding-horizontal: 15px;
  padding-vertical: 10px;
`

const Row = styled.View`
  flex-direction: row;
  align-items: center;
`

const Backdrop = styled.TouchableOpacity<{ mode: string }>`
  flex: 1;
  justify-content: flex-end;
  background-color: ${({ mode }) =>
    mode === "dark" ? "rgba(57,57,57,.7)" : "rgba(0,0,0,.5)"};
`

const Container = styled.View<{ pb: number }>`
  border-top-left-radius: 20px;
  border-top-right-radius: 20px;
  padding-bottom: ${({ pb }) => pb || 10}px;
  padding-top: 20px;
  padding-horizontal: 20px;
`

const TitleWrapper = styled.View`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 15px;
`

const Close = styled.TouchableOpacity`
  padding: 5px;
`

const paymentLayout = StyleSheet.create({
  flex1: { flex: 1 },
  justifyFlexStart: { justifyContent: "flex-start" },
})
