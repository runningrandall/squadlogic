'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { clearAllOfflineData } from '@/lib/trailhead-offline-db';
import { clearLapTapperOfflineData } from '@/lib/lap-tapper-offline-db';
import { clearAllLastSelectedTeamIds } from '@/lib/team-selection-storage';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Modal,
  PageHeader,
  ThemeSelector,
} from '@/components/ui';

interface NotificationPreferences {
  weatherAlerts: boolean;
  practiceChanges: boolean;
  urgentAnnouncements: boolean;
  chatMessages: boolean;
}

type NotificationPreferenceKey = keyof NotificationPreferences;

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  weatherAlerts: true,
  practiceChanges: true,
  urgentAnnouncements: true,
  chatMessages: true,
};

const NOTIFICATION_TOGGLES: ReadonlyArray<{
  key: NotificationPreferenceKey;
  id: string;
  label: string;
  description: string;
}> = [
  {
    key: 'weatherAlerts',
    id: 'pref-weather-alerts',
    label: 'Weather Alerts',
    description: 'Lightning delays, severe weather advisories, and trail safety alerts.',
  },
  {
    key: 'practiceChanges',
    id: 'pref-practice-changes',
    label: 'Practice Schedule Changes',
    description: 'Practice cancellations, schedule shifts, and trailhead updates.',
  },
  {
    key: 'urgentAnnouncements',
    id: 'pref-urgent-announcements',
    label: 'Urgent Announcements',
    description: 'Time-sensitive notices from coaches and team directors.',
  },
  {
    key: 'chatMessages',
    id: 'pref-chat-messages',
    label: 'Team Chat Messages',
    description: 'New messages in team channels and supervised family threads.',
  },
];

