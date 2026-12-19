import React from "react"
import { ScrollView, StyleSheet, Text, View } from "react-native"
import { createTheme, ThemeProvider } from "@rneui/themed"

import { light, dark } from "@app/rne-theme/colors"
import { styleGuideFor } from "@app/rne-theme/style-guide"

import { StoryScreen } from "../../../.storybook/views"

import {
  ActivityCard,
  ActivityRow,
  BigAmount,
  BitcoinCoin,
  CardPill,
  CashCoin,
  FlashLogo,
  Glint,
  HeroSurface,
  PillButton,
  PromptPill,
  RecipientCard,
  RecipientRow,
  RoundButton,
  SgIcon,
  Surface,
  TabSymbol,
  TwoWaySwitch,
} from "./index"

export default {
  title: "Style guide",
  decorators: [(Story: () => React.ReactNode) => <StoryScreen>{Story()}</StoryScreen>],
}

const noop = () => {}

/** One part of the style guide, named, on the page colour. */
const Part: React.FC<{
  name: string
  mode: "light" | "dark"
  children: React.ReactNode
}> = ({ name, mode, children }) => {
  const sg = styleGuideFor(mode)
  return (
    <View style={{ gap: sg.space.sm }}>
      <Text style={{ color: sg.color.textMuted, fontFamily: sg.font.medium }}>
        {name}
      </Text>
      {children}
    </View>
  )
}

/** Every shared part of the style guide, in one mode. */
const Gallery: React.FC<{ mode: "light" | "dark" }> = ({ mode }) => {
  const sg = styleGuideFor(mode)
  return (
    <ThemeProvider theme={createTheme({ lightColors: light, darkColors: dark, mode })}>
      <ScrollView
        style={{ backgroundColor: sg.color.page }}
        contentContainerStyle={{ padding: sg.space.xl, gap: sg.space.page }}
      >
        <Part name="Logo" mode={mode}>
          <FlashLogo />
        </Part>
        <Part name="Round icon buttons" mode={mode}>
          <View style={styles.row}>
            <RoundButton
              size="header"
              icon="person"
              accessibilityLabel="Profile"
              onPress={noop}
            />
            <RoundButton
              size="header"
              icon="eye"
              accessibilityLabel="Hide"
              onPress={noop}
            />
            <RoundButton
              size="action"
              icon="more"
              accessibilityLabel="More"
              onPress={noop}
            />
          </View>
        </Part>
        <Part
          name="Hero surface, two-way switch, coins, big amount, card pill"
          mode={mode}
        >
          <HeroSurface contentStyle={[styles.center, { gap: sg.space.xxl }]}>
            <TwoWaySwitch
              accessibilityLabel="Wallet"
              value="cash"
              onChange={noop}
              options={[
                {
                  key: "cash",
                  label: "Cash",
                  renderIcon: (on) => (
                    <CashCoin size={on ? sg.size.coinSelected : sg.size.coinIdle} />
                  ),
                },
                {
                  key: "bitcoin",
                  label: "Bitcoin",
                  renderIcon: (on) => (
                    <BitcoinCoin size={on ? sg.size.coinSelected : sg.size.coinIdle} />
                  ),
                },
              ]}
            />
            <BigAmount text="J$24,850.00" />
            <CardPill
              picture={
                <View
                  style={[StyleSheet.absoluteFill, { backgroundColor: sg.color.accent }]}
                />
              }
              text="J$3,000.00"
              accessibilityLabel="Card"
              onPress={noop}
            />
          </HeroSurface>
        </Part>
        <Part name="Pill buttons" mode={mode}>
          <View style={[styles.row, { gap: sg.space.md }]}>
            <PillButton variant="primary" label="Send" icon="send" glint onPress={noop} />
            <PillButton
              variant="secondary"
              label="Receive"
              icon="receive"
              onPress={noop}
            />
          </View>
        </Part>
        <Part name="Prompt pills" mode={mode}>
          <PromptPill
            icon="shield"
            label="Back up"
            accessibilityLabel="Back up"
            onPress={noop}
          />
          <PromptPill
            icon="mail"
            label="Add email"
            accessibilityLabel="Add email"
            onPress={noop}
            onDismiss={noop}
            dismissLabel="Hide this"
          />
        </Part>
        <Part name="Recipient card and rows" mode={mode}>
          <RecipientCard title="Paid before" count={3}>
            <RecipientRow
              first
              title="tanya"
              subtitle="Flash"
              route="flash"
              onPress={noop}
            />
            <RecipientRow
              title="marcias_shop"
              subtitle="Flash"
              route="flash"
              onPress={noop}
            />
            <RecipientRow
              title="devon@example.com"
              subtitle="Lightning"
              route="lightning"
              onPress={noop}
            />
          </RecipientCard>
        </Part>
        <Part name="Activity card and rows" mode={mode}>
          <ActivityCard title="Recent activity" seeAllLabel="See all" onSeeAll={noop}>
            <ActivityRow
              route="flash"
              direction="in"
              title="tanya"
              subtitle="9:41"
              amount="J$2,000.00"
              onPress={noop}
            />
            <ActivityRow
              route="flash"
              direction="out"
              title="Marcia's Shop"
              subtitle="26/11"
              amount="J$650.00"
              onPress={noop}
            />
            <ActivityRow
              route="lightning"
              direction="in"
              title="Lightning"
              subtitle="25/11"
              amount="J$1,200.00"
              onPress={noop}
            />
            <ActivityRow
              route="bitcoin"
              direction="in"
              title="Bitcoin"
              subtitle="24/11"
              amount="J$8,000.00"
              onPress={noop}
            />
            <ActivityRow
              route="usdt"
              direction="out"
              title="USDT"
              subtitle="23/11"
              amount="J$3,100.00"
              onPress={noop}
            />
          </ActivityCard>
        </Part>
        <Part name="Floating tab bar symbols" mode={mode}>
          <Surface
            look={sg.tabBar.surface}
            style={{ height: sg.size.tabBarHeight }}
            contentStyle={[styles.row, styles.spread]}
          >
            <TabSymbol name="home" focused />
            <TabSymbol name="chat" focused={false} />
            <TabSymbol name="map" focused={false} />
            <TabSymbol name="scan" focused={false} />
          </Surface>
        </Part>
        <Part name="Glints and symbols" mode={mode}>
          <View style={[styles.row, { gap: sg.space.md }]}>
            <Glint size={sg.size.glint.hero} look={sg.hero.glint} />
            <Glint size={sg.size.glint.picture} look={sg.cardPill.glint} />
            {(
              [
                "send",
                "receive",
                "shield",
                "clock",
                "bolt",
                "chain",
                "swap",
                "price",
              ] as const
            ).map((name) => (
              <SgIcon
                key={name}
                name={name}
                size={sg.size.icon.more}
                look={sg.headerIcon}
              />
            ))}
          </View>
        </Part>
      </ScrollView>
    </ThemeProvider>
  )
}

export const Porcelain = () => <Gallery mode="light" />
export const Obsidian = () => <Gallery mode="dark" />

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  spread: {
    justifyContent: "space-around",
  },
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
})
