import React, { FunctionComponent, PropsWithChildren } from "react"
import { Button, ButtonProps } from "@rneui/themed"
import { TouchableHighlight } from "react-native"
import { GaloyIcon, IconNamesType } from "../galoy-icon"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

declare module "@rneui/themed" {
  interface ButtonProps {
    underlayColor?: string
  }
}

type GaloySecondaryButtonProps = PropsWithChildren<ButtonProps> & {
  iconName?: IconNamesType
  grey?: boolean
}

const TouchableHighlightComponent =
  TouchableHighlight as unknown as ButtonProps["TouchableComponent"]

export const GaloySecondaryButton: FunctionComponent<GaloySecondaryButtonProps> = (
  props,
) => {
  const { iconName, grey, ...remainingProps } = props
  const guide = useStyleGuide()
  const text = grey ? guide.color.textMuted : guide.color.accentText
  const face = {
    minHeight: guide.size.headerButton,
    backgroundColor: "transparent",
    borderRadius: guide.secondaryButton.surface.radius,
  }
  const title = {
    color: text,
    fontFamily: guide.font.semibold,
    fontSize: guide.type.button.size,
    flexShrink: 1,
    fontWeight: "normal" as const,
  }

  const icon = iconName ? (
    <GaloyIcon
      name={iconName}
      size={18}
      color={text}
      style={{
        marginRight: props.iconPosition === "right" ? 0 : guide.space.md,
        marginLeft: props.iconPosition === "right" ? guide.space.md : 0,
      }}
    />
  ) : null

  return (
    <Button
      {...(typeof props.title === "string" ? testProps(props.title) : {})}
      {...remainingProps}
      underlayColor="transparent"
      activeOpacity={0.7}
      {...(icon ? { icon } : {})}
      TouchableComponent={TouchableHighlightComponent}
      buttonStyle={[face, props.buttonStyle]}
      disabledStyle={[
        { backgroundColor: face.backgroundColor, opacity: guide.disabledOpacity },
        props.buttonStyle,
        props.disabledStyle,
      ]}
      titleStyle={[title, props.titleStyle]}
      disabledTitleStyle={[
        { color: title.color },
        props.titleStyle,
        props.disabledTitleStyle,
      ]}
      loadingProps={{ color: text, ...props.loadingProps }}
    />
  )
}
