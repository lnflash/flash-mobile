import React from "react"
import {
  Linking,
  TouchableWithoutFeedback,
  View,
  TouchableOpacity,
  ScrollView,
  Text as NativeText,
} from "react-native"
import { makeStyles, Text, useTheme } from "@rneui/themed"
import { Surface } from "@app/components/style-guide/surface"
import { useStyleGuide } from "@app/rne-theme/style-guide"
import { SgIcon } from "@app/components/style-guide/sg-icon"
import { StackScreenProps } from "@react-navigation/stack"
import Icon from "react-native-vector-icons/Ionicons"
import { useNavigation } from "@react-navigation/native"

// components
import { IconTransaction } from "../../components/icon-transactions"
import { TransactionDate } from "@app/components/transaction-date"
import { WalletSummary } from "@app/components/wallet-summary"
import { GaloyInfo } from "@app/components/atomic/galoy-info"
import { Screen } from "../../components/screen"
import { SwapDetails } from "./SwapDetails"
import { hasSwapDetails } from "@app/types/transaction"
import { getFlashCounterpartyUsername } from "@app/types/transactions"

// hooks
import { useDisplayCurrency } from "@app/hooks/use-display-currency"
import { useI18nContext } from "@app/i18n/i18n-react"
import { useAppConfig } from "@app/hooks"

// utils | types
import { toWalletAmount } from "@app/types/amounts"
import { SettlementVia, useTransactionDetailsQuery } from "@app/graphql/generated"
import { getDescriptionDisplay } from "@app/graphql/transactions"
import { RootStackParamList } from "@app/navigation/stack-param-lists"
import { gql } from "@apollo/client"

gql`
  query transactionDetails($input: TransactionDetailsInput!) {
    transactionDetails(input: $input) {
      errors {
        message
      }
      transactionDetails {
        id
        accountId
        amount
        currency
        status
        type
        createdAt
        updatedAt
        invoice
        paymentHash
        paymentPreimage
        memo
        address
        txid
        vout
        confirmations
        fee
      }
    }
  }
`

type RowProps = {
  entry: string
  value?: string | React.JSX.Element
  __typename?: "SettlementViaIntraLedger" | "SettlementViaLn" | "SettlementViaOnChain"
  content?: React.JSX.Element
}

const Row = ({ entry, value, __typename, content }: RowProps) => {
  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme

  return (
    <View style={styles.rowContainer}>
      <View style={styles.entryContainer}>
        <Text style={styles.entryLabel} type="p2">
          {entry}
        </Text>
        {__typename === "SettlementViaOnChain" && (
          <Icon
            name="open-outline"
            size={16}
            color={colors.primary}
            style={styles.externalIcon}
          />
        )}
      </View>
      {content || (
        <View style={styles.valueContainer}>
          <Text selectable style={styles.valueText} type="p1">
            {value}
          </Text>
        </View>
      )}
    </View>
  )
}

const typeDisplay = (
  instance: SettlementVia,
  LL: ReturnType<typeof useI18nContext>["LL"],
) => {
  switch (instance.__typename) {
    case "SettlementViaOnChain":
      return LL.TransactionDetailScreen.typeOnChain()
    case "SettlementViaLn":
      return LL.TransactionDetailScreen.typeLightning()
    case "SettlementViaIntraLedger":
      return LL.TransactionDetailScreen.typeIntraLedger()
  }
}

const getConfirmationIcon = (confirmations: number) => {
  if (confirmations >= 6) return "shield-checkmark"
  if (confirmations >= 1) return "shield"
  return "time"
}

type ThemeColors = ReturnType<typeof useTheme>["theme"]["colors"]

const getConfirmationColor = (confirmations: number, colors: ThemeColors) => {
  if (confirmations >= 6) return colors.success
  if (confirmations >= 1) return colors.warning
  return colors.grey2
}

type Props = StackScreenProps<RootStackParamList, "transactionDetail">

