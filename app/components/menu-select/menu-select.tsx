import React from "react"
import { Divider, makeStyles } from "@rneui/themed"

import { Surface } from "@app/components/style-guide/surface"
import { styleGuideFor, useStyleGuide } from "@app/rne-theme/style-guide"

import { MenuSelectItemProps } from "./menu-select-item"
import { Item } from "./item"

export type MenuSelectProps = {
  value: string
  onChange: (optionKey: string) => Promise<void>
  children:
    | React.ReactElement<MenuSelectItemProps>
    | React.ReactElement<MenuSelectItemProps>[]
}

export const MenuSelect: React.FC<MenuSelectProps> = ({ value, onChange, children }) => {
  const sg = useStyleGuide()
  const styles = useStyles()
  const [loading, setLoading] = React.useState(false)

  const childrenArray: React.ReactElement<MenuSelectItemProps>[] = React.Children.toArray(
    children,
  ) as React.ReactElement<MenuSelectItemProps>[]

  return (
    <Surface look={sg.list.surface} style={styles.surface} contentStyle={styles.content}>
      {childrenArray.map((child, index) => (
        <React.Fragment key={child.key}>
          <Item
            {...child.props}
            selected={child.props.value === value}
            onChange={onChange}
            loading={loading}
            setLoading={setLoading}
          />
          {index < childrenArray.length - 1 && (
            <Divider color={sg.color.divider} style={styles.divider} />
          )}
        </React.Fragment>
      ))}
    </Surface>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const sg = styleGuideFor(mode)

  return {
    surface: {
      marginVertical: sg.space.sm,
    },
    content: {
      paddingVertical: sg.space.xs,
    },
    divider: {
      marginHorizontal: sg.space.xl,
    },
  }
})
