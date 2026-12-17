import RwaBearers from './RwaBearers'
import RwaEvents from './RwaEvents'
import RwaNotices from './RwaNotices'
import RwaReports from './RwaReports'

/** What the association publishes. Everyone signed in and verified reads it; only admins edit. */
export default function RwaPage({ isAdmin }: { isAdmin: boolean }) {
  return (
    <>
      <RwaBearers isAdmin={isAdmin} />
      <RwaEvents isAdmin={isAdmin} />
      <RwaNotices isAdmin={isAdmin} />
      <RwaReports isAdmin={isAdmin} />
    </>
  )
}
