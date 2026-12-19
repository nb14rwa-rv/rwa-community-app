import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const files = [
  'src/pages/Directory.tsx',
  'src/components/FilterSheet.tsx',
  'src/lib/useDoorStatus.ts',
  'src/lib/directoryFilter.ts',
  'src/pages/HouseholdDetail.tsx',
  'src/lib/useHouseholds.ts',
  'src/lib/useHouseholdDetail.ts',
  'src/lib/households.ts',
  'src/lib/memberFormat.ts',
  'src/pages/SubscriptionTab.tsx',
  'src/pages/ClaimPaid.tsx',
  'src/pages/ClaimStatus.tsx',
  'src/lib/useHouseholdClaims.ts',
  'src/lib/claims.ts',
  'src/pages/PayQr.tsx',
  'src/lib/useHouseholdFees.ts',
  'src/lib/fees.ts',
  'src/lib/rwa.ts',
  'src/lib/mobileField.ts',
  'src/lib/memberPhone.ts',
  'src/lib/useMemberPhone.ts',
  'src/components/MobileField.tsx',
  'src/pages/PhonePrompt.tsx',
  'src/lib/useRwaRows.ts',
  'src/pages/RwaDocuments.tsx',
  'src/pages/RwaFeed.tsx',
  'src/pages/FeedPost.tsx',
  'src/pages/LatestPost.tsx',
  'src/pages/EventForm.tsx',
  'src/pages/NoticeForm.tsx',
  'src/pages/RwaBearers.tsx',
  'src/pages/RwaPage.tsx',
  'src/lib/rwaImages.ts',
  'src/lib/resizeImage.ts',
  'src/components/ImageField.tsx',
  'src/lib/dashboard.ts',
  'src/lib/useDashboard.ts',
  'src/pages/Dashboard.tsx',
  'src/pages/DonutChart.tsx',
  'src/pages/CollectionsTab.tsx',
  'src/lib/contrast.ts',
  'src/lib/motion.ts',
  'src/lib/useCountUp.ts',
  'src/components/iconData.ts',
  'src/components/Icon.tsx',
  'src/lib/nav.ts',
  'src/lib/keyboard.ts',
  'src/components/TabBar.tsx',
  'src/components/StateMessage.tsx',
]
const banned = ['localStorage', 'sessionStorage', 'indexedDB', 'caches.', 'voter']

for (const file of files) {
  test(`${file} never persists or touches voter data`, () => {
    const text = readFileSync(file, 'utf8')
    for (const word of banned) {
      assert.ok(!text.includes(word), `${file} contains "${word}"`)
    }
  })
}
