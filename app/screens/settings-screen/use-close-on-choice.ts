import { useCallback } from "react"
import { useNavigation } from "@react-navigation/native"

/**
 * A settings picker closes once its choice is saved, so the choice is the
 * last tap: `closing(save)` runs the save and then goes back. A save that
 * throws leaves the picker open (the list shows the error), as does a picker
 * the user has already left.
 */
export const useCloseOnChoice = () => {
  const navigation = useNavigation()
  return useCallback(
    (save: (choice: string) => Promise<void>) => async (choice: string) => {
      await save(choice)
      if (navigation.isFocused() && navigation.canGoBack()) navigation.goBack()
    },
    [navigation],
  )
}
