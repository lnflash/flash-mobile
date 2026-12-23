import * as React from "react"
import { View } from "react-native"
import Icon from "react-native-vector-icons/Ionicons"

import { gql } from "@apollo/client"
import { useUserContactUpdateAliasMutation } from "@app/graphql/generated"
import { useI18nContext } from "@app/i18n/i18n-react"
import { RouteProp, useNavigation } from "@react-navigation/native"
import { StackNavigationProp } from "@react-navigation/stack"

import { testProps } from "../../utils/testProps"
import { CloseCross } from "../../components/close-cross"
import { Screen } from "../../components/screen"
import { ContactTransactions } from "./contact-transactions"

import type {
  ContactStackParamList,
  RootStackParamList,
} from "../../navigation/stack-param-lists"
import { makeStyles, Text, Input } from "@rneui/themed"
import { GaloyIconButton } from "@app/components/atomic/galoy-icon-button"
import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"
import { isIos } from "@app/utils/helper"

type ContactDetailProps = {
  route: RouteProp<ContactStackParamList, "contactDetail">
}

export const ContactsDetailScreen: React.FC<ContactDetailProps> = ({ route }) => {
  const { contact } = route.params
  return <ContactsDetailScreenJSX contact={contact} />
}

type ContactDetailScreenProps = {
  contact: Contact
}

gql`
  mutation userContactUpdateAlias($input: UserContactUpdateAliasInput!) {
    userContactUpdateAlias(input: $input) {
      errors {
        message
      }
      contact {
        alias
        id
      }
    }
  }
`

export const ContactsDetailScreenJSX: React.FC<ContactDetailScreenProps> = ({
  contact,
}) => {
  const sg = useStyleGuide()

  const styles = useStyles()
  const navigation =
    useNavigation<StackNavigationProp<RootStackParamList, "transactionHistory">>()

  const [contactName, setContactName] = React.useState(contact.alias)
  const { LL } = useI18nContext()

  // TODO: feature seems broken. need to fix.
  const [userContactUpdateAlias] = useUserContactUpdateAliasMutation({})

  const updateName = async () => {
    // TODO: need optimistic updates
    // FIXME this one doesn't work
    if (contactName) {
      await userContactUpdateAlias({
        variables: { input: { username: contact.username, alias: contactName } },
      })
    }
  }

  return (
    <Screen unsafe backgroundColor={sg.color.page}>
      <View style={styles.aliasView}>
        <Surface
          look={sg.list.surface}
          style={styles.identitySurface}
          contentStyle={styles.identityContent}
        >
          <Surface
            look={sg.nameCard.avatar.surface}
            style={styles.avatar}
            contentStyle={styles.avatarContent}
          >
            <Icon
              {...testProps("contact-detail-icon")}
              name="person-outline"
              size={sg.nameCard.avatar.iconSize}
              color={sg.nameCard.avatar.icon.color}
            />
          </Surface>
          <View style={styles.inputContainer}>
            <Input
              style={styles.alias}
              inputStyle={styles.inputStyle}
              inputContainerStyle={styles.aliasInputContainer}
              containerStyle={styles.aliasFieldContainer}
              renderErrorMessage={false}
              onChangeText={setContactName}
              onSubmitEditing={updateName}
              onBlur={updateName}
              returnKeyType="done"
            >
              {contact.alias}
            </Input>
          </View>
          <Text type="p1" style={styles.username}>
            {`${LL.common.username()}: ${contact.username}`}
          </Text>
        </Surface>
      </View>
      <View style={styles.contactBodyContainer}>
        <View style={styles.transactionsView}>
          <Text style={styles.screenTitle} accessibilityRole="header">
            {LL.ContactDetailsScreen.title({
              username: contact.alias || contact.username,
            })}
          </Text>
          <ContactTransactions contactUsername={contact.username} />
        </View>
        <View style={styles.actionsContainer}>
          <GaloyIconButton
            name={"send"}
            size="large"
            text={LL.HomeScreen.send()}
            onPress={() =>
              navigation.navigate("sendBitcoinDestination", {
                username: contact.username,
              })
            }
          />
        </View>
      </View>

      <CloseCross color={sg.headerIcon.color} onPress={navigation.goBack} />
    </Screen>
  )
}

const useStyles = makeStyles((theme) => {
  const sg = styleGuideFor(theme.mode)
  return {
    actionsContainer: {
      alignItems: "center",
      minHeight: sg.size.actionHeight,
      justifyContent: "center",
      paddingVertical: sg.space.lg,
    },

    alias: {
      fontFamily: sg.font.semibold,
      fontSize: sg.nameCard.address.size,
      color: sg.color.text,
    },

    aliasView: {
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.sm,
      paddingTop: isIos ? sg.size.headerHeight - sg.space.xl : sg.space.md,
    },

    identitySurface: {
      alignSelf: "stretch",
    },

    identityContent: {
      alignItems: "center",
      paddingHorizontal: sg.space.page,
      paddingVertical: sg.space.page,
      gap: sg.space.sm,
    },

    // Sized on the Surface itself: centred in a column, one sized only through
    // `contentStyle` fills all the height the screen offers.
    avatar: {
      width: sg.nameCard.avatar.size,
      height: sg.nameCard.avatar.size,
    },

    avatarContent: {
      alignItems: "center",
      justifyContent: "center",
    },

    contactBodyContainer: {
      flex: 1,
    },

    inputContainer: {
      flexDirection: "row",
      alignSelf: "stretch",
    },

    aliasFieldContainer: {
      paddingHorizontal: 0,
    },

    aliasInputContainer: {
      borderColor: sg.color.divider,
      minHeight: sg.size.headerButton,
    },

    inputStyle: {
      textAlign: "center",
      color: sg.color.text,
      fontFamily: sg.font.semibold,
    },

    username: {
      color: sg.color.textMuted,
      fontFamily: sg.font.regular,
      fontSize: sg.type.rowTitle.size,
      lineHeight: sg.type.rowTitle.lineHeight,
    },

    screenTitle: {
      color: sg.color.text,
      fontFamily: sg.font.semibold,
      fontSize: sg.type.label.size,
      marginBottom: sg.space.lg,
      marginTop: sg.space.xxl,
    },

    transactionsView: {
      flex: 1,
      marginHorizontal: sg.space.page,
    },
  }
})
