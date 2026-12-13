'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AuthGuard } from '@/components/auth-guard';
import { useAuth } from '@/lib/auth-context';
import { sanitizeHttpUrl } from '@/lib/brand-theme';
import { TeamBrandProvider, useTeamBrand } from '@/lib/brand-theme-context';
import { NavProvider, useNav } from '@/lib/nav-context';
import {
  ORGANIZATION_NAV_ITEMS,
  buildTeamWorkspaceNavItems,
  resolveTeamSwitchPath,
} from '@/lib/team-navigation';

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
    const isActive = exact
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);
    return `block px-3 py-2 rounded-lg text-sm ${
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
      router.push(resolveTeamSwitchPath(pathname, team.teamId));
      onNavigate?.();
    }
  };

  const teamWorkspaceItems = selectedTeam
    ? buildTeamWorkspaceNavItems(selectedTeam.teamId)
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

      <nav className="flex-1 p-4 space-y-5 overflow-y-auto" aria-label="Main navigation">
        {/* Organization Section */}
        <section aria-label="Organization" className="space-y-1">
          <h2 className="px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            Organization
          </h2>
          {ORGANIZATION_NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              className={linkClasses(item.href, item.exact ?? true)}
            >
              {item.label}
            </Link>
          ))}
        </section>

        {/* Team Workspace Section */}
        <section
          aria-label="Team Workspace"
          className="space-y-2 border-t border-gray-800 pt-4"
        >
          <h2 className="px-3 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
            Team Workspace
          </h2>

          <div className="px-1">
            <select
              aria-label="Select team"
              value={selectedTeam?.teamId ?? ''}
              onChange={handleTeamChange}
              className="w-full bg-gray-800 text-gray-200 text-sm rounded-lg px-3 py-2 border border-gray-700 focus:outline-none focus:border-gray-500"
            >
              <option value="">Select a team...</option>
              {teams.map((team) => (
                <option key={team.teamId} value={team.teamId}>
                  {team.name}
                </option>
              ))}
            </select>
          </div>

          {selectedTeam ? (
            <div className="space-y-0.5">
              {teamWorkspaceItems.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={linkClasses(item.href, item.exact ?? true)}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          ) : (
            <p className="px-3 py-2 text-xs text-gray-400">
              Choose a team above to open its workspace tools.
            </p>
          )}
        </section>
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
  const { selectedTeam } = useNav();
  const { brandProfile, cssVariables } = useTeamBrand();

  const activeBrand =
    brandProfile?.configured && brandProfile.teamDisplayName ? brandProfile : null;
  const safeLogoUrl = sanitizeHttpUrl(activeBrand?.logoUrl);
  const trailheadHref = selectedTeam
    ? `/teams/${selectedTeam.teamId}/trailhead`
    : '/trailhead';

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
          href={trailheadHref}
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
          href={trailheadHref}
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
