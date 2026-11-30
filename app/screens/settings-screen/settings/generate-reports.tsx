import { useState } from "react"

import ReportModal from "@app/components/reports-modal/reports-modal"
import { useI18nContext } from "@app/i18n/i18n-react"
import { SettingsRow } from "../row"

export const GenerateReportsSetting = ({ onPress }: { onPress: () => void }) => {
  const { LL } = useI18nContext()
  return <SettingsRow title={LL.reports.title()} leftIcon="document" action={onPress} />
}

// This sheet renders inline on Android and needs the full Settings viewport.
export const SettingsReportSheet = ({ close }: { close: () => void }) => {
  const [today] = useState(() => new Date())
  return (
    <ReportModal
      isVisible
      toggleModal={close}
      from={new Date(today).setHours(0, 0, 0, 0)}
      to={new Date(today).setHours(23, 59, 59, 999)}
    />
  )
}
