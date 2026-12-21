import { WalletSection } from "@app/components/wallet-flow/wallet-section"
import { styleGuideFor } from "@app/rne-theme/style-guide"
import * as React from "react"

import { gql } from "@apollo/client"
import {
  AccountDisableNotificationCategoryMutation,
  AccountDisableNotificationChannelMutation,
  AccountEnableNotificationCategoryMutation,
  AccountEnableNotificationChannelMutation,
  NotificationChannel,
  NotificationSettings,
  useAccountDisableNotificationCategoryMutation,
  useAccountDisableNotificationChannelMutation,
  useAccountEnableNotificationCategoryMutation,
  useAccountEnableNotificationChannelMutation,
  useNotificationSettingsQuery,
} from "@app/graphql/generated"
import { useIsAuthed } from "@app/graphql/is-authed-context"
import { useI18nContext } from "@app/i18n/i18n-react"
import { makeStyles, Text } from "@rneui/themed"

import { Screen } from "../../components/screen"
import { SettingsSwitchRow } from "./settings-switch-row"

gql`
  query notificationSettings {
    me {
      id
      defaultAccount {
        id
        notificationSettings {
          push {
            enabled
            disabledCategories
          }
        }
      }
    }
  }

  mutation accountEnableNotificationChannel(
    $input: AccountEnableNotificationChannelInput!
  ) {
    accountEnableNotificationChannel(input: $input) {
      errors {
        message
      }
      account {
        id
        notificationSettings {
          push {
            enabled
            disabledCategories
          }
        }
      }
    }
  }

  mutation accountDisableNotificationChannel(
    $input: AccountDisableNotificationChannelInput!
  ) {
    accountDisableNotificationChannel(input: $input) {
      errors {
        message
      }
      account {
        id
        notificationSettings {
          push {
            enabled
            disabledCategories
          }
        }
      }
    }
  }

  mutation accountEnableNotificationCategory(
    $input: AccountEnableNotificationCategoryInput!
  ) {
    accountEnableNotificationCategory(input: $input) {
      errors {
        message
      }
      account {
        id
        notificationSettings {
          push {
            enabled
            disabledCategories
          }
        }
      }
    }
  }

  mutation accountDisableNotificationCategory(
    $input: AccountDisableNotificationCategoryInput!
  ) {
    accountDisableNotificationCategory(input: $input) {
      errors {
        message
      }
      account {
        id
        notificationSettings {
          push {
            enabled
            disabledCategories
          }
        }
      }
    }
  }
`

// The categories the server files pushes under (flash domain/notifications).
// Security is not here: the server sends it whatever these say.
const NotificationCategories = {
  // Circles: "Circles",
  Payments: "Payments",
  Account: "Account",
  Price: "Price",
  Marketing: "Marketing",
} as const

type NotificationCategoryType =
  (typeof NotificationCategories)[keyof typeof NotificationCategories]

export const NotificationSettingsScreen: React.FC = () => {
  const { LL } = useI18nContext()
  const styles = useStyles()
  const isAuthed = useIsAuthed()
  const { data } = useNotificationSettingsQuery({
    fetchPolicy: "cache-first",
    skip: !isAuthed,
  })

  const accountId = data?.me?.defaultAccount?.id
  const notificationSettings = data?.me?.defaultAccount?.notificationSettings

  const [enableNotificationChannel] = useAccountEnableNotificationChannelMutation({
    optimisticResponse:
      accountId && notificationSettings
        ? () =>
            optimisticEnableChannelResponse({
              notificationSettings,
              accountId,
            })
        : undefined,
  })

  const [disableNotificationChannel] = useAccountDisableNotificationChannelMutation({
    optimisticResponse:
      accountId && notificationSettings
        ? () =>
            optimisticDisableChannelResponse({
              notificationSettings,
              accountId,
            })
        : undefined,
  })

  const [enableNotificationCategory] = useAccountEnableNotificationCategoryMutation({
    optimisticResponse:
      accountId && notificationSettings
        ? (vars) =>
            optimisticEnableCategoryResponse({
              notificationSettings,
              accountId,
              category: vars.input.category,
            })
        : undefined,
  })

  const [disableNotificationCategory] = useAccountDisableNotificationCategoryMutation({
    optimisticResponse:
      accountId && notificationSettings
        ? (vars) =>
            optimisticDisableCategoryResponse({
              notificationSettings,
              accountId,
              category: vars.input.category,
            })
        : undefined,
  })

  const pushNotificationsEnabled = notificationSettings?.push.enabled

  const pushNotificationCategoryEnabled = (category: NotificationCategoryType) => {
    return !notificationSettings?.push.disabledCategories.includes(category)
  }

  const toggleCategory = async (
    category: string,
    enabled: boolean,
    channel: NotificationChannel,
  ) => {
    // A server that does not know the category answers with an error; the
    // optimistic switch then falls back to the saved value.
    try {
      if (enabled) {
        await enableNotificationCategory({
          variables: {
            input: {
              category,
              channel,
            },
          },
        })
      } else {
        await disableNotificationCategory({
          variables: {
            input: {
              category,
              channel,
            },
          },
        })
      }
    } catch (err) {
      console.error("Could not save notification category", err)
    }
  }

  const pushNotificationSettings = Object.values(NotificationCategories).map(
    (category) => {
      return (
        <SettingsSwitchRow
          key={category}
          label={LL.NotificationSettingsScreen.notificationCategories[category].title()}
          value={pushNotificationCategoryEnabled(category)}
          onValueChange={(value) =>
            toggleCategory(category, value, NotificationChannel.Push)
          }
        />
      )
    },
  )

  return (
    <Screen style={styles.container} preset="scroll">
      <WalletSection style={styles.section}>
        <SettingsSwitchRow
          label={LL.NotificationSettingsScreen.pushNotifications()}
          value={Boolean(pushNotificationsEnabled)}
          disabled={pushNotificationsEnabled === undefined}
          onValueChange={async (enabled) => {
            if (enabled) {
              await enableNotificationChannel({
                variables: {
                  input: {
                    channel: NotificationChannel.Push,
                  },
                },
              })
            } else {
              await disableNotificationChannel({
                variables: {
                  input: {
                    channel: NotificationChannel.Push,
                  },
                },
              })
            }
          }}
        />
        {pushNotificationsEnabled && pushNotificationSettings}
      </WalletSection>
      <Text style={styles.note}>{LL.NotificationSettingsScreen.securityAlwaysOn()}</Text>
    </Screen>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      backgroundColor: g.color.page,
      paddingHorizontal: g.space.page,
      paddingVertical: g.space.page,
      rowGap: g.space.page,
    },
    section: {
      rowGap: g.space.xs,
    },
    note: {
      color: g.color.textMuted,
    },
  }
})

