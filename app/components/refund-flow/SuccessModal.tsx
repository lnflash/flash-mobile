import React from "react"
import { Linking, TouchableOpacity } from "react-native"
import Modal from "react-native-modal"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { StackNavigationProp } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"

// components
import { GaloyIcon } from "../atomic/galoy-icon"
import { SuccessIconAnimation } from "../success-animation"

// hooks
import { useAppConfig } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useNavigation } from "@react-navigation/native"

type Props = {
  txId?: string
  isVisible: boolean
  setIsVisible: (val: boolean) => void
}

const SuccessModal: React.FC<Props> = ({ txId, isVisible, setIsVisible }) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme
  const { galoyInstance } = useAppConfig().appConfig
  const { LL } = useI18nContext()
  const navigation = useNavigation<StackNavigationProp<RootStackParamList>>()

  const onPress = () => {
    Linking.openURL(galoyInstance.blockExplorer + txId)
  }

  return (
    <Modal
      isVisible={isVisible}
      backdropOpacity={0.5}
      backdropColor={colors.black}
      animationIn={"bounceIn"}
      animationOut={"fadeOut"}
      onModalHide={() => navigation.popToTop()}
    >
      <Surface
        look={sg.list.surface}
        style={styles.container}
        contentStyle={styles.content}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={LL.common.close()}
          style={styles.close}
          onPress={() => setIsVisible(false)}
        >
          <SgIcon name="close" size={sg.size.icon.header} look={sg.headerIcon} />
        </TouchableOpacity>
        <SuccessIconAnimation>
          <GaloyIcon name={"payment-success"} size={128} />
        </SuccessIconAnimation>
        {!!txId && (
          <>
            <Text style={styles.title}>{LL.RefundFlow.txId()}</Text>
            <TouchableOpacity style={styles.textBtn} onPress={onPress}>
              <Text style={styles.text}>{txId}</Text>
            </TouchableOpacity>
          </>
        )}
      </Surface>
    </Modal>
  )
}

export default SuccessModal

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  container: {
    height: "50%",
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: sg.space.page,
  },
  close: {
    position: "absolute",
    top: sg.space.page,
    right: sg.space.page,
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    marginTop: sg.space.xxl,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
    color: sg.color.textMuted,
  },
  textBtn: {
    marginTop: sg.space.xs,
    marginHorizontal: sg.space.xl,
    paddingVertical: sg.space.sm,
  },
  text: {
    textAlign: "center",
    fontFamily: sg.font.regular,
    fontSize: sg.type.rowTitle.size,
    color: sg.color.accent,
  },
}))
