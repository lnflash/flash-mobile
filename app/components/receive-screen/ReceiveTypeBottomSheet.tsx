import React, { useState } from "react"
import { StyleSheet, Modal } from "react-native"
import styled from "styled-components/native"
import { Icon, Text, useTheme } from "@rneui/themed"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { InvoiceType } from "@app/screens/receive-bitcoin-screen/payment/index.types"
import { useI18nContext } from "@app/i18n/i18n-react"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

type Props = {
  currency: CurrencyType
  type: InvoiceType
  disabled: boolean
  onUsdt?: () => void
  onChange: (type: InvoiceType) => void
}

const ReceiveTypeBottomSheet: React.FC<Props> = ({
  currency,
  type,
  disabled,
  onChange,
  onUsdt,
}) => {
  const { LL } = useI18nContext()
  const { mode } = useTheme().theme
  const sg = useStyleGuide()

  const [modalVisible, setModalVisible] = useState(false)
  const bottom = useSafeAreaInsets().bottom

  const onChangeType = (type: string) => {
    if (type === "USDT") onUsdt?.()
    else onChange(type as InvoiceType)
    setModalVisible(false)
  }

  let receivingTypes: { key: string; title: string; icon: string; color: string }[] = [
    {
      key: "Lightning",
      title: LL.ReceiveScreen.lightning(),
      icon: "flash",
      color: "#F0C243",
    },
    { key: "PayCode", title: LL.ReceiveScreen.paycode(), icon: "at", color: "#E8D315" },
    {
      key: "OnChain",
      title: LL.ReceiveScreen.onchain(),
      icon: "logo-bitcoin",
      color: "#41AC48",
    },
  ]

  if (onUsdt && currency !== "BTC")
    receivingTypes.push({
      key: "USDT",
      title: "USDT",
      icon: "logo-usd",
      color: sg.color.accent,
    })

  if (currency === "BTC") {
    receivingTypes = receivingTypes.filter((el) => el.key !== "PayCode")
  }

  return (
    <>
      <Btn
        onPress={() => setModalVisible(true)}
        style={{
          ...paymentLayout.flex1,
          ...(disabled ? paymentLayout.opacity05 : paymentLayout.opacity1),
          minHeight: sg.size.rowHeight,
          borderColor: sg.color.divider,
          backgroundColor: sg.switchTrack.fill,
          paddingHorizontal: sg.space.lg,
        }}
        disabled={disabled}
      >
        <Row style={{ flex: 1, gap: sg.space.sm }}>
          <Icon
            name={receivingTypes.find((el) => el.key === type)?.icon as string}
            color={receivingTypes.find((el) => el.key === type)?.color as string}
            size={sg.size.icon.header}
            type="ionicon"
          />
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={{
              ...paymentLayout.shrink1,
              color: sg.color.text,
              fontFamily: sg.font.medium,
              fontSize: sg.type.label.size,
            }}
          >
            {receivingTypes.find((el) => el.key === type)?.title}
          </Text>
        </Row>
        <Icon
          name={modalVisible ? "chevron-up" : "chevron-down"}
          color={sg.color.textMuted}
          size={sg.size.icon.header}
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
          <Container pb={bottom} style={{ backgroundColor: sg.color.page }}>
            <TitleWrapper style={{ gap: sg.space.md, marginBottom: sg.space.xl }}>
              <Text
                numberOfLines={2}
                style={{
                  ...paymentLayout.flex1,
                  color: sg.color.text,
                  fontFamily: sg.font.bold,
                  fontSize: sg.type.button.size + sg.space.xs,
                }}
              >
                {LL.ReceiveScreen.selectPaymentMethod()}
              </Text>
              <Close
                accessibilityLabel={LL.common.close()}
                onPress={() => setModalVisible(false)}
                accessibilityRole="button"
                style={{
                  ...paymentLayout.alignCenterJustifyCenter,
                  width: sg.size.headerButton,
                  height: sg.size.headerButton,
                }}
              >
                <SgIcon look={sg.row.glyph} name="close" size={sg.size.icon.header} />
              </Close>
            </TitleWrapper>
            <Surface look={sg.list.surface} contentStyle={{ gap: sg.space.xs }}>
              {receivingTypes.map((el) => (
                <Btn
                  key={el.key}
                  onPress={() => onChangeType(el.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: el.key === type }}
                  style={{
                    ...paymentLayout.justifyFlexStartBorder0,
                    minHeight: sg.size.rowHeight,
                    gap: sg.space.md,
                    paddingHorizontal: sg.space.lg,
                    backgroundColor: el.key === type ? sg.switchThumb.fill : undefined,
                  }}
                >
                  <Icon
                    name={el.icon}
                    size={sg.size.icon.header}
                    color={el.color}
                    type="ionicon"
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={{
                      ...paymentLayout.shrink1,
                      color: el.key === type ? sg.color.accent : sg.color.text,
                      fontFamily: el.key === type ? sg.font.semibold : sg.font.medium,
                      fontSize: sg.type.label.size,
                    }}
                  >
                    {el.title}
                  </Text>
                </Btn>
              ))}
            </Surface>
          </Container>
        </Backdrop>
      </Modal>
    </>
  )
}

export default ReceiveTypeBottomSheet

const Btn = styled.TouchableOpacity`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  border-radius: 15px;
  border-width: 1px;
  padding: 10px;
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
  opacity05: { opacity: 0.5 },
  opacity1: { opacity: 1 },
  flex1: { flex: 1 },
  shrink1: { flexShrink: 1 },
  alignCenterJustifyCenter: { alignItems: "center", justifyContent: "center" },
  justifyFlexStartBorder0: { justifyContent: "flex-start", borderWidth: 0 },
})
