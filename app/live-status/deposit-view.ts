// A Spark SDK deposit, as the live status reads it.
/* eslint-disable camelcase -- the *_Tags enums are the Spark SDK's own names. */
import {
  DepositClaimError_Tags,
  type DepositInfo,
} from "@breeztech/breez-sdk-spark-react-native"

import type { SparkDepositView } from "./flight-trackers"

/**
 * A fee over the limit is not a failure: the deposit waits for the person's
 * choice (deposit-watcher.tsx). Any other claim error is.
 */
export const toDepositView = (deposit: DepositInfo): SparkDepositView => {
  const error = deposit.claimError
  const feeSats =
    error?.tag === DepositClaimError_Tags.MaxDepositClaimFeeExceeded
      ? Number(error.inner.requiredFeeSats)
      : undefined
  return {
    id: deposit.txid + ":" + String(deposit.vout),
    txid: deposit.txid,
    sats: Number(deposit.amountSats),
    isMature: deposit.isMature,
    claimFailed: error !== undefined && feeSats === undefined,
    feeSats,
  }
}
