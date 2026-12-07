import type { Method, Wallet, Route } from "./book"
export type PageName =
  | "Home"
  | "Activity"
  | "Receipt"
  | "Send"
  | "Receive"
  | "Amount"
  | "Approve"
  | "More"
  | "Settings"
  | "Profile"
  | "Contacts"
  | "Chat"
  | "Map"
  | "World map"
  | "Merchant"
  | "Scan"
  | "Flashcard"
  | "Top up"
  | "Cash out"
  | "Exchange"
  | "Rewards"
  | "Bitcoin price"
  | "Security"
  | "Account level"
  | "Bank accounts"
  | "Backup"
  | "Learn"
  | "Reports"
  | "Invite"
  | "Cashback"
  | "Support"
  | "Card tools"
  | "Community"
  | "Payment tools"
  | "Wallet preferences"
  | "Wallet recovery"
export type Page = {
  name: PageName
  id?: number
  method?: Method
  wallet?: Wallet
  rail?: Route
  peer?: string
  other?: Wallet
  amount?: number
}
export type Nav = (page: Page) => void