const optimisticEnableChannelResponse = ({
  notificationSettings,
  accountId,
}: {
  notificationSettings: NotificationSettings
  accountId: string
}) => {
  return {
    accountEnableNotificationChannel: {
      account: {
        id: accountId,
        notificationSettings: {
          push: {
            enabled: true,
            disabledCategories: notificationSettings.push.disabledCategories,
            __typename: "NotificationChannelSettings",
          },
          __typename: "NotificationSettings",
        },
        __typename: "ConsumerAccount",
      },
      errors: [],
      __typename: "AccountUpdateNotificationSettingsPayload",
    },
    __typename: "Mutation",
  } as AccountEnableNotificationChannelMutation
}

const optimisticDisableChannelResponse = ({
  notificationSettings,
  accountId,
}: {
  notificationSettings: NotificationSettings
  accountId: string
}) => {
  return {
    accountDisableNotificationChannel: {
      account: {
        id: accountId,
        notificationSettings: {
          push: {
            enabled: false,
            disabledCategories: notificationSettings.push.disabledCategories,
            __typename: "NotificationChannelSettings",
          },
          __typename: "NotificationSettings",
        },
        __typename: "ConsumerAccount",
      },
      errors: [],
      __typename: "AccountUpdateNotificationSettingsPayload",
    },
    __typename: "Mutation",
  } as AccountDisableNotificationChannelMutation
}

const optimisticEnableCategoryResponse = ({
  notificationSettings,
  accountId,
  category,
}: {
  notificationSettings: NotificationSettings
  accountId: string
  category: string
}) => {
  return {
    accountEnableNotificationCategory: {
      account: {
        id: accountId,
        notificationSettings: {
          push: {
            enabled: true,
            disabledCategories: notificationSettings.push.disabledCategories.filter(
              (c) => c !== category,
            ),
            __typename: "NotificationChannelSettings",
          },
          __typename: "NotificationSettings",
        },
        __typename: "ConsumerAccount",
      },
      errors: [],
      __typename: "AccountUpdateNotificationSettingsPayload",
    },
    __typename: "Mutation",
  } as AccountEnableNotificationCategoryMutation
}

const optimisticDisableCategoryResponse = ({
  notificationSettings,
  accountId,
  category,
}: {
  notificationSettings: NotificationSettings
  accountId: string
  category: string
}) => {
  return {
    accountDisableNotificationCategory: {
      account: {
        id: accountId,
        notificationSettings: {
          push: {
            enabled: true,
            disabledCategories: [
              ...notificationSettings.push.disabledCategories,
              category,
            ],
            __typename: "NotificationChannelSettings",
          },
          __typename: "NotificationSettings",
        },
        __typename: "ConsumerAccount",
      },
      errors: [],
      __typename: "AccountUpdateNotificationSettingsPayload",
    },
    __typename: "Mutation",
  } as AccountDisableNotificationCategoryMutation
}
