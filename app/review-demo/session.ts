import AsyncStorage from "@react-native-async-storage/async-storage"
import { DEMO_PHONE, demoAccess } from "./book"
import { DemoRepository } from "./repository"

// This store contains sample data only. It never issues an authentication token.
export const reviewWallet = new DemoRepository(AsyncStorage)

export async function openReviewWallet(phone: string, code: string) {
  if (phone !== DEMO_PHONE || !demoAccess(phone, code)) return false
  await reviewWallet.start()
  return true
}
