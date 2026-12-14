import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark, Card, CardContent } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Privacy Policy — SquadLogic',
  description:
    'How SquadLogic protects adult staff accounts, youth MTB athlete safety records, COPPA 13+ rules, offline caches, and account deletion.',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-[var(--sl-bg)] text-[var(--sl-ink)] pt-safe pb-safe">
      <header className="border-b border-[var(--sl-border)] bg-[var(--sl-surface)]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <Link href="/login" aria-label="SquadLogic home">
            <BrandMark size="md" />
          </Link>
          <nav aria-label="Legal navigation" className="flex items-center gap-4 text-sm">
            <Link
              href="/privacy"
              aria-current="page"
              className="font-semibold text-[var(--sl-pine)]"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              className="text-[var(--sl-ink-muted)] hover:text-[var(--sl-ink)] hover:underline"
            >
              Terms of Service
            </Link>
            <Link
              href="/login"
              className="min-h-[44px] inline-flex items-center rounded-lg bg-[var(--sl-pine)] text-[var(--sl-on-pine)] px-3.5 text-xs font-semibold hover:bg-[var(--sl-pine-hover)]"
            >
              Sign In
            </Link>
          </nav>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--sl-sandstone)]">
            Legal &amp; Data Safety
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--sl-ink)]">
            SquadLogic Privacy Policy
          </h1>
          <p className="text-sm text-[var(--sl-ink-muted)]">
            Effective Date: April 2026 &middot; Applies to SquadLogic Web, Progressive Web App
            (PWA), and Mobile applications.
          </p>
        </div>

        <Card>
          <CardContent className="space-y-6 text-sm leading-relaxed text-[var(--sl-ink)]">
            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                1. Adult Staff &amp; Coach Accounts
              </h2>
              <p>
                SquadLogic is designed for youth mountain biking coaches, ride leaders, team
                managers, and organization administrators. When you register or sign in, we collect
                your name, email address, authentication identifiers, and organization or team role
                assignments so we can enforce least-privilege access across teams.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                2. Youth Athlete Profile, Medical &amp; Emergency Data
              </h2>
              <p>
                Authorized coaches and team administrators may enter youth athlete roster records,
                grade/division details, guardian emergency contacts, allergies, medical conditions,
                and medications solely for practice attendance, trailhead safety, and race-day
                operations. Athlete records are isolated strictly to the owning organization and
                authorized team staff. SquadLogic never sells youth or staff data and never serves
                third-party advertising.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                3. COPPA &amp; Age 13+ Enforcement (Strava &amp; Telemetry)
              </h2>
              <p>
                SquadLogic complies with the Children&apos;s Online Privacy Protection Act (COPPA).
                We do not knowingly collect direct account registrations from children under 13.
                Optional Strava training synchronization enforces a strict 13+ age eligibility
                check before issuing any OAuth connection link, and teams may disable Strava
                synchronization at any time.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                4. Offline Medical Cards &amp; Local Device Caching
              </h2>
              <p>
                Because mountain biking trailheads and race feed zones frequently lack cellular
                service, SquadLogic caches scoped Trailhead packs (including emergency/medical
                cards) and Lap Tapper race sessions in local browser IndexedDB storage. Every local
                cache record is strictly scoped by user, organization, and team. Trailhead medical
                caches automatically expire after 24 hours, and all local offline caches are wiped
                automatically when you sign out, when team access is revoked, or when you delete
                your account.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                5. Third-Party Service Providers
              </h2>
              <ul className="list-disc pl-5 space-y-1.5 text-[var(--sl-ink-muted)]">
                <li>
                  <strong className="text-[var(--sl-ink)]">Amazon Web Services (Cognito, DynamoDB, SES):</strong>{' '}
                  Authentication, encrypted cloud storage, and transactional team notifications.
                </li>
                <li>
                  <strong className="text-[var(--sl-ink)]">Google Sign-In (OAuth):</strong>{' '}
                  Optional federated login for adult staff accounts.
                </li>
                <li>
                  <strong className="text-[var(--sl-ink)]">Strava:</strong> Optional training mileage
                  and elevation sync for eligible 13+ athletes who explicitly authorize connection.
                </li>
                <li>
                  <strong className="text-[var(--sl-ink)]">Microsoft Teams &amp; Slack:</strong>{' '}
                  Optional team-configured webhook announcements and practice/race notifications.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                6. Account Deletion &amp; Your Data Rights
              </h2>
              <p>
                You may permanently delete your SquadLogic account at any time directly inside the
                app by visiting{' '}
                <Link
                  href="/settings/account"
                  className="text-[var(--sl-pine)] font-semibold hover:underline"
                >
                  Account Settings (/settings/account)
                </Link>
                , opening the <strong>Danger Zone</strong> section, clicking{' '}
                <strong>Delete Account</strong>, and confirming with <code>DELETE</code>.
              </p>
              <p>
                Account deletion immediately revokes your active team access, unlinks your user
                account from coach roster profiles, signs out active sessions, deletes your login
                account in AWS Cognito, and clears all offline Trailhead and Lap Tapper data stored
                on your device. If you are the sole Organization Admin of an organization, you will
                be prompted to promote another Organization Admin before deleting your account so
                team safety records are not orphaned. You may also request deletion or data export
                assistance by emailing{' '}
                <a
                  href="mailto:privacy@squadlogic.io"
                  className="text-[var(--sl-pine)] font-semibold hover:underline"
                >
                  privacy@squadlogic.io
                </a>
                .
              </p>
            </section>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
