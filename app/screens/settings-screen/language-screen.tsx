import { gql } from "@apollo/client"
import { useLanguageQuery, useUserUpdateLanguageMutation } from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { LocaleToTranslateLanguageSelector } from "@app/i18n/mapping"
import { getLanguageFromString, Languages } from "@app/utils/locale-detector"
import * as React from "react"
import { makeStyles } from "@rneui/themed"
import { Screen } from "../../components/screen"
import { MenuSelect, MenuSelectItem } from "@app/components/menu-select"
import { useCloseOnChoice } from "./use-close-on-choice"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

gql`
  query language {
    me {
      id
      language
    }
  }

  mutation userUpdateLanguage($input: UserUpdateLanguageInput!) {
    userUpdateLanguage(input: $input) {
      errors {
        message
      }
      user {
        id
        language
      }
    }
  }
`

export const LanguageScreen: React.FC = () => {
  const isAuthed = useIsAuthed()

  const { data } = useLanguageQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })

  const languageFromServer = getLanguageFromString(data?.me?.language)

  const [updateLanguage, { loading }] = useUserUpdateLanguageMutation()
  const { LL } = useI18nContext()
  const sg = useStyleGuide()
  const styles = useStyles()
  const closing = useCloseOnChoice()

  const [newLanguage, setNewLanguage] = React.useState("")

  const handleUpdateLanguage = async (language: string) => {
    if (loading) return false
    const { data: result } = await updateLanguage({ variables: { input: { language } } })
    const saved = result?.userUpdateLanguage
    if (!saved?.user || saved.errors.length)
      throw new Error("Language preference was not saved")
    setNewLanguage(getLanguageFromString(saved.user.language))
  }

  const selection = newLanguage || languageFromServer
  const choices = [
    ...Languages.filter((language) => language === selection),
    ...Languages.filter((language) => language !== selection),
  ]

  return (
    <Screen preset="scroll" backgroundColor={sg.color.page} style={styles.container}>
      <MenuSelect value={selection} onChange={closing(handleUpdateLanguage)}>
        {choices.map((language) => {
          let languageTranslated: string
          if (language === "DEFAULT") {
            languageTranslated = LL.Languages[language]()
          } else {
            languageTranslated = LocaleToTranslateLanguageSelector[language]
          }

          return (
            <MenuSelectItem
              key={language}
              value={language}
              testPropId={languageTranslated}
            >
              {languageTranslated}
            </MenuSelectItem>
          )
        })}
      </MenuSelect>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    container: {
      paddingHorizontal: sg.space.page,
      paddingBottom: sg.space.page,
    },
  }
})
