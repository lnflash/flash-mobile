import { styleGuideFor } from "@app/rne-theme/style-guide"
import React, { useMemo, useState } from "react"
import { Alert, ScrollView } from "react-native"
import { makeStyles } from "@rneui/themed"
import { StackScreenProps } from "@react-navigation/stack"
import { RootStackParamList } from "@app/navigation/stack-param-lists"

// components
import {
  DropDownField,
  InputField,
  ProgressSteps,
} from "@app/components/account-upgrade-flow"
import { Screen } from "@app/components/screen"
import { PrimaryBtn } from "@app/components/buttons"

// hooks
import { useAccountUpgrade } from "@app/hooks"
import { useI18nContext } from "@app/i18n/i18n-react"

// store
import { useAppDispatch, useAppSelector } from "@app/store/redux"
import { setBankInfo } from "@app/store/redux/slices/accountUpgradeSlice"

// gql
import { AccountLevel, useSupportedBanksQuery } from "@app/graphql/generated"

const accountTypes = [
  { label: "Select account type", value: null },
  { label: "Chequing", value: "Chequing" },
  { label: "Savings", value: "Savings" },
]

const currencies = [
  { label: "Select currency", value: null },
  { label: "USD - US Dollar", value: "usd" },
  { label: "EUR - Euro", value: "eur" },
  { label: "JMD - Jamaican Dollar", value: "jmd" },
  { label: "KYD - Cayman Islands Dollar", value: "kyd" },
  { label: "ANG - Netherlands Antillean Guilder", value: "ang" },
  { label: "XCG - Caribbean Guilder", value: "xcg" },
]

type Props = StackScreenProps<RootStackParamList, "BankInformation">

const BankInformation: React.FC<Props> = ({ navigation }) => {
  const dispatch = useAppDispatch()
  const styles = useStyles()
  const { LL } = useI18nContext()
  const { submitAccountUpgrade } = useAccountUpgrade()

  const [nameErr, setNameErr] = useState<string>()
  const [branchErr, setBranchErr] = useState<string>()
  const [accountTypeErr, setAccountTypeErr] = useState<string>()
  const [currencyErr, setCurrencyErr] = useState<string>()
  const [accountNumErr, setAccountNumErr] = useState<string>()
  const {
    accountType,
    numOfSteps,
    bankInfo: { bankName, bankBranch, bankAccountType, currency, accountNumber },
  } = useAppSelector((state) => state.accountUpgrade)

  const { data } = useSupportedBanksQuery()
  const supportedBanks =
    useMemo(() => {
      return data?.supportedBanks.map((el) => ({ label: el.name, value: el.name }))
    }, [data?.supportedBanks]) || []

  const onPressNext = async () => {
    let hasError = false
    if (accountType === AccountLevel.Three) {
      if (!bankName || bankName.length < 2) {
        setNameErr("Bank name is required")
        hasError = true
      }
      if (!bankBranch || bankBranch.length < 2) {
        setBranchErr("Branch is required")
        hasError = true
      }
      if (!bankAccountType) {
        setAccountTypeErr("Account type is required")
        hasError = true
      }
      if (!currency) {
        setCurrencyErr("Currency is required")
        hasError = true
      }
      if (!accountNumber || accountNumber.length < 4) {
        setAccountNumErr("Account number is required")
        hasError = true
      }
    }

    if (!hasError) {
      const res = await submitAccountUpgrade()
      if (res.success) {
        navigation.navigate("AccountUpgradeSuccess")
      } else if (res.errors?.length) {
        Alert.alert("", res.errors.join(", "))
      }
    }
  }
  const isOptional = accountType === AccountLevel.Two
  return (
    <Screen>
      <ProgressSteps numOfSteps={numOfSteps} currentStep={numOfSteps} />
      <ScrollView style={styles.container}>
        <DropDownField
          label={LL.AccountUpgrade.bankName()}
          placeholder={LL.AccountUpgrade.bankNamePlaceholder()}
          data={supportedBanks}
          value={bankName || ""}
          errorMsg={nameErr}
          isOptional={isOptional}
          onChange={(val) => {
            setNameErr(undefined)
            dispatch(setBankInfo({ bankName: val }))
          }}
        />
        <InputField
          label={LL.AccountUpgrade.bankBranch()}
          placeholder={LL.AccountUpgrade.bankBranchPlaceholder()}
          value={bankBranch}
          errorMsg={branchErr}
          isOptional={isOptional}
          onChangeText={(val) => {
            setBranchErr(undefined)
            dispatch(setBankInfo({ bankBranch: val }))
          }}
          autoCapitalize="words"
        />
        <DropDownField
          label={LL.AccountUpgrade.bankAccountType()}
          placeholder={LL.AccountUpgrade.selectBankAccountType()}
          data={accountTypes}
          value={bankAccountType || ""}
          errorMsg={accountTypeErr}
          isOptional={isOptional}
          onChange={(val) => {
            setAccountTypeErr(undefined)
            dispatch(setBankInfo({ bankAccountType: val }))
          }}
        />
        <DropDownField
          label={LL.AccountUpgrade.currency()}
          placeholder={LL.AccountUpgrade.selectCurrency()}
          data={currencies}
          value={currency || ""}
          errorMsg={currencyErr}
          isOptional={isOptional}
          onChange={(val) => {
            setCurrencyErr(undefined)
            dispatch(setBankInfo({ currency: val }))
          }}
        />
        <InputField
          label={LL.AccountUpgrade.accountNum()}
          placeholder={LL.AccountUpgrade.accountNumPlaceholder()}
          value={accountNumber}
          errorMsg={accountNumErr}
          isOptional={isOptional}
          onChangeText={(val) => {
            setAccountNumErr(undefined)
            dispatch(setBankInfo({ accountNumber: val }))
          }}
          autoCapitalize="words"
          keyboardType="number-pad"
        />
      </ScrollView>
      <PrimaryBtn label={LL.common.next()} btnStyle={styles.btn} onPress={onPressNext} />
    </Screen>
  )
}

export default BankInformation

const useStyles = makeStyles(({ mode }) => {
  const g = styleGuideFor(mode)
  return {
    container: {
      gap: g.space.sm,
      flex: 1,
      paddingVertical: g.space.xl,
      paddingHorizontal: g.space.page,
    },
    btn: {
      marginVertical: 10,
      marginHorizontal: 20,
    },
  }
})
