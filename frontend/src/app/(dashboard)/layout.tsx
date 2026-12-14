'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { AuthGuard } from '@/components/auth-guard';
import { BrandMark } from '@/components/ui/brand-mark';
import { useAuth } from '@/lib/auth-context';
import { TeamBrandProvider } from '@/lib/brand-theme-context';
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

  const linkClasses = (href: string, exact = true) => {
    const isActive = exact
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`);
    return `flex items-center min-h-[40px] px-3 py-2 rounded-lg text-sm transition-colors ${
      isActive
        ? 'bg-[#1B5E3F] text-white font-semibold'
        : 'text-[#D5D2C8] hover:bg-[#262B28] hover:text-[#F4F3EE]'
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
      <div className="p-4 border-b border-[#262B28] flex items-center justify-between gap-2">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="min-w-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34A874] rounded-lg"
        >
          <BrandMark variant="inverted" size="md" />
        </Link>
        {onNavigate && (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="md:hidden min-h-[44px] min-w-[44px] rounded-lg px-2.5 py-1.5 text-sm text-[#D5D2C8] hover:bg-[#262B28] hover:text-white"
          >
            Close
          </button>
        )}
      </div>

      <nav className="flex-1 p-4 space-y-5 overflow-y-auto" aria-label="Main navigation">
        {/* Organization Section */}
        <section aria-label="Organization" className="space-y-1">
          <h2 className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#B1B7B3]">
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
          className="space-y-2 border-t border-[#262B28] pt-4"
        >
          <h2 className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[#B1B7B3]">
            Team Workspace
          </h2>

          <div className="px-1">
            <select
              aria-label="Select team"
              value={selectedTeam?.teamId ?? ''}
              onChange={handleTeamChange}
              className="w-full min-h-[44px] bg-[#1C201E] text-[#F4F3EE] text-sm rounded-lg px-3 py-2 border border-[#353C38] focus:outline-none focus:border-[#34A874]"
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
            <p className="px-3 py-2 text-xs text-[#B1B7B3]">
              Choose a team above to open its workspace tools.
            </p>
          )}
        </section>
      </nav>

      {user && (
        <div className="p-4 border-t border-[#262B28] space-y-1.5 pb-safe">
          <div className="px-2 pb-1">
            <div className="text-sm text-[#F4F3EE] font-medium truncate">
              {user.email}
            </div>
            <div className="text-xs text-[#B1B7B3]">{user.role}</div>
          </div>
          <Link
            href="/settings/account"
            onClick={onNavigate}
            className={`w-full min-h-[44px] flex items-center px-3 py-2 text-sm rounded-lg transition-colors ${
              pathname === '/settings/account'
                ? 'bg-[#1B5E3F] text-white font-semibold'
                : 'text-[#D5D2C8] hover:bg-[#262B28] hover:text-white'
            }`}
          >
            Account Settings
          </Link>
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              void signOut();
            }}
            className="w-full min-h-[44px] text-left px-3 py-2 text-sm text-[#D5D2C8] hover:bg-[#262B28] hover:text-white rounded-lg transition-colors"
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
      data-sl-shell="true"
      className="min-h-screen flex flex-col md:flex-row bg-[var(--sl-bg)] text-[var(--sl-ink)]"
    >
      {/* Mobile Top Header for iOS/Android PWA */}
      <header className="md:hidden sticky top-0 z-30 bg-[#131615] text-[#F4F3EE] px-4 py-2.5 pt-safe flex items-center justify-between gap-2 border-b border-[#262B28]">
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-sidebar-drawer"
          aria-label="Open navigation menu"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg bg-[#1C201E] border border-[#353C38] px-3 text-sm font-semibold text-[#F4F3EE] hover:bg-[#262B28] shrink-0"
        >
          Menu
        </button>
        <Link
          href={trailheadHref}
          className="flex items-center gap-2 min-w-0"
        >
          <BrandMark variant="inverted" size="sm" />
        </Link>
        <Link
          href={trailheadHref}
          className="min-h-[44px] inline-flex items-center rounded-lg bg-[#C24A27] text-white px-3.5 text-xs font-semibold hover:bg-[#A23B1D] shrink-0 transition-colors"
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
          <div className="fixed inset-0 bg-black/60" aria-hidden="true" />
          <aside
            id="mobile-sidebar-drawer"
            aria-label="Navigation menu"
            className="relative z-10 w-72 max-w-[85vw] bg-[#131615] text-[#F4F3EE] min-h-full shadow-xl pt-safe"
          >
            <SidebarContent onNavigate={() => setMobileMenuOpen(false)} />
          </aside>
        </div>
      )}

      {/* Desktop Fixed Sidebar */}
      <aside className="hidden md:flex md:w-64 md:shrink-0 bg-[#131615] text-[#F4F3EE] border-r border-[#262B28] flex-col min-h-screen">
        <SidebarContent />
      </aside>

      <main className="flex-1 p-4 sm:p-6 md:p-8 bg-[var(--sl-bg)] text-[var(--sl-ink)] min-w-0 pb-safe">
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
