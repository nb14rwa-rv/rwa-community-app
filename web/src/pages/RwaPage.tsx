import RwaBearers from './RwaBearers'
import RwaFeed from './RwaFeed'
import RwaReports from './RwaReports'

/** What the association publishes. Everyone signed in and verified reads it; only admins edit. */
export default function RwaPage({ isAdmin }: { isAdmin: boolean }) {
  return (
    <>
      <RwaFeed isAdmin={isAdmin} />
      <RwaBearers isAdmin={isAdmin} />
      <RwaReports isAdmin={isAdmin} />
    </>
  )
}