export const TransactionDetailScreen: React.FC<Props> = ({ route }) => {
  const { tx } = route.params

  const sg = useStyleGuide()
  const styles = useStyles(sg)
  const { colors } = useTheme().theme
  const { galoyInstance } = useAppConfig().appConfig
  const { LL } = useI18nContext()
  const navigation = useNavigation()

  const { formatMoneyAmount, formatCurrency } = useDisplayCurrency()

  const { data: transactionDetailsData } = useTransactionDetailsQuery({
    variables: {
      input: {
        transactionId: tx?.id || "",
      },
    },
    skip: !tx?.id || hasSwapDetails(tx),
  })

  const ibexDetails = transactionDetailsData?.transactionDetails?.transactionDetails

  if (!tx || Object.keys(tx).length === 0)
    return <Text>{LL.TransactionDetailScreen.noTransaction()}</Text>

  const {
    id,
    settlementCurrency,
    settlementAmount,
    settlementDisplayFee,
    settlementDisplayAmount,
    settlementDisplayCurrency,
    settlementFee,
    settlementVia,
    initiationVia,
  } = tx

  const viewInExplorer = (hash: string): Promise<Linking> =>
    Linking.openURL(galoyInstance.blockExplorer + hash)

  const isReceive = tx.direction === "RECEIVE"

  const spendOrReceiveText = isReceive
    ? LL.TransactionDetailScreen.received()
    : LL.TransactionDetailScreen.spent()

  const displayAmount = formatCurrency({
    amountInMajorUnits: settlementDisplayAmount,
    currency: settlementDisplayCurrency,
  })

  const formattedPrimaryFeeAmount = formatCurrency({
    amountInMajorUnits: settlementDisplayFee,
    currency: settlementDisplayCurrency,
  })

  const formattedSettlementFee = formatMoneyAmount({
    moneyAmount: toWalletAmount({
      amount: settlementFee,
      currency: settlementCurrency,
    }),
  })

  const flashUsername = getFlashCounterpartyUsername({
    settlementVia,
    initiationVia,
    flashCounterpartyUsername: tx.flashCounterpartyUsername,
  })

  const onChainTxBroadcasted =
    settlementVia?.__typename === "SettlementViaOnChain" &&
    settlementVia?.transactionHash !== null

  const onChainTxNotBroadcasted =
    settlementVia?.__typename === "SettlementViaOnChain" &&
    settlementVia?.transactionHash === null

  const formattedSecondaryFeeAmount =
    settlementDisplayCurrency === settlementCurrency ? undefined : formattedSettlementFee

  const formattedFeeText =
    formattedPrimaryFeeAmount +
    (formattedSecondaryFeeAmount ? ` (${formattedSecondaryFeeAmount})` : ``)

  const description = getDescriptionDisplay({
    LL,
    tx,
    bankName: galoyInstance.name,
    showMemo: true,
  })

  return (
    <Screen unsafe preset="fixed" backgroundColor={sg.color.page}>
      <View style={styles.closeButtonWrapper}>
        <TouchableOpacity
          style={styles.closeButton}
          accessibilityLabel={LL.common.close()}
          accessibilityRole="button"
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <SgIcon look={sg.headerIcon} name="close" size={sg.size.icon.header} />
        </TouchableOpacity>
      </View>
      <ScrollView style={styles.scrollContent}>
        <Surface
          look={sg.list.surface}
          style={styles.headerBlock}
          contentStyle={styles.headerContent}
        >
          <View style={styles.amountView}>
            <IconTransaction
              isReceive={isReceive}
              walletCurrency={settlementCurrency}
              pending={false}
              onChain={false}
            />
            <Text type="h2" style={styles.spendReceiveText}>
              {spendOrReceiveText}
            </Text>
            <NativeText
              testID="receipt-primary-amount"
              style={styles.displayAmount}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {displayAmount}
            </NativeText>
            {/* Show memo for Lightning or confirmations for onchain */}
            {(ibexDetails?.memo ||
              (settlementVia?.__typename === "SettlementViaOnChain" &&
                ibexDetails?.confirmations !== undefined &&
                ibexDetails?.confirmations !== null)) && (
              <View style={styles.memoContainer}>
                {settlementVia?.__typename === "SettlementViaOnChain" &&
                ibexDetails?.confirmations !== undefined &&
                ibexDetails?.confirmations !== null ? (
                  <>
                    <Icon
                      name={getConfirmationIcon(ibexDetails.confirmations)}
                      size={30}
                      color={getConfirmationColor(ibexDetails.confirmations, colors)}
                      style={styles.memoIcon}
                    />
                    <Text
                      type="p1"
                      style={[
                        styles.memoText,
                        {
                          color: getConfirmationColor(ibexDetails.confirmations, colors),
                        },
                      ]}
                    >
                      {ibexDetails.confirmations === 0
                        ? LL.TransactionDetailScreen.pendingStatus()
                        : `${ibexDetails.confirmations} ${
                            ibexDetails.confirmations === 1
                              ? LL.TransactionDetailScreen.confirmation()
                              : LL.TransactionDetailScreen.confirmations()
                          }`}
                    </Text>
                  </>
                ) : (
                  <>
                    <Icon
                      name="document-text"
                      size={30}
                      color={colors.primary}
                      style={styles.memoIcon}
                    />
                    <Text type="p1" style={styles.memoText}>
                      {ibexDetails?.memo}
                    </Text>
                  </>
                )}
              </View>
            )}
          </View>
        </Surface>

        <Surface
          look={sg.list.surface}
          style={styles.detailsCard}
          contentStyle={styles.detailsContent}
        >
          {onChainTxNotBroadcasted && (
            <View style={styles.txNotBroadcast}>
              <GaloyInfo>{LL.TransactionDetailScreen.txNotBroadcast()}</GaloyInfo>
            </View>
          )}

          <Row
            entry={
              isReceive
                ? LL.TransactionDetailScreen.receivingAccount()
                : LL.TransactionDetailScreen.sendingAccount()
            }
            content={
              <WalletSummary
                amountType={tx.direction}
                settlementAmount={toWalletAmount({
                  amount: Math.abs(settlementAmount),
                  currency: settlementCurrency,
                })}
                txDisplayAmount={settlementDisplayAmount}
                txDisplayCurrency={settlementDisplayCurrency}
              />
            }
          />

          <Row entry={LL.common.date()} value={<TransactionDate {...tx} />} />

          <View style={styles.separator} />

          {(!isReceive || settlementCurrency === "BTC") && (
            <Row entry={LL.common.fees()} value={formattedFeeText} />
          )}

          <Row entry={LL.common.description()} value={description} />

          {flashUsername ? (
            <Row
              entry={
                isReceive
                  ? LL.HomeScreen.receivedFrom({ username: flashUsername })
                  : LL.HomeScreen.sentTo({ username: flashUsername })
              }
              value=""
            />
          ) : (
            settlementVia?.__typename === "SettlementViaIntraLedger" && (
              <Row entry={LL.TransactionDetailScreen.paid()} value={galoyInstance.name} />
            )
          )}

          <Row entry={LL.common.type()} value={typeDisplay(settlementVia, LL)} />

          <View style={styles.separator} />

          {settlementVia?.__typename === "SettlementViaLn" &&
            initiationVia.__typename === "InitiationViaLn" &&
            initiationVia.paymentHash && (
              <Row
                entry={LL.TransactionDetailScreen.hash()}
                value={initiationVia.paymentHash}
              />
            )}

          {settlementVia?.__typename === "SettlementViaLn" &&
            ibexDetails?.paymentPreimage && (
              <Row
                entry={LL.TransactionDetailScreen.preimage()}
                value={ibexDetails.paymentPreimage}
              />
            )}

          {onChainTxBroadcasted &&
            settlementVia?.transactionHash &&
            !hasSwapDetails(tx) && (
              <TouchableWithoutFeedback
                onPress={() => viewInExplorer(settlementVia?.transactionHash || "")}
              >
                <View>
                  <Row
                    entry={LL.TransactionDetailScreen.hash()}
                    value={settlementVia?.transactionHash}
                    __typename={settlementVia?.__typename}
                  />
                </View>
              </TouchableWithoutFeedback>
            )}

          {id && hasSwapDetails(tx) ? (
            <TouchableWithoutFeedback
              onPress={() => Linking.openURL(`https://mempool.space/tx/${id}`)}
            >
              <View>
                <Row
                  entry={LL.TransactionDetailScreen.transactionId()}
                  value={id}
                  __typename="SettlementViaOnChain"
                />
              </View>
            </TouchableWithoutFeedback>
          ) : (
            id && <Row entry={LL.TransactionDetailScreen.transactionId()} value={id} />
          )}
        </Surface>

        {hasSwapDetails(tx) && <SwapDetails transaction={tx} />}
      </ScrollView>
    </Screen>
  )
}

