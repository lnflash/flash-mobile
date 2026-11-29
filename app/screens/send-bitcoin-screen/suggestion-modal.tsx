import * as React from "react"
import { makeStyles, useTheme } from "@rneui/themed"
import { TextInput } from "react-native"
import { StackNavigationProp } from "@react-navigation/stack"
import { useI18nContext } from "@app/i18n/i18n-react"
import { testProps } from "../../utils/testProps"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import CustomModal from "../../components/custom-modal/custom-modal"
import { useFeedbackSubmitMutation } from "@app/graphql/generated"
import { gql } from "@apollo/client"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"

gql`
  mutation feedbackSubmit($input: FeedbackSubmitInput!) {
    feedbackSubmit(input: $input) {
      errors {
        message
        __typename
      }
      success
      __typename
    }
  }
`

export const SuggestionModal: React.FC<{
  navigation: StackNavigationProp<RootStackParamList>
  showSuggestionModal: boolean
  setShowSuggestionModal: (value: boolean) => void
}> = ({ navigation, showSuggestionModal, setShowSuggestionModal }) => {
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const {
    theme: { colors },
  } = useTheme()
  const [suggestion, setSuggestion] = React.useState("")
  const [sendFeedback] = useFeedbackSubmitMutation()

  const submitSuggestion = async () => {
    await sendFeedback({ variables: { input: { feedback: suggestion } } })
    setShowSuggestionModal(false)
    navigation.popToTop()
  }

  const dismissSuggestionModal = () => {
    navigation.popToTop()
    setShowSuggestionModal(false)
  }

  return (
    <CustomModal
      title={LL.support.thankYouText()}
      minHeight={"50%"}
      titleMaxWidth={"100%"}
      titleTextAlignment={"left"}
      toggleModal={dismissSuggestionModal}
      isVisible={showSuggestionModal}
      primaryButtonTitle={LL.common.submit()}
      primaryButtonOnPress={submitSuggestion}
      primaryButtonDisabled={suggestion === ""}
      body={
        <Surface
          look={sg.list.surface}
          style={styles.field}
          contentStyle={styles.fieldContent}
        >
          <TextInput
            {...testProps(LL.SendBitcoinScreen.suggestionInput())}
            style={styles.noteInput}
            onChangeText={(improvement: React.SetStateAction<string>) =>
              setSuggestion(improvement)
            }
            placeholder={LL.SendBitcoinScreen.suggestionInput()}
            placeholderTextColor={sg.color.textMuted ?? colors.grey2}
            value={suggestion}
            multiline={true}
            numberOfLines={3}
            autoFocus
          />
        </Surface>
      }
      secondaryButtonTitle={LL.AuthenticationScreen.skip()}
      secondaryButtonOnPress={dismissSuggestionModal}
      showCloseIconButton={false}
    />
  )
}

const useStyles = makeStyles((_theme, sg: ReturnType<typeof useStyleGuide>) => ({
  noteInput: {
    color: sg.color.text,
    fontFamily: sg.font.regular,
    fontSize: sg.type.label.size,
    minHeight: sg.size.rowHeight * 2,
    textAlignVertical: "top",
  },
  field: {
    width: "100%",
  },
  fieldContent: {
    padding: sg.space.md,
  },
}))
