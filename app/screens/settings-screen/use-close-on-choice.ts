import { useCallback } from "react"
import { useNavigation } from "@react-navigation/native"

/**
 * A settings picker closes once its choice is saved, so the choice is the
 * last tap: `closing(save)` runs the save and then goes back. A save that
 * throws leaves the picker open (the list shows the error), as does a save
 * that did nothing (it returns `false`) and a picker the user has already left.
 */
export const useCloseOnChoice = () => {
  const navigation = useNavigation()
  return useCallback(
    (save: (choice: string) => Promise<void | false>) => async (choice: string) => {
      const saved = await save(choice)
      if (saved !== false && navigation.isFocused() && navigation.canGoBack())
        navigation.goBack()
    },
    [navigation],
  )
}
