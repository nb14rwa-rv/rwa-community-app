import { Link } from 'react-router-dom'

// Contact shown at the bottom of the policy.
const CONTACT_EMAIL = 'nb14.rwa@gmail.com'

export default function Privacy() {
  return (
    <div className="prose">
      <section className="card surface">
        <h1>Privacy policy</h1>
        <p className="muted">NB 14th Block RWA community app · Nagarabhavi 2nd Stage, 14th Block, Bengaluru</p>
        <p>
          This app is run by volunteers of the Nagarabhavi 2nd Stage 14th Block Residents' Welfare Association
          (RWA) for the residents of the block. It is open source. This page explains what the app stores about you
          and who can see it.
        </p>
      </section>

      <section className="card surface">
        <h2>What we store</h2>
        <ul>
          <li>
            <strong>From Google sign-in:</strong> your name, email address and Google account identifier. We use Google
            only to confirm who you are. We do not read your email, contacts, files or anything else in your Google account.
          </li>
          <li>
            <strong>Your invite:</strong> the committee sends you a personal, single-use link (or shows a QR code) that
            connects your sign-in to your entry in the RWA's list. We keep when it was sent and used, never the link itself.
          </li>
          <li>
            <strong>Electoral roll details:</strong> the RWA has imported name, age, gender, relative's name and house
            number from the electoral roll for the area, so it can match residents to houses. Age is stored as a date of
            birth (an approximate one, shown as &quot;about 1984&quot;, where only the roll's age was known). It is visible only to
            the person, their household and the committee, never to other residents.
          </li>
          <li>
            <strong>RWA membership and fees:</strong> your membership type, whether your fees are paid, and payment
            references and dates. For cash payments, the paper receipt number and the name of the person who received the cash.
          </li>
          <li>
            <strong>Event accounts:</strong> donations to an event or to general funds, and the association's expenses
            on them. Bills, vouchers and quotations for those expenses may be kept as PDF or image files in a private
            Google Drive folder owned by the RWA. Only the committee can open them, through this app, and they are
            never shared by link. Residents see only an event's totals (collected, spent, balance), never names, doors
            or bills.
          </li>
          <li>
            <strong>Changes to your details:</strong> residents' details are changed by the committee on request.
          </li>
          <li>
            <strong>"Just this phone" sign-in:</strong> keeps you signed in on that phone only. Clearing the browser's
            data on that phone signs you out, and you will need a new invite link. This option uses Cloudflare
            Turnstile, a check that blocks bots.
          </li>
          <li>
            <strong>Activity log:</strong> a record of important actions, such as payments being recorded or reversed
            and administrators being added or removed, so the committee can be held to account.
          </li>
        </ul>
      </section>

      <section className="card surface">
        <h2>Who can see what</h2>
        <ul>
          <li>
            <strong>Resident directory:</strong> verified residents see only name and house number. The committee
            decides, at your request, whether your phone number is shown in the directory, and can take your house out
            of the public door-number lookup if you ask.
          </li>
          <li>
            <strong>Mobile number:</strong> optional. The committee uses it only for calls and WhatsApp about the
            association. Others see it only if you switch on "Show phone number" for the directory.
          </li>
          <li>
            <strong>Occupation and blood group:</strong> optional, never required. Visible only to you, your household
            and the committee. They appear in the resident directory only if you (or an adult in your household for a
            relative who has not signed in) switch on listing your occupation, or listing you as an emergency blood
            donor with a mobile number. Blood donors must be 18 or over. Switch it off any time and the entry goes at once.
          </li>
          <li>
            <strong>Age, gender and relatives' names:</strong> visible only to you, the people in your household and
            RWA administrators.
          </li>
          <li>
            <strong>Services directory:</strong> optional. If you list what you do (for example a doctor, electrician or
            software company), your business name, description and the contact number you type are shown to signed-in
            residents of this community only, never to the public. You can edit or remove your listing at any time, and
            the committee can hide a listing that breaks the rules.
          </li>
          <li>
            <strong>Fees:</strong> residents see only whether their own house is paid or to pay, never amounts. To-pay
            status is not shown in the directory.
          </li>
          <li>
            <strong>Administrators:</strong> committee members the RWA has chosen to run the app. Only the
            association's own account can add or remove an administrator, and every such change is logged.
            Administrators can see and change resident, fee and payment records.
          </li>
          <li>
            <strong>Everyone else:</strong> people who are not signed in, or who have not been verified as residents,
            cannot see resident details.
          </li>
        </ul>
      </section>

      <section className="card surface">
        <h2>What we do not do</h2>
        <ul>
          <li>We do not sell or share your data with advertisers or other third parties.</li>
          <li>We do not show ads or use analytics or tracking services.</li>
          <li>We do not track visitors. This is not a gate or visitor-management app.</li>
        </ul>
      </section>

      <section className="card surface">
        <h2>Where it is kept</h2>
        <p>
          Data is stored in a Supabase database in India (Mumbai region). The website is served by Cloudflare. Your
          sign-in session is kept in your browser's local storage so you stay signed in; clear it by signing out.
          Event bills and similar documents, where the committee has uploaded them, are kept in the RWA's own Google
          Drive account. That account is used only for those files; the app has no access to anything else in it.
        </p>
      </section>

      <section className="card surface">
        <h2>Your data</h2>
        <p>
          To correct or remove your details, ask the committee. Records of fees and payments may be kept as part of the
          RWA's accounts. When a plot is sold, the previous owner's life membership ends and the new owner registers again.
        </p>
        {CONTACT_EMAIL && (
          <p>
            Contact: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        )}
      </section>

      <p className="muted">
        <Link to="/">Back to the app</Link>
      </p>
    </div>
  )
}
