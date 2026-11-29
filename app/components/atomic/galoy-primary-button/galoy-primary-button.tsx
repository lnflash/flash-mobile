import React, { FC, PropsWithChildren } from "react"
import { Button, ButtonProps } from "@rneui/themed"
import { TouchableHighlight } from "react-native"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { testProps } from "@app/utils/testProps"

const TouchableHighlightComponent =
  TouchableHighlight as unknown as ButtonProps["TouchableComponent"]

export const GaloyPrimaryButton: FC<PropsWithChildren<ButtonProps>> = (props) => {
  const guide = useStyleGuide()
  const { surface, text, weight } = guide.primaryButton
  const face = {
    borderRadius: surface.radius,
    minHeight: guide.size.headerButton,
    borderWidth: 1,
    borderColor: surface.borderColor,
    backgroundColor: guide.color.accent,
    boxShadow: surface.inset,
  }
  const title = {
    color: text,
    fontFamily: guide.font[weight],
    fontSize: guide.type.button.size,
    flexShrink: 1,
  }

  return (
    <Button
      {...(typeof props.title === "string" ? testProps(props.title) : {})}
      activeOpacity={0.85}
      TouchableComponent={TouchableHighlightComponent}
      radius={surface.radius}
      {...props}
      buttonStyle={[face, props.buttonStyle]}
      titleStyle={[title, props.titleStyle]}
      disabledStyle={[face, { opacity: guide.disabledOpacity }, props.disabledStyle]}
      disabledTitleStyle={[title, props.disabledTitleStyle]}
      loadingProps={{ color: text, ...props.loadingProps }}
    />
  )
}