export default function AccountSettingsPage() {
  const router = useRouter();
  const { user, organizationId, orgRole, teamMemberships, signOut } = useAuth();

  const [prefs, setPrefs] = useState<NotificationPreferences>(
    DEFAULT_NOTIFICATION_PREFERENCES,
  );
  const [isLoadingPrefs, setIsLoadingPrefs] = useState(true);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [prefsError, setPrefsError] = useState('');

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [confirmationText, setConfirmationText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  const effectiveOrgId = organizationId ?? user?.organizationId ?? null;

  useEffect(() => {
    if (!effectiveOrgId) {
      setIsLoadingPrefs(false);
      return;
    }

    let cancelled = false;
    setIsLoadingPrefs(true);
    setPrefsError('');

    api
      .get<NotificationPreferences>('/me/notification-preferences')
      .then((loaded) => {
        if (cancelled) return;
        setPrefs({
          weatherAlerts: loaded.weatherAlerts,
          practiceChanges: loaded.practiceChanges,
          urgentAnnouncements: loaded.urgentAnnouncements,
          chatMessages: loaded.chatMessages,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setPrefsError(
          err instanceof Error
            ? err.message
            : 'Unable to load notification preferences right now.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingPrefs(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [effectiveOrgId]);

  async function handleTogglePreference(key: NotificationPreferenceKey) {
    if (isLoadingPrefs || isSavingPrefs) return;

    const previous = prefs;
    const next: NotificationPreferences = {
      ...prefs,
      [key]: !prefs[key],
    };

    setPrefs(next);
    setPrefsError('');
    setPrefsSaved(false);
    setIsSavingPrefs(true);

    try {
      const saved = await api.put<NotificationPreferences>(
        '/me/notification-preferences',
        next,
      );
      setPrefs({
        weatherAlerts: saved?.weatherAlerts ?? next.weatherAlerts,
        practiceChanges: saved?.practiceChanges ?? next.practiceChanges,
        urgentAnnouncements: saved?.urgentAnnouncements ?? next.urgentAnnouncements,
        chatMessages: saved?.chatMessages ?? next.chatMessages,
      });
      setPrefsSaved(true);
    } catch (err) {
      setPrefs(previous);
      setPrefsError(
        err instanceof Error
          ? err.message
          : 'Unable to save notification preferences right now.',
      );
    } finally {
      setIsSavingPrefs(false);
    }
  }

  function openDeleteModal() {
    setDeleteError('');
    setConfirmationText('');
    setDeleteModalOpen(true);
  }

  function closeDeleteModal() {
    if (isDeleting) return;
    setDeleteModalOpen(false);
    setDeleteError('');
    setConfirmationText('');
  }

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (confirmationText !== 'DELETE' || isDeleting) return;

    setDeleteError('');
    setIsDeleting(true);

    try {
      await api.delete<{ deleted: boolean }>('/me/account', {
        confirmation: 'DELETE',
      });

      // Clear all local offline medical/lap caches and team selection before sign-out
      await Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
      clearAllLastSelectedTeamIds();

      try {
        await signOut();
      } catch {
        // Cognito account was already deleted server-side; continue to login
      }

      setDeleteModalOpen(false);
      router.replace('/login');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setDeleteError(
          err.message ||
            'You are the last remaining Organization Admin. Promote another Organization Admin before deleting your account.',
        );
      } else {
        setDeleteError(
          err instanceof Error
            ? err.message
            : 'Unable to delete account right now. Please try again.',
        );
      }
      setIsDeleting(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 pb-safe">
      <PageHeader
        scopeLabel="Account"
        scopeTone="pine"
        title="Account Settings"
        subtitle="Manage your SquadLogic profile, appearance, notifications, legal documents, and account lifecycle."
      />

      {/* Profile & Organization Access */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Profile &amp; Access</CardTitle>
            <CardDescription>
              Your authenticated identity, organization role, and active team memberships.
            </CardDescription>
          </div>
          {orgRole && <Badge tone="pine">{orgRole}</Badge>}
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                Email
              </dt>
              <dd className="mt-1 font-medium text-[var(--sl-ink)] break-all">
                {user?.email ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                Organization ID
              </dt>
              <dd className="mt-1 font-mono text-xs text-[var(--sl-ink)] break-all">
                {effectiveOrgId ?? 'Not assigned'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                Organization Role
              </dt>
              <dd className="mt-1 font-medium text-[var(--sl-ink)]">
                {orgRole ?? 'Team-scoped access'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                Primary Account Role
              </dt>
              <dd className="mt-1 font-medium text-[var(--sl-ink)]">
                {user?.role ?? '—'}
              </dd>
            </div>
          </dl>

          <div className="pt-3 border-t border-[var(--sl-border)] space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
              Active Team Memberships
            </h3>
            {teamMemberships.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {teamMemberships.map((membership) => (
                  <li key={membership.teamId}>
                    <Badge tone="sandstone">
                      {membership.teamName ?? membership.teamId} &middot; {membership.role}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--sl-ink-muted)]">
                No explicit team-scoped memberships listed.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Appearance Theme Control */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>
              Follow your operating system theme by default or pin Warm Limestone (Light) or
              Charcoal Trail (Dark) on this device.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <ThemeSelector />
        </CardContent>
      </Card>

      {/* Push Notification Preferences (FR-028-AC-4) */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Notifications</CardTitle>
            <CardDescription>
              Choose which push alerts SquadLogic sends to your registered mobile and web devices.
            </CardDescription>
          </div>
          {isSavingPrefs && <Badge tone="sandstone">Saving...</Badge>}
        </CardHeader>
        <CardContent className="space-y-4">
          {prefsError && <Alert variant="danger">{prefsError}</Alert>}
          {prefsSaved && (
            <Alert variant="success">Notification preferences saved.</Alert>
          )}

          <div
            className="divide-y divide-[var(--sl-border)] rounded-lg border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/40"
            style={{ accentColor: 'var(--sl-pine)' }}
          >
            {NOTIFICATION_TOGGLES.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-4 py-3.5 min-h-[56px]"
              >
                <div className="min-w-0">
                  <label
                    htmlFor={item.id}
                    className="block text-sm font-semibold text-[var(--sl-ink)] cursor-pointer"
                  >
                    {item.label}
                  </label>
                  <p className="text-xs text-[var(--sl-ink-muted)] mt-0.5">
                    {item.description}
                  </p>
                </div>
                <input
                  id={item.id}
                  type="checkbox"
                  role="switch"
                  aria-checked={prefs[item.key]}
                  checked={prefs[item.key]}
                  disabled={isLoadingPrefs || isSavingPrefs}
                  onChange={() => void handleTogglePreference(item.key)}
                  className="brand-switch h-5 w-9 shrink-0 rounded-full cursor-pointer disabled:opacity-50"
                />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Legal & Privacy */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Legal &amp; Privacy</CardTitle>
            <CardDescription>
              Review how SquadLogic safeguards youth athlete records, offline caches, and staff
              accounts.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link
            href="/privacy"
            className="min-h-[44px] inline-flex items-center rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] px-4 py-2 text-sm font-semibold text-[var(--sl-ink)] hover:bg-[var(--sl-surface-subtle)]"
          >
            Privacy Policy
          </Link>
          <Link
            href="/terms"
            className="min-h-[44px] inline-flex items-center rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] px-4 py-2 text-sm font-semibold text-[var(--sl-ink)] hover:bg-[var(--sl-surface-subtle)]"
          >
            Terms of Service
          </Link>
        </CardContent>
      </Card>

      {/* Danger Zone — Self-Service Account Deletion (FR-025) */}
      <Card className="border-[var(--sl-danger)]/50">
        <CardHeader>
          <div>
            <CardTitle className="text-[var(--sl-danger)]">
              Danger Zone &mdash; Delete Account
            </CardTitle>
            <CardDescription>
              Permanently delete your SquadLogic login account, revoke all team memberships, and
              erase local offline caches on this device.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="warning" title="This action cannot be undone">
            Deleting your account immediately revokes your organization and team access, unlinks
            your coach profile, removes your AWS Cognito login, and wipes offline Trailhead and
            Lap Tapper data from this browser. Historical safety and attendance logs remain intact
            for your organization.
          </Alert>
          <div>
            <Button variant="danger" onClick={openDeleteModal}>
              Delete Account
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Native <dialog> Confirmation Modal (closedby="closerequest", autoFocus on safe Cancel) */}
      <Modal
        open={deleteModalOpen}
        onClose={closeDeleteModal}
        title="Delete Your SquadLogic Account"
        closedBy="closerequest"
        maxWidthClassName="max-w-md"
      >
        <form id="delete-account-form" onSubmit={handleConfirmDelete} className="space-y-4">
          <p className="text-sm text-[var(--sl-ink)]">
            This permanently deletes your SquadLogic account (
            <strong>{user?.email ?? 'current user'}</strong>) and cannot be reversed. If you are
            the only Organization Admin in your organization, promote another Organization Admin
            first.
          </p>

          {deleteError && <Alert variant="danger">{deleteError}</Alert>}

          <Input
            id="delete-confirmation-input"
            label="Type DELETE to confirm"
            value={confirmationText}
            onChange={(e) => setConfirmationText(e.target.value)}
            placeholder="DELETE"
            autoComplete="off"
            spellCheck={false}
            disabled={isDeleting}
          />

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="secondary"
              autoFocus
              disabled={isDeleting}
              onClick={closeDeleteModal}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="danger"
              disabled={confirmationText !== 'DELETE' || isDeleting}
            >
              {isDeleting ? 'Deleting Account...' : 'Permanently Delete Account'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
