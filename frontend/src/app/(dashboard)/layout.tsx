'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AuthGuard } from '@/components/auth-guard';
import { useAuth } from '@/lib/auth-context';
import { sanitizeHttpUrl } from '@/lib/brand-theme';
import { TeamBrandProvider, useTeamBrand } from '@/lib/brand-theme-context';
import { NavProvider, useNav } from '@/lib/nav-context';

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { teams, selectedTeam, selectTeam } = useNav();
  const { brandProfile } = useTeamBrand();

  const activeBrand =
    brandProfile?.configured && brandProfile.teamDisplayName ? brandProfile : null;
  const safeLogoUrl = sanitizeHttpUrl(activeBrand?.logoUrl);

  const linkClasses = (href: string, exact = true) => {
    const isActive = exact ? pathname === href : pathname.startsWith(href);
    return `block px-3 py-2.5 rounded-lg text-sm ${
      isActive
        ? 'bg-gray-700 text-white font-medium'
        : 'text-gray-300 hover:bg-gray-800 hover:text-white'
    }`;
  };

  const handleTeamChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const teamId = e.target.value;
    if (!teamId) {
      selectTeam(null);
      return;
    }
    const team = teams.find((t) => t.teamId === teamId);
    if (team) {
      selectTeam(team);
      router.push(`/teams/${team.teamId}`);
      onNavigate?.();
    }
  };

  const teamSubItems = selectedTeam
    ? [
        { label: 'Roster', href: `/teams/${selectedTeam.teamId}/roster` },
        { label: 'Coaches', href: `/teams/${selectedTeam.teamId}/coaches` },
        { label: 'Squads', href: `/teams/${selectedTeam.teamId}/groups` },
        { label: 'Ride Groups', href: `/teams/${selectedTeam.teamId}/ride-groups` },
        { label: 'Time Trials', href: `/teams/${selectedTeam.teamId}/time-trials` },
        { label: 'Skills', href: `/teams/${selectedTeam.teamId}/skills` },
        { label: 'Challenges', href: `/teams/${selectedTeam.teamId}/challenges` },
        { label: 'Branding & Hub', href: `/teams/${selectedTeam.teamId}/branding` },
      ]
    : [];

  return (
    <div className="flex flex-col h-full">
      <div
        className="p-4 border-b border-gray-700 flex items-center justify-between gap-2"
        style={
          activeBrand
            ? { borderBottomColor: 'var(--brand-primary, #374151)' }
            : undefined
        }
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {safeLogoUrl && (
            <img
              src={safeLogoUrl}
              alt={`${activeBrand?.teamDisplayName ?? 'Team'} logo`}
              className="h-8 w-8 rounded-md object-contain bg-white/95 p-0.5 shrink-0"
            />
          )}
          <div className="min-w-0">
            <h1 className="text-lg font-bold truncate">
              {activeBrand ? activeBrand.teamDisplayName : 'SquadLogic'}
            </h1>
            {activeBrand && (
              <p className="text-[11px] text-gray-400 truncate">Powered by SquadLogic</p>
            )}
          </div>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="md:hidden rounded-lg px-2.5 py-1.5 text-sm text-gray-300 hover:bg-gray-800 hover:text-white"
          >
            Close
          </button>
        )}
      </div>

      <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
        <Link href="/dashboard" onClick={onNavigate} className={linkClasses('/dashboard')}>
          Dashboard
        </Link>

        <Link href="/teams" onClick={onNavigate} className={linkClasses('/teams')}>
          Teams
        </Link>

        {/* Team selector */}
        <div className="pt-1 pb-1">
          <select
            aria-label="Select team"
            value={selectedTeam?.teamId ?? ''}
            onChange={handleTeamChange}
            className="w-full bg-gray-800 text-gray-300 text-sm rounded-lg px-3 py-2 border border-gray-700 focus:outline-none focus:border-gray-500"
          >
            <option value="">Select a team...</option>
            {teams.map((team) => (
              <option key={team.teamId} value={team.teamId}>
                {team.name}
              </option>
            ))}
          </select>
        </div>

        {/* Team sub-items (only when a team is selected) */}
        {selectedTeam && (
          <div className="ml-3 space-y-1">
            {teamSubItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={linkClasses(item.href)}
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}

        <Link href="/athletes" onClick={onNavigate} className={linkClasses('/athletes')}>
          Athletes
        </Link>

        <Link href="/coaches" onClick={onNavigate} className={linkClasses('/coaches')}>
          Coaches
        </Link>

        <Link href="/schedule" onClick={onNavigate} className={linkClasses('/schedule')}>
          Schedule &amp; Plans
        </Link>

        <Link href="/trailhead" onClick={onNavigate} className={linkClasses('/trailhead')}>
          Trailhead Check-In
        </Link>

        <Link
          href="/communications"
          onClick={onNavigate}
          className={linkClasses('/communications')}
        >
          Communications
        </Link>

        <Link href="/strava" onClick={onNavigate} className={linkClasses('/strava')}>
          Strava Sync
        </Link>

        <Link href="/race-day" onClick={onNavigate} className={linkClasses('/race-day', false)}>
          Race Day
        </Link>
      </nav>

      {user && (
        <div className="p-4 border-t border-gray-700">
          <div className="text-sm text-gray-400 mb-1 truncate">{user.email}</div>
          <div className="text-xs text-gray-500 mb-3">{user.role}</div>
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              void signOut();
            }}
            className="w-full min-h-[44px] text-left px-3 py-2 text-sm text-gray-300 hover:bg-gray-800 hover:text-white rounded-lg"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

function ResponsiveShell({ children }: { children: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { brandProfile, cssVariables } = useTeamBrand();

  const activeBrand =
    brandProfile?.configured && brandProfile.teamDisplayName ? brandProfile : null;
  const safeLogoUrl = sanitizeHttpUrl(activeBrand?.logoUrl);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  return (
    <div
      className="min-h-screen flex flex-col md:flex-row bg-gray-50"
      style={cssVariables}
    >
      {/* Mobile Top Header for iOS/Android PWA */}
      <header className="md:hidden sticky top-0 z-30 bg-gray-900 text-white px-4 py-3 flex items-center justify-between gap-2 border-b border-gray-800">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-sidebar-drawer"
          aria-label="Open navigation menu"
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg bg-gray-800 px-3 text-sm font-semibold text-gray-100 hover:bg-gray-700 shrink-0"
        >
          Menu
        </button>
        <Link
          href="/trailhead"
          className="flex items-center gap-2 min-w-0 text-base font-bold tracking-tight"
        >
          {safeLogoUrl && (
            <img
              src={safeLogoUrl}
              alt=""
              className="h-6 w-6 rounded object-contain bg-white/95 p-0.5 shrink-0"
            />
          )}
          <span className="truncate">
            {activeBrand ? activeBrand.teamDisplayName : 'SquadLogic'}
          </span>
        </Link>
        <Link
          href="/trailhead"
          className="min-h-[40px] inline-flex items-center rounded-lg brand-primary-surface px-3 text-xs font-semibold hover:opacity-90 shrink-0"
        >
          Trailhead
        </Link>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 flex"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="fixed inset-0 bg-black/50" aria-hidden="true" />
          <aside
            id="mobile-sidebar-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="relative z-10 w-72 max-w-[85vw] bg-gray-900 text-white min-h-full shadow-xl"
          >
            <SidebarContent onNavigate={() => setMobileMenuOpen(false)} />
          </aside>
        </div>
      )}

      {/* Desktop Fixed Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 bg-gray-900 text-white flex-col min-h-screen">
        <SidebarContent />
      </aside>

      <main className="flex-1 p-4 sm:p-6 md:p-8 bg-gray-50 min-w-0">
        {children}
      </main>
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <NavProvider>
        <TeamBrandProvider>
          <ResponsiveShell>{children}</ResponsiveShell>
        </TeamBrandProvider>
      </NavProvider>
    </AuthGuard>
  );
}
