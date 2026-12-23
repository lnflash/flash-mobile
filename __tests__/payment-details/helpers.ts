import { WalletCurrency } from "@app/graphql/generated"
import {
  ConvertMoneyAmount,
  GetFeeParams,
  PaymentDetail,
  SendPaymentMutationParams,
} from "@app/screens/send-bitcoin-screen/payment-details"
import {
  ZeroBtcMoneyAmount,
  toBtcMoneyAmount,
  toUsdMoneyAmount,
} from "@app/types/amounts"

export const convertMoneyAmountMock: ConvertMoneyAmount = (amount, currency) => {
  return {
    amount: amount.amount,
    currency,
    currencyCode: currency,
  }
}

export const zeroAmount = ZeroBtcMoneyAmount

export const btcTestAmount = toBtcMoneyAmount(1232)

export const usdTestAmount = toUsdMoneyAmount(3212)

export const testAmount = toBtcMoneyAmount(100)

export const btcSendingWalletDescriptor = {
  currency: WalletCurrency.Btc,
  id: "testwallet",
}

export const usdSendingWalletDescriptor = {
  currency: WalletCurrency.Usd,
  id: "testwallet",
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CreateFunctionWithSpyParams<T extends (...args: any) => any> = {
  spy: jest.SpyInstance<ReturnType<T>, Parameters<T>>
  defaultParams: Parameters<T>[0]
  creatorFunction: T
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CreateFunctionWithSpy = <T extends (...args: any) => any>() => (
  params: CreateFunctionWithSpyParams<T>,
) => void

export const expectCannotSetAmount = (paymentDetails: PaymentDetail<WalletCurrency>) => {
  expect(paymentDetails.canSetAmount).toBeFalsy()
  expect(paymentDetails.setAmount).toBeUndefined()
}

export const expectDestinationSpecifiedMemoCannotSetMemo = <T extends WalletCurrency>(
  paymentDetails: PaymentDetail<T>,
  destinationSpecifiedMemo: string,
) => {
  expect(paymentDetails.canSetMemo).toBeFalsy()
  expect(paymentDetails.setMemo).toBeUndefined()
  expect(paymentDetails.memo).toEqual(destinationSpecifiedMemo)
}

export const expectCannotGetFee = (paymentDetails: PaymentDetail<WalletCurrency>) => {
  expect(paymentDetails.canGetFee).toBeFalsy()
  expect(paymentDetails.getFee).toBeUndefined()
}

export const expectCannotSendPayment = (
  paymentDetails: PaymentDetail<WalletCurrency>,
) => {
  expect(paymentDetails.canSendPayment).toBeFalsy()
  expect(paymentDetails.sendPaymentMutation).toBeUndefined()
}

export const getTestSetMemo: CreateFunctionWithSpy = () => (params) => {
  const { defaultParams, creatorFunction, spy } = params
  const senderSpecifiedMemo = "sender memo"
  const paymentDetails = creatorFunction(defaultParams)

  if (!paymentDetails.canSetMemo) throw new Error("Memo is unable to be set")
  paymentDetails.setMemo(senderSpecifiedMemo)

  const lastCall = spy.mock.lastCall && spy.mock.lastCall[0]
  expect(lastCall).toEqual({ ...defaultParams, senderSpecifiedMemo })
}

export const getTestSetAmount: CreateFunctionWithSpy = () => (params) => {
  const { defaultParams, creatorFunction, spy } = params
  const paymentDetails = creatorFunction(defaultParams)
  const unitOfAccountAmount = {
    amount: 100,
    currency: WalletCurrency.Btc,
  }
  if (!paymentDetails.canSetAmount) throw new Error("Amount is unable to be set")
  paymentDetails.setAmount(unitOfAccountAmount)
  const lastCall = spy.mock.lastCall && spy.mock.lastCall[0]
  expect(lastCall).toEqual({ ...defaultParams, unitOfAccountAmount })
}

export const getTestSetSendingWalletDescriptor: CreateFunctionWithSpy =
  () => (params) => {
    const { defaultParams, creatorFunction, spy } = params
    const paymentDetails = creatorFunction(defaultParams)
    const sendingWalletDescriptor = {
      currency: WalletCurrency.Btc,
      id: "newtestwallet",
    }
    paymentDetails.setSendingWalletDescriptor(sendingWalletDescriptor)
    const lastCall = spy.mock.lastCall && spy.mock.lastCall[0]
    expect(lastCall).toEqual({ ...defaultParams, sendingWalletDescriptor })
  }

export const createGetFeeMocks = (): GetFeeParams => {
  return {
    lnInvoiceFeeProbe: jest.fn(),
    lnUsdInvoiceFeeProbe: jest.fn(),
    lnNoAmountInvoiceFeeProbe: jest.fn(),
    lnNoAmountUsdInvoiceFeeProbe: jest.fn(),
    onChainTxFee: jest.fn(),
    onChainUsdTxFee: jest.fn(),
    onChainUsdTxFeeAsBtcDenominated: jest.fn(),
  }
}

export const createSendPaymentMocks = (): SendPaymentMutationParams => {
  return {
    // Fixed rather than random so a spec can assert the exact value reaches
    // the mutation input.
    idempotencyKey: "test-idempotency-key",
    // First dispatch of an attempt by default; a spec exercising the retry
    // path overrides this to true.
    attemptIsRetry: false,
    // The gate is scoped per (endpoint, input type), so a spec that wants two
    // backends can vary this one field.
    apiEndpoint: "https://api.test.flashapp.me/graphql",
    // Observed by specs asserting WHICH dispatches went out keyless — the
    // gate must report every un-keyed send so the hook can refuse to
    // auto-retry an attempt the server has no key to replay for.
    onKeylessDispatch: jest.fn(),
    lnInvoicePaymentSend: jest.fn(),
    lnNoAmountInvoicePaymentSend: jest.fn(),
    lnNoAmountUsdInvoicePaymentSend: jest.fn(),
    onChainPaymentSend: jest.fn(),
    onChainUsdPaymentSend: jest.fn(),
    onChainPaymentSendAll: jest.fn(),
    onChainUsdPaymentSendAsBtcDenominated: jest.fn(),
    intraLedgerPaymentSend: jest.fn(),
    intraLedgerUsdPaymentSend: jest.fn(),
  }
}
