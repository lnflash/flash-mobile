import { gql } from "@apollo/client"
import * as React from "react"
import { PropsWithChildren } from "react"
import { useLevelQuery } from "./generated"
import { useIsAuthed } from "./is-authed-context"
import { AccountLevel, LevelContextProvider } from "./level-context"

gql`
  query network {
    globals {
      network
    }
  }

  query level {
    me {
      id
      defaultAccount {
        id
        level
      }
    }
  }
`

export const LevelContainer: React.FC<PropsWithChildren> = ({ children }) => {
  const isAuthed = useIsAuthed()
  const isAtLeastLevelZero = isAuthed

  const { data } = useLevelQuery({ fetchPolicy: "cache-only" })
  const level = data?.me?.defaultAccount?.level
  const isAtLeastLevelOne = level === "ONE" || level === "TWO" || level === "THREE"

  const currentLevel: AccountLevel = isAuthed && level ? level : "NonAuth"

  const value = React.useMemo(
    () => ({ isAtLeastLevelZero, isAtLeastLevelOne, currentLevel }),
    [isAtLeastLevelZero, isAtLeastLevelOne, currentLevel],
  )

  return <LevelContextProvider value={value}>{children}</LevelContextProvider>
}
