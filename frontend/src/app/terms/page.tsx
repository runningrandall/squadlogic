import type { Metadata } from 'next';
import Link from 'next/link';
import { BrandMark, Card, CardContent } from '@/components/ui';

export const metadata: Metadata = {
  title: 'Terms of Service — SquadLogic',
  description:
    'Terms of Service governing authorized staff use, NICA & SafeSport youth safety expectations, acceptable use, and account termination on SquadLogic.',
};

export default function TermsOfServicePage() {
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
              className="text-[var(--sl-ink-muted)] hover:text-[var(--sl-ink)] hover:underline"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              aria-current="page"
              className="font-semibold text-[var(--sl-pine)]"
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
            Legal &amp; Platform Terms
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[var(--sl-ink)]">
            SquadLogic Terms of Service
          </h1>
          <p className="text-sm text-[var(--sl-ink-muted)]">
            Effective Date: April 2026 &middot; Applies to all organizations, teams, and staff
            using SquadLogic.
          </p>
        </div>

        <Card>
          <CardContent className="space-y-6 text-sm leading-relaxed text-[var(--sl-ink)]">
            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                1. Authorized Staff Usage
              </h2>
              <p>
                SquadLogic accounts are intended for adult team directors, coaches, ride leaders,
                and authorized organization staff managing youth mountain biking teams. By creating
                or using an account, you represent that you are at least 18 years of age (or an
                authorized adult volunteer/staff member) and have permission from your club,
                school, or league to manage team operational records.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                2. NICA &amp; SafeSport Youth Safety Standards
              </h2>
              <p>
                Coaches and organizations remain solely responsible for maintaining current NICA
                coach licensing, background checks, first-aid/CPR certifications, SafeSport
                training, rider-to-leader trailhead ratios, and official league incident reporting
                in PitZone. SquadLogic provides offline trailhead check-in, emergency/medical card
                reference, and practice planning tools as an operational aid and does not replace
                emergency medical services (911) or official league safety protocols.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                3. Acceptable Use &amp; Confidentiality
              </h2>
              <ul className="list-disc pl-5 space-y-1.5 text-[var(--sl-ink-muted)]">
                <li>
                  Protect youth athlete medical, emergency contact, and roster records as strictly
                  confidential team safety data.
                </li>
                <li>
                  Do not share account credentials, bypass organization or team role boundaries, or
                  export athlete information for commercial solicitation.
                </li>
                <li>
                  Sign out of shared trailhead devices immediately after practice or race day so
                  local offline medical caches are cleared.
                </li>
              </ul>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                4. Account Termination &amp; Self-Service Deletion
              </h2>
              <p>
                You may permanently delete your account at any time in{' '}
                <Link
                  href="/settings/account"
                  className="text-[var(--sl-pine)] font-semibold hover:underline"
                >
                  Account Settings (/settings/account)
                </Link>
                . To prevent organizations from losing administrative control over active youth
                rosters, the last remaining Organization Admin must assign another Organization
                Admin before self-deleting. SquadLogic may suspend or terminate access for
                violations of youth safety, privacy, or security requirements.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="font-display text-xl font-bold text-[var(--sl-ink)]">
                5. Privacy &amp; Contact
              </h2>
              <p>
                Your use of SquadLogic is also governed by our{' '}
                <Link
                  href="/privacy"
                  className="text-[var(--sl-pine)] font-semibold hover:underline"
                >
                  Privacy Policy
                </Link>
                . Questions regarding these terms may be sent to{' '}
                <a
                  href="mailto:support@squadlogic.io"
                  className="text-[var(--sl-pine)] font-semibold hover:underline"
                >
                  support@squadlogic.io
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
