import RwaBearers from './RwaBearers'
import RwaFeed from './RwaFeed'
import RwaDocuments from './RwaDocuments'

/** What the association publishes. Everyone signed in and verified reads it; only admins edit. */
export default function RwaPage({ isAdmin }: { isAdmin: boolean }) {
  return (
    <>
      <RwaBearers isAdmin={isAdmin} />
      <RwaFeed isAdmin={isAdmin} />
      <RwaDocuments isAdmin={isAdmin} />
    </>
  )
}
