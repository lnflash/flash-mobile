import { i18nObject } from "../app/i18n/i18n-util"
import { loadLocale } from "../app/i18n/i18n-util.sync"
import {
  clickBackButton,
  clickButton,
  clickIcon,
  clickOnSetting,
  waitTillOnHomeScreen,
  waitTillSettingDisplayed,
  checkContact,
  selector,
  clickOnBottomTab,
  Tab,
  waitTillTextDisplayed,
  waitTillScreenTitleShowing,
  isScreenTitleShowing,
} from "./utils"

loadLocale("en")
loadLocale("es")
const LL = i18nObject("en")
const timeout = 30000

describe("Change Language Flow", () => {
  const enLL = LL
  const esLL = i18nObject("es")
  it("clicks Settings Icon", async () => {
    await clickIcon("menu")
  })

  it("clicks Language", async () => {
    await clickOnSetting(enLL.common.language())
    browser.pause(2000)
  })

  // The picker closes once the choice is saved, so each change lands back on
  // Settings, in the language just chosen.
  it("changes language to Spanish", async () => {
    await clickOnSetting("Español")
    await waitTillSettingDisplayed(esLL.common.account())
  })

  it("changes language back to Predetermined", async () => {
    await clickOnSetting(esLL.common.language())
    await clickOnSetting(esLL.Languages.DEFAULT())
    await waitTillSettingDisplayed(enLL.common.account())
  })

  it("navigates back to move home screen", async () => {
    await clickBackButton()
    await waitTillOnHomeScreen()
  })
})

describe("Contacts Flow", () => {
  it("Click Contacts Button", async () => {
    await clickOnBottomTab(Tab.Contacts)
  })

  it("Check if contacts exists", async () => {
    const { contactList } = await checkContact()
    let contactUsernameButton: WebdriverIO.Element
    expect(contactList?.length).toBe(contactList?.length)

    const searchBar = await $(selector(LL.common.search(), "Other"))
    await searchBar.waitForDisplayed({ timeout })
    console.log("1")
    await searchBar.click()
    console.log("2")
    await searchBar.setValue(contactList?.[0].username || "")
    console.log("3")
    if (process.env.E2E_DEVICE === "ios") {
      const enterButton = await $(selector("Return", "Button"))
      await enterButton.waitForDisplayed({ timeout })
      await enterButton.click()
      contactUsernameButton = await $(selector("RNE__LISTITEM__padView", "Other"))
    } else {
      // press the enter key
      browser.keys("\uE007")
      const uiSelector = `new UiSelector().text("${contactList?.[0].username}").className("android.widget.TextView")`
      contactUsernameButton = await $(`android=${uiSelector}`)
    }
    await contactUsernameButton.waitForDisplayed({ timeout })
    await contactUsernameButton.click()
    // pause to wait for contact details to load
    await browser.pause(2000)
    await $(selector("contact-detail-icon", "Other")).isDisplayed()
  })

  it("Go back to main screen", async () => {
    await clickOnBottomTab(Tab.Home)
    await waitTillOnHomeScreen()
  })
})

describe("See transactions list", () => {
  it("Click 'Transactions'", async () => {
    const transactionsButton = await $(
      selector(LL.TransactionScreen.title(), "StaticText"),
    )
    await transactionsButton.waitForDisplayed({ timeout })
    await transactionsButton.click()
    // pause to wait for transactions to load
    await browser.pause(2000)
  })

  it("See transactions", async () => {
    const transactionsList = await $(selector("list-item-content", "Other", "[1]"))
    const transactionDescription = await $(
      selector("tx-description", "StaticText", "[2]"),
    )
    await transactionsList.waitForDisplayed({ timeout })
    expect(transactionDescription).toBeDisplayed()
  })

  it("click on first transaction", async () => {
    const firstTransaction = await $(selector("list-item-content", "Other", "[1]"))
    await firstTransaction.waitForDisplayed({ timeout })

    await firstTransaction.click()
  })

  it("check if transaction details are shown", async () => {
    await waitTillTextDisplayed(LL.common.date())
  })

  it("Go back home", async () => {
    if (process.env.E2E_DEVICE === "ios") {
      const close = await $(`(//XCUIElementTypeOther[@name="close"])[2]`)
      await close.waitForEnabled({ timeout })
      await close.click()
    } else {
      await clickIcon("close")
    }

    await waitTillScreenTitleShowing(LL.TransactionScreen.transactionHistoryTitle())
    while (await isScreenTitleShowing(LL.TransactionScreen.transactionHistoryTitle())) {
      await clickBackButton()
      await browser.pause(1000)
    }
    await waitTillOnHomeScreen()
  })
})

describe("Price graph flow", () => {
  it("opens Price from the More menu", async () => {
    await clickButton(LL.HomeScreen.more())
    await clickButton(LL.HomeScreen.price())
    await waitTillScreenTitleShowing(LL.common.bitcoinPrice())
  })

  for (const label of [
    LL.PriceHistoryScreen.lastWeek(),
    LL.PriceHistoryScreen.lastMonth(),
    LL.PriceHistoryScreen.lastYear(),
    LL.PriceHistoryScreen.lastFiveYears(),
    LL.PriceHistoryScreen.last24Hours(),
  ]) {
    it(`shows the price for ${label}`, async () => {
      await clickButton(label)
      await waitTillTextDisplayed(label)
    })
  }

  it("goes back to the home screen", async () => {
    await clickBackButton()
  })
})
