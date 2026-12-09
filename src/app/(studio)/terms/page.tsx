import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL } from "@/content/marketing";
import { WELCOME_CREDIT_DAYS } from "@/lib/credits/types";
import { AdOptOutButton } from "@/components/marketing/AdOptOutButton";
import { MarketingFooter } from "@/components/v2/marketing/MarketingFooter";
import { V2MarketingHeader } from "@/components/v2/marketing/V2MarketingHeader";

export const metadata: Metadata = {
  title: "Terms & privacy · Colorful Memories",
  description: "How Colorful Memories uses your information and what it stores in cookies and your browser.",
  alternates: { canonical: "/terms" },
};

// Analytics, advertising, opt-out and IP address / location wording below is a draft for Zach (or counsel) to
// approve. Not legal advice.
const UPDATED = "December 3, 2026";

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <section id={id} className="mt-10 scroll-mt-24">
      <h2 className="text-xl font-semibold text-v2-ink">{title}</h2>
      <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-v2-navy">{children}</div>
    </section>
  );
}

function Table({ rows }: { rows: Array<[string, string, string]> }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200">
      <table className="min-w-full text-sm">
        <thead className="bg-v2-bg-subtle text-left text-xs font-semibold uppercase tracking-wider text-v2-muted">
          <tr>
            <th className="px-4 py-2">Name</th>
            <th className="px-4 py-2">Where</th>
            <th className="px-4 py-2">What it’s for</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(([name, where, why]) => (
            <tr key={name}>
              <td className="px-4 py-2 font-mono text-xs text-v2-ink">{name}</td>
              <td className="px-4 py-2 text-v2-muted">{where}</td>
              <td className="px-4 py-2">{why}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function TermsPage() {
  return (
    <div className="flex flex-1 flex-col lg:min-h-0 lg:overflow-y-auto bg-v2-bg text-v2-ink">
      <V2MarketingHeader />
      <main className="v2-gutter-x mx-auto w-full max-w-3xl py-10 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-wider text-v2-primary">Terms &amp; privacy</p>
        <h1 className="v2-brand-title mt-2 text-3xl text-v2-ink sm:text-4xl">How we use your information</h1>
        <p className="mt-3 text-sm text-v2-muted">Last updated {UPDATED}</p>
        <p className="mt-6 text-[15px] leading-relaxed text-v2-navy">
          Colorful Memories turns your family photos into coloring pages and printed books. This page
          explains, in plain language, what information the app collects, where it goes, and what it
          keeps in cookies and your browser. By using the app you agree to the terms below.
        </p>

        <Section title="What we store about you">
          <p>
            <strong>Your account.</strong> Email address, display name, optional avatar, and a wallet
            balance. Passwords are handled by our sign-in provider (Supabase) and are never visible to us.
          </p>
          <p>
            <strong>Signing in with Google or Facebook.</strong> If you choose to, Google or Facebook tells us
            your name, email address, a link to your profile picture and an account number that only works for
            our app. We use your name as your display name and your email to find or create your account. If
            you don&apos;t have a profile photo with us yet, we keep a small copy of your Google or Facebook
            picture as your avatar; you can remove it any time in Account. We never get your password,
            contacts, friends or posts, and we never post anything for you.
          </p>
          <p>
            <strong>Your photos and coloring pages.</strong> When you are signed in, the photos you upload,
            the coloring pages generated from them, and every revision you make are stored privately in your
            account in our cloud storage. Only you can access them. When you use the studio without an
            account, your photo is sent to Google (see below) only to draw your page, and we don’t keep it. The
            finished pages stay in your browser until you make an account.
          </p>
          <p>
            <strong>Free-use limits.</strong> To limit free use, we keep a one-way scrambled (hashed) form
            of your device’s network address (IP address) for up to a week, for people who aren’t signed in.
          </p>
          <p>
            <strong>Your network address and rough location, without an account.</strong> Each time you make,
            fix or reframe a coloring page without being signed in, we record your IP address with the time,
            the kind of action and what it cost us to run. For newer (IPv6) addresses we keep only the first
            half, which identifies your network rather than your device. Alongside it we keep the approximate
            location our hosting provider (Vercel) works out from the address: country, state or region, city,
            postal code and an approximate map point. That location is usually right to the city, not your
            street, and can be wrong, for example on a mobile network or a VPN. We use this to understand what
            free use costs us, to see where visitors come from, and to spot and stop abuse. Only our own
            staff can see it, and we don’t share or sell it. After 12 months we delete the address and
            location automatically, keeping only what each page cost and when, or sooner if you ask (see
            “Deleting your information”).
          </p>
          <p>
            <strong>Your visits.</strong> Once each time you open the site in a browser, and again when you sign
            in, we record your IP address (only the first half for IPv6), the same approximate location, whether
            you are on a phone, tablet or computer, the page you arrived on, and where you came from (for
            example an ad, a search engine, a link a friend shared or the site that linked to us). If you have an
            account, we link the visit to it, so our staff can see your last known address and location. We use
            this to understand which places and campaigns bring people to Colorful Memories. Only our own staff
            can see it, and we don’t share or sell it. Visits are deleted automatically after 12 months, or
            with your account.
          </p>
          <p>
            <strong>Steps you take before you have an account.</strong> While you use the site without an
            account, we record which steps you take and when: the page you landed on, how far down it you
            scrolled and how long it stayed open, which of our buttons you tapped, whether you opened the
            studio, picked photos (only how many, never the photos or their names) or made a page, and your
            answer if you tap one of the options in our short “what’s holding you back?” question. These steps
            carry a random id kept in your browser, your IP address and the same rough source as your visits.
            If you then create an account, your earlier steps are linked to it. We use this to see where the site
            is confusing and fix it. Only our own staff can see it, and we don’t share or sell it. Steps are
            deleted automatically after 12 months.
          </p>
          <p>
            <strong>What running your account costs.</strong> We add up what your account costs us to run,
            such as AI processing for your pages and storage for your photos, to plan our prices and spending.
            This uses only information we already keep about your account.
          </p>
          <p>
            <strong>Your orders.</strong> Book configuration, the shipping address you enter, order status and
            tracking, and your wallet history.
          </p>
          <p>
            <strong>Screens you open while signed in.</strong> Which part of the app you opened and when, such
            as the studio or a step of the book builder, so we can help when something goes wrong. Codes and
            invite links are not recorded. These are deleted automatically after 12 months, or with your
            account.
          </p>
        </Section>

        <Section title="Who we share it with">
          <p>
            <strong>Google (Gemini).</strong> To turn a photo into a coloring page, the photo is sent to
            Google’s Gemini API for processing. This applies with or without an account. We send only what’s
            needed to draw the page.
          </p>
          <p>
            <strong>Vercel.</strong> Our website runs on Vercel, which sees your IP address on every visit, as
            any web host does, and tells us the approximate location described above.
          </p>
          <p>
            <strong>Lulu.</strong> When you order a printed book, your shipping address, contact email and the
            book’s PDF are sent to Lulu, our print partner, to print and ship it.
          </p>
          <p>
            <strong>Stripe.</strong> Wallet top-ups are handled by Stripe on Stripe’s own checkout page. We
            never see or store your card details — only that a payment succeeded and for how much.
          </p>
          <p>
            <strong>Google Analytics, Meta and Pinterest.</strong> To see which of our ads bring people to the
            site and lead to orders, these companies’ tags run on our pages. They receive which page you
            visited, which ad or link you came from, and when you make a coloring page, tap one of our “Try a free
            coloring page” or sign-up buttons or the email link for businesses, create an account,
            start a book, check out or place an order, with the order’s amount. They also get which of our
            pages you started from (for example gift or birthday). When you place an order we
            also send Meta a scrambled (hashed) copy of your email address so it can match the order to its
            ad. They never receive your photos, coloring pages, album names, captions or anyone’s name.
          </p>
          <p>
            We don’t sell your information for money. Using these advertising tags may count as “selling” or
            “sharing” personal information under some US state privacy laws. You can turn it off below.
          </p>
        </Section>

        <Section title="Your choices">
          <p id="your-choices">
            Choose “Do not sell or share my personal information” to stop the analytics and advertising tags
            on this browser. They stop right away and won’t load again, and orders you place won’t be
            reported to them. We also honor the Global Privacy Control signal if your browser sends it.
          </p>
          <p>
            <AdOptOutButton showOptIn className="text-v2-link" />
          </p>
        </Section>

        <Section title="Cookies">
          <p>We set these cookies ourselves:</p>
          <Table
            rows={[
              ["cm_attr", "Cookie · 30 days", "Which ad or link brought you here (campaign tags only), saved with your account or order when you create one."],
              ["cm_ads_optout", "Cookie · 2 years", "Remembers that you chose not to have your information sold or shared."],
            ]}
          />
          <p>Unless you opt out, our analytics and advertising partners set these:</p>
          <Table
            rows={[
              ["_ga, _ga_*", "Google Analytics · up to 2 years", "Counts visits and tells one visitor from another."],
              ["_fbp, _fbc", "Meta · 90 days", "Links visits and orders to the Facebook or Instagram ad you came from."],
              ["_pin_unauth, _epik, _derived_epik", "Pinterest · up to 1 year", "Links visits and orders to the Pinterest ad you came from."],
            ]}
          />
          <p>
            Sign-in links and password resets may set short-lived cookies from our sign-in provider to
            complete that step. Stripe sets its own cookies on its checkout page, under its own policy.
          </p>
        </Section>

        <Section title="What the app keeps in your browser">
          <p>
            Besides cookies, the app uses your browser’s local storage so it works quickly and remembers a
            few things between visits:
          </p>
          <Table
            rows={[
              ["cm_access_token", "Local storage", "Keeps you signed in. Removed when you sign out."],
              ["cm_refresh_token", "Local storage", "Renews your sign-in quietly so a long visit doesn’t log you out. Removed when you sign out."],
              ["cm_session_hint", "Local storage", "Your name and email, so the app can show them before it finishes loading."],
              ["cm_shipping_address", "Local storage", "The last shipping address you typed, so you don’t re-enter it."],
              ["cm_quote_shipping_zip", "Local storage", "The ZIP used for a price estimate."],
              ["cm_guest_try_free", "Session storage", "Marks that you chose to try the studio without an account. Cleared when the tab closes."],
              ["cm_intent", "Session storage", "Which page you started from (gift, birthday, pets, businesses or story), so the next screens match. Cleared when the tab closes."],
              ["cm_intent_named", "Session storage", "Marks that your first album was named after the page you started from. Cleared when the tab closes."],
              ["cm_book_card_dismissed", "Session storage", "Remembers that you closed the “Turn this into a book” card. Cleared when the tab closes."],
              ["cm_pages_made", "Local storage", "How many coloring pages you’ve made on this device, so we know which is your first."],
              ["cm_save_prompt", "Local storage", "Remembers that you answered “Not now” to saving your pages."],
              ["cm_purchase_tracked:…", "Local storage", "Makes sure each order is reported to our analytics only once."],
              ["cm_fvid", "Local storage", "A random id that ties together the steps you take before you have an account."],
              ["cm_fsid, cm_fonce", "Session storage", "A random id for this tab, and which one-time steps it already recorded. Cleared when the tab closes."],
              ["cm_exit_q", "Local storage", "Remembers that we already asked “what’s holding you back?”, so we never ask twice."],
              ["Studio library", "IndexedDB", "Guests: your photos and coloring pages. Signed in: a local copy of your images so they load without re-downloading."],
            ]}
          />
          <p>You can clear all of this at any time through your browser’s site-data settings.</p>
        </Section>

        <Section title="Deleting your information" id="deleting-your-information">
          <p>
            <strong>Deleting a photo.</strong> When you delete a photo, we permanently delete it from our
            storage, along with every coloring page and version made from it. Any share link to one of its
            pages stops working. This can’t be undone. If a delete doesn’t go through, the photo stays in your
            album and the app tells you, so you can try again.
          </p>
          <p>
            <strong>Deleting an album.</strong> Deleting an album permanently deletes all of its photos and
            coloring pages in the same way. In an album someone has shared with you, you can delete the photos
            you added. The album’s owner can delete any photo in it.
          </p>
          <p>
            <strong>What deleting doesn’t reach.</strong> Some copies are made on purpose and stay after the
            original is deleted:
          </p>
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Books you’ve ordered.</strong> We keep the PDF of each book you order with the order, so
              we can help with reprints and questions about it. For printed books, Lulu also receives a copy to
              print from, under its own policies.
            </li>
            <li>
              <strong>Copies you’ve made.</strong> A year album holds its own copies of the photos and pages
              you put in it. Delete them there too if you want them gone.
            </li>
            <li>
              <strong>Pages you’ve sent.</strong> Anything you’ve emailed to family, or that someone saved
              from a share link before it stopped working, stays with them.
            </li>
            <li>
              <strong>Google.</strong> Photos sent to Google’s Gemini to draw or edit a page are handled under
              Google’s API terms. Deleting a photo here doesn’t change what Google has already received.
            </li>
            <li>
              <strong>Your activity history.</strong> Your account’s activity list keeps a short note that
              you deleted something, including the photo’s file name and album name, until your account is
              deleted.
            </li>
          </ul>
          <p>
            <strong>Network address and location records.</strong> These are deleted automatically after 12
            months. If you used the app without an account and want them removed sooner, email us at{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-v2-link">
              {CONTACT_EMAIL}
            </a>{" "}
            with your IP address (searching “what is my IP” shows it) and roughly when you used the app.
            We’ll remove the address and location from those records. The cost of each page stays, with
            nothing that points to you.
          </p>
          <p>
            <strong>Deleting your account.</strong> Email us at{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-v2-link">
              {CONTACT_EMAIL}
            </a>{" "}
            and we’ll delete your account, every album, photo and coloring page, the book files we kept, and
            your activity history. We keep records of completed purchases where we’re required to.
          </p>
          <p>
            <strong>Disconnecting Google or Facebook.</strong> To stop signing in with one of them, remove
            Colorful Memories in your Google account under Third-party connections, or in Facebook under
            Settings &amp; privacy → Settings → Apps and websites. That only stops the sign-in. To delete your
            account and everything in it, email us as above.
          </p>
        </Section>

        <Section title="Terms of use">
          <p>
            <strong>Who can use the app.</strong> You must be 18 or older to make an account or buy anything.
            Kids are welcome to color the pages, but accounts are for parents and other adults. We don’t
            knowingly collect information from children under 13. If you think a child has given us their
            information, email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-v2-link">
              {CONTACT_EMAIL}
            </a>{" "}
            and we’ll delete it.
          </p>
          <p>
            Only upload photos you have the right to use and that everyone pictured is comfortable sharing.
            Coloring pages are generated by an AI model and may not be perfect; you can edit and regenerate
            them. Printed books are produced by our print partner; delivery times are estimates shown at
            checkout. Wallet balance is non-refundable once applied to an order that has been sent to print.
          </p>
          <p>
            <strong>Sign-up gift.</strong> When a new account confirms its email, we may add free coloring pages
            to its wallet balance as a welcome gift. The gift must be used within {WELCOME_CREDIT_DAYS} days of
            being added. It is used before any money you add yourself, and whatever is left of it after{" "}
            {WELCOME_CREDIT_DAYS} days is removed from your wallet balance. The gift has no cash value and
            can&apos;t be refunded to a card or transferred.
          </p>
          <p>
            <strong>Book packages.</strong> A book package is paid once and belongs to the album it was bought
            for: its included pages, Creative Touch-Ups and printing can only be used in that album, and never for
            other albums, extra pages or shipping. You can cancel a package at any time before you order its
            book. When you do, we return the price you paid minus the pages you already made (each at the
            regular price of one new page) to your wallet balance. Once the book is ordered the package is used and
            can&apos;t be refunded; if that order is canceled, the package can be used or canceled again.
          </p>
          <p>
            <strong>Refunds to your card.</strong> Cancellations and refunds normally go to your wallet balance.
            If you paid by card and would rather have the money back on your card, email us within 14 days of
            paying. We’ll refund whatever you haven’t used yet: an unused book package in full, or the part of a
            wallet top-up you haven’t spent. Pages you already made and books already sent to print can’t be
            refunded this way.
          </p>
          <p>
            <strong>Damaged, misprinted or lost books.</strong> If your printed book arrives damaged, has a
            printing defect (such as torn, smudged, missing or out-of-order pages, or a crooked cover), or
            hasn’t arrived within 10 business days after its latest estimated delivery date, email us within
            30 days of delivery (or of that estimated date) with your order number and a photo of the problem.
            We’ll reprint and reship it for free or, if you’d rather, refund what you paid for that book to your
            card. This doesn’t cover how a page looks when it printed as it appeared in the preview you
            approved, or a wrong shipping address entered at checkout. You can still fix those by editing the
            pages and ordering again.
          </p>
          <p>
            Free use without an account has daily limits. Don’t try to get around them, for example by
            switching networks or using automated tools. We use network addresses, as described above, to
            enforce these limits and may block addresses that abuse the service.
          </p>
          <p>
            We may update this page as the product changes; the date at the top will change when we do.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions about your data? Email{" "}
            <a href={`mailto:${CONTACT_EMAIL}`} className="font-semibold text-v2-link">
              {CONTACT_EMAIL}
            </a>
            .
          </p>
        </Section>

        <p className="mt-12 text-sm text-v2-muted">
          <Link href="/" className="font-semibold text-v2-link">
            ← Back to home
          </Link>
        </p>
      </main>
      <MarketingFooter />
    </div>
  );
}