const useStyles = makeStyles(({ colors }, sg: ReturnType<typeof useStyleGuide>) => ({
  closeButtonWrapper: {
    backgroundColor: sg.color.page,
    position: "absolute",
    zIndex: 1,
    top: 0,
    left: 0,
    right: 0,
    padding: 15,
    alignItems: "flex-end",
  },
  closeButton: {
    zIndex: 100,
    width: sg.size.headerButton,
    height: sg.size.headerButton,
    borderRadius: sg.size.headerButton / 2,
    backgroundColor: sg.color.page,
    justifyContent: "center",
    alignItems: "center",
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 5,
  },
  scrollContent: {
    flex: 1,
  },
  headerContent: { padding: sg.space.xl },
  headerBlock: {
    marginTop: sg.size.headerButton + sg.space.page * 2,
    marginBottom: sg.space.lg,
    marginHorizontal: sg.space.page,
  },
  detailsCard: {
    marginHorizontal: sg.space.page,
    marginBottom: sg.space.xxl,
  },
  detailsContent: {
    padding: sg.space.xl,
    gap: sg.space.xs,
  },
  amountView: {
    alignItems: "center",
    paddingVertical: 20,
  },
  spendReceiveText: {
    marginTop: 12,
    marginBottom: sg.space.sm,
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.label.size,
  },
  displayAmount: {
    width: "100%",
    textAlign: "center",
    marginTop: sg.space.xs,
    fontSize: sg.type.balance.size,
    fontFamily: sg.font.bold,
    color: sg.color.text,
  },
  memoContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.grey5,
    borderRadius: 12,
    maxWidth: "90%",
  },
  memoIcon: {
    marginRight: 8,
    color: colors.primary,
  },
  memoText: {
    flex: 1,
    color: colors.primary,
    fontWeight: "600",
    fontSize: 16,
    textAlign: "center",
  },
  rowContainer: {
    paddingVertical: sg.space.sm,
  },
  entryContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: sg.space.xs,
  },
  entryLabel: {
    color: sg.color.textMuted,
    fontFamily: sg.font.medium,
    fontSize: sg.type.caption.size,
  },
  externalIcon: {
    marginLeft: 6,
  },
  valueContainer: {
    minHeight: sg.size.headerButton,
    justifyContent: "center",
  },
  valueText: {
    fontSize: sg.type.label.size,
    fontFamily: sg.font.medium,
    color: sg.color.text,
  },
  txNotBroadcast: {
    marginBottom: 20,
  },
  separator: {
    height: 1,
    backgroundColor: sg.color.divider,
    marginVertical: sg.space.sm,
  },
}))
