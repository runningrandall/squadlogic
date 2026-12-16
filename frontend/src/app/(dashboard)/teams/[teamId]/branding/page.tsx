'use client';

import { use, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import {
  buildBrandCssVariables,
  buildPublicHubPath,
  buildPublicHubUrl,
  DEFAULT_BRAND_COLORS,
  getContrastRatio,
  getContrastTextColor,
  isValidPublicSlug,
  normalizePublicSlug,
  sanitizeHexColor,
  sanitizeHttpUrl,
  type TeamBrandProfile,
} from '@/lib/brand-theme';
import { useTeamBrand } from '@/lib/brand-theme-context';

interface BrandFormState {
  teamDisplayName: string;
  tagline: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
  publicSlug: string;
  publicHubEnabled: boolean;
  websiteUrl: string;
  contactEmail: string;
  raceScheduleNote: string;
}

const INITIAL_FORM: BrandFormState = {
  teamDisplayName: '',
  tagline: '',
  logoUrl: null,
  primaryColor: DEFAULT_BRAND_COLORS.primaryColor,
  accentColor: DEFAULT_BRAND_COLORS.accentColor,
  tertiaryColor: DEFAULT_BRAND_COLORS.tertiaryColor,
  publicSlug: '',
  publicHubEnabled: false,
  websiteUrl: '',
  contactEmail: '',
  raceScheduleNote: '',
};

function ColorPickerField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  const inputId = useId();
  const pickerRef = useRef<HTMLInputElement>(null);
  const safeHex = sanitizeHexColor(value, DEFAULT_BRAND_COLORS.primaryColor);
  const textOnSwatch = getContrastTextColor(safeHex);
  const ratio = getContrastRatio(safeHex, textOnSwatch);

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-sl-ink">
        {label}
      </label>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => pickerRef.current?.click()}
          className="h-11 w-11 shrink-0 rounded-lg border-2 border-sl-border-strong shadow-xs cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sl-pine"
          style={{ backgroundColor: safeHex }}
          aria-label={`Choose ${label}`}
          title={`Choose ${label}`}
        />
        <input
          ref={pickerRef}
          type="color"
          value={safeHex}
          onChange={(e) => onChange(e.target.value)}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={7}
          placeholder="#2563eb"
          className="h-11 w-32 rounded-lg border border-sl-border-strong px-3 font-mono text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
        />
        <span
          className="inline-flex items-center rounded-md px-2 py-1 text-xs font-medium border border-sl-border"
          style={{ backgroundColor: safeHex, color: textOnSwatch }}
        >
          {ratio}:1
        </span>
      </div>
      <p className="text-xs text-sl-ink-muted">{hint}</p>
    </div>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export default function TeamBrandingPage({
  params,
}: {
  params: Promise<{ teamId: string }>;
}) {
  const { teamId } = use(params);
  const { setBrandProfile } = useTeamBrand();

  const [form, setForm] = useState<BrandFormState>(INITIAL_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [copiedHubUrl, setCopiedHubUrl] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get<TeamBrandProfile>(`/teams/${teamId}/brand-profile`)
      .then((profile) => {
        if (!active) return;
        setForm({
          teamDisplayName: profile.teamDisplayName ?? '',
          tagline: profile.tagline ?? '',
          logoUrl: profile.logoUrl ?? null,
          primaryColor: profile.primaryColor ?? DEFAULT_BRAND_COLORS.primaryColor,
          accentColor: profile.accentColor ?? DEFAULT_BRAND_COLORS.accentColor,
          tertiaryColor: profile.tertiaryColor ?? DEFAULT_BRAND_COLORS.tertiaryColor,
          publicSlug: profile.publicSlug ?? '',
          publicHubEnabled: Boolean(profile.publicHubEnabled),
          websiteUrl: profile.websiteUrl ?? '',
          contactEmail: profile.contactEmail ?? '',
          raceScheduleNote: profile.raceScheduleNote ?? '',
        });
      })
      .catch((err) => {
        if (!active) return;
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Failed to load team branding.',
        });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [teamId]);

  const safePrimary = sanitizeHexColor(form.primaryColor, DEFAULT_BRAND_COLORS.primaryColor);
  const safeAccent = sanitizeHexColor(form.accentColor, DEFAULT_BRAND_COLORS.accentColor);
  const safeSurface = sanitizeHexColor(form.tertiaryColor, DEFAULT_BRAND_COLORS.tertiaryColor);
  const safeLogoUrl = sanitizeHttpUrl(form.logoUrl);
  const previewCssVars = buildBrandCssVariables({
    primaryColor: safePrimary,
    accentColor: safeAccent,
    tertiaryColor: safeSurface,
  });

  const normalizedSlug = form.publicSlug.trim().toLowerCase();
  const slugValid = normalizedSlug.length === 0 || isValidPublicSlug(normalizedSlug);
  const hubPath = normalizedSlug ? buildPublicHubPath(normalizedSlug) : '';
  const hubFullUrl =
    normalizedSlug && typeof window !== 'undefined'
      ? buildPublicHubUrl(normalizedSlug, window.location.origin)
      : hubPath;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);

    if (!form.teamDisplayName.trim()) {
      setFeedback({ type: 'error', text: 'Team display name is required.' });
      return;
    }

    if (form.publicHubEnabled && !isValidPublicSlug(form.publicSlug)) {
      setFeedback({
        type: 'error',
        text: 'Enter a valid public URL slug (3–48 lowercase letters, numbers, and hyphens) to enable the Public Team Hub.',
      });
      return;
    }

    setSaving(true);
    try {
      const saved = await api.put<TeamBrandProfile>(`/teams/${teamId}/brand-profile`, {
        teamDisplayName: form.teamDisplayName.trim(),
        tagline: form.tagline.trim() || null,
        logoUrl: form.logoUrl,
        primaryColor: safePrimary,
        accentColor: safeAccent,
        tertiaryColor: safeSurface,
        publicSlug: normalizedSlug || null,
        publicHubEnabled: form.publicHubEnabled,
        websiteUrl: form.websiteUrl.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        raceScheduleNote: form.raceScheduleNote.trim() || null,
      });

      setBrandProfile(saved);
      setForm((prev) => ({
        ...prev,
        teamDisplayName: saved.teamDisplayName,
        tagline: saved.tagline ?? '',
        logoUrl: saved.logoUrl,
        primaryColor: saved.primaryColor,
        accentColor: saved.accentColor,
        tertiaryColor: saved.tertiaryColor,
        publicSlug: saved.publicSlug ?? '',
        publicHubEnabled: saved.publicHubEnabled,
        websiteUrl: saved.websiteUrl ?? '',
        contactEmail: saved.contactEmail ?? '',
        raceScheduleNote: saved.raceScheduleNote ?? '',
      }));
      setFeedback({
        type: 'success',
        text: 'White-label team branding saved! Dashboard header, calendar feed, and public pages updated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save branding.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(file: File) {
    setFeedback(null);
    setUploadingLogo(true);
    try {
      let updated: TeamBrandProfile;
      try {
        const { uploadUrl, logoUrl } = await api.post<{
          uploadUrl: string;
          logoUrl: string;
        }>(`/teams/${teamId}/brand-profile/logo/upload-url`, {
          mimeType: file.type,
          sizeBytes: file.size,
          filename: file.name,
        });

        const putRes = await fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type },
          body: file,
        });
        if (!putRes.ok) {
          throw new Error('Presigned upload failed');
        }
        updated = await api.post<TeamBrandProfile>(`/teams/${teamId}/brand-profile/logo`, {
          logoUrl,
        });
      } catch {
        const contentBase64 = await fileToBase64(file);
        updated = await api.post<TeamBrandProfile>(`/teams/${teamId}/brand-profile/logo`, {
          mimeType: file.type,
          filename: file.name,
          contentBase64,
        });
      }

      setForm((prev) => ({ ...prev, logoUrl: updated.logoUrl }));
      setBrandProfile(updated);
      setFeedback({ type: 'success', text: 'Team logo uploaded successfully.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Logo upload failed.',
      });
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleRemoveLogo() {
    setFeedback(null);
    setUploadingLogo(true);
    try {
      const updated = await api.delete<TeamBrandProfile>(`/teams/${teamId}/brand-profile/logo`);
      setForm((prev) => ({ ...prev, logoUrl: updated.logoUrl }));
      setBrandProfile(updated);
      setFeedback({ type: 'success', text: 'Team logo removed.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not remove logo.',
      });
    } finally {
      setUploadingLogo(false);
    }
  }

  async function handleCopyHubUrl() {
    if (!hubFullUrl) return;
    try {
      await navigator.clipboard.writeText(hubFullUrl);
      setCopiedHubUrl(true);
      setTimeout(() => setCopiedHubUrl(false), 2000);
    } catch {
      setFeedback({ type: 'error', text: 'Could not copy link. Select and copy it manually.' });
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <p role="status" className="text-sm text-sl-ink-muted">
          Loading white-label branding settings...
        </p>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-sl-ink">White-Label Team Branding &amp; Public Hub</h1>
          <p className="text-sm text-sl-ink-muted mt-1">
            Customize your team&apos;s identity across the dashboard, calendar feeds, family links,
            and zero-login Public Team Hub.
          </p>
        </div>
        <Link
          href={`/teams/${teamId}`}
          className="text-sm font-medium text-sl-pine hover:text-sl-pine-hover shrink-0"
        >
          &larr; Back to Team
        </Link>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 bg-sl-surface rounded-2xl shadow-xs border border-sl-border p-5 sm:p-6 space-y-6 brand-form-controls"
          noValidate
        >
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-sl-ink border-b border-sl-border pb-2">
              Team Identity
            </h2>

            <div>
              <label htmlFor="team-display-name" className="block text-sm font-medium text-sl-ink mb-1">
                Team Display Name <span aria-hidden="true">*</span>
              </label>
              <input
                id="team-display-name"
                type="text"
                required
                maxLength={120}
                value={form.teamDisplayName}
                onChange={(e) => setForm({ ...form, teamDisplayName: e.target.value })}
                placeholder="e.g., Lehi Composite MTB"
                className="min-h-[44px] w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
              />
            </div>

            <div>
              <label htmlFor="team-tagline" className="block text-sm font-medium text-sl-ink mb-1">
                Tagline (optional)
              </label>
              <input
                id="team-tagline"
                type="text"
                maxLength={200}
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                placeholder="e.g., Ride Together, Race Strong — NICA Utah Region 3"
                className="min-h-[44px] w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
              />
              <p className="text-xs text-sl-ink-muted mt-1">
                Shown on your Public Team Hub hero and embedded in the public `.ics` calendar description.
              </p>
            </div>

            <div>
              <span className="block text-sm font-medium text-sl-ink mb-2">Team Logo</span>
              <div className="flex flex-wrap items-center gap-4">
                {safeLogoUrl ? (
                  <img
                    src={safeLogoUrl}
                    alt="Current team logo"
                    className="h-16 w-16 rounded-xl object-contain border border-sl-border bg-sl-surface-subtle p-1.5"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-xl bg-sl-surface-subtle border-2 border-dashed border-sl-border-strong flex items-center justify-center text-xs text-sl-ink-muted">
                    No logo
                  </div>
                )}
                <div className="space-y-2">
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
                    disabled={uploadingLogo}
                    aria-label="Upload team logo"
                    className="block text-sm text-sl-ink-muted file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-sl-pine-soft file:text-sl-pine hover:file:bg-sl-pine-soft"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        void handleLogoUpload(file);
                        e.target.value = '';
                      }
                    }}
                  />
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-sl-ink-muted">PNG, JPG, or SVG · Max 2 MB</span>
                    {safeLogoUrl && (
                      <button
                        type="button"
                        disabled={uploadingLogo}
                        onClick={() => void handleRemoveLogo()}
                        className="text-xs font-medium text-red-800 dark:text-red-200 hover:text-red-900 dark:hover:text-red-100 disabled:opacity-50"
                      >
                        Remove logo
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <h2 className="text-base font-semibold text-sl-ink border-b border-sl-border pb-2">
              Team Colors
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <ColorPickerField
                label="Primary Color"
                hint="Buttons, headers & highlights"
                value={form.primaryColor}
                onChange={(hex) => setForm({ ...form, primaryColor: hex })}
              />
              <ColorPickerField
                label="Accent Color"
                hint="Hero gradient & dark badges"
                value={form.accentColor}
                onChange={(hex) => setForm({ ...form, accentColor: hex })}
              />
              <ColorPickerField
                label="Surface / Tertiary"
                hint="Public hub card tint"
                value={form.tertiaryColor}
                onChange={(hex) => setForm({ ...form, tertiaryColor: hex })}
              />
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between border-b border-sl-border pb-2">
              <h2 className="text-base font-semibold text-sl-ink">Public Team Hub (`/t/[slug]`)</h2>
              <label className="inline-flex items-center gap-2.5 text-sm font-medium text-sl-ink cursor-pointer">
                <span>Enable Public Hub</span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-checked={form.publicHubEnabled}
                  checked={form.publicHubEnabled}
                  onChange={(e) => setForm({ ...form, publicHubEnabled: e.target.checked })}
                  className="brand-switch h-5 w-9 rounded-full cursor-pointer"
                />
              </label>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="public-slug" className="block text-sm font-medium text-sl-ink">
                  Public URL Slug
                </label>
                {form.teamDisplayName.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      setForm({ ...form, publicSlug: normalizePublicSlug(form.teamDisplayName) })
                    }
                    className="text-xs font-medium text-sl-pine hover:text-sl-pine-hover"
                  >
                    Generate from name
                  </button>
                )}
              </div>
              <div className="flex items-center rounded-lg border border-sl-border-strong overflow-hidden focus-within:border-sl-pine focus-within:ring-2 focus-within:ring-sl-pine/30">
                <span className="bg-sl-surface-subtle px-3 py-2.5 text-sm text-sl-ink-muted border-r border-sl-border select-none">
                  /t/
                </span>
                <input
                  id="public-slug"
                  type="text"
                  maxLength={48}
                  value={form.publicSlug}
                  onChange={(e) =>
                    setForm({ ...form, publicSlug: e.target.value.toLowerCase().replace(/\s+/g, '-') })
                  }
                  placeholder="lehi-mtb"
                  className="min-h-[44px] flex-1 px-3 py-2 text-sm font-mono text-sl-ink focus:outline-none"
                />
              </div>
              {!slugValid && (
                <p className="text-xs text-red-800 dark:text-red-200 mt-1">
                  Use 3–48 lowercase letters, numbers, and single hyphens (e.g. `lehi-mtb`).
                </p>
              )}
              {normalizedSlug && isValidPublicSlug(normalizedSlug) && (
                <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg bg-sl-surface-subtle border border-sl-border px-3 py-2">
                  <code className="text-xs text-sl-ink truncate flex-1">{hubFullUrl}</code>
                  <button
                    type="button"
                    onClick={() => void handleCopyHubUrl()}
                    className="rounded-md bg-sl-surface border border-sl-border-strong px-2.5 py-1 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
                  >
                    {copiedHubUrl ? 'Copied!' : 'Copy URL'}
                  </button>
                  {form.publicHubEnabled && (
                    <Link
                      href={hubPath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-md bg-sl-pine-soft border border-sl-pine/30 px-2.5 py-1 text-xs font-medium text-sl-ink hover:bg-sl-pine-soft"
                    >
                      Open Hub &rarr;
                    </Link>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="website-url" className="block text-sm font-medium text-sl-ink mb-1">
                  Team Website URL (optional)
                </label>
                <input
                  id="website-url"
                  type="url"
                  value={form.websiteUrl}
                  onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
                  placeholder="https://lehimtb.com"
                  className="min-h-[44px] w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
                />
              </div>
              <div>
                <label htmlFor="contact-email" className="block text-sm font-medium text-sl-ink mb-1">
                  Public Contact Email (optional)
                </label>
                <input
                  id="contact-email"
                  type="email"
                  value={form.contactEmail}
                  onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                  placeholder="coaches@lehimtb.com"
                  className="min-h-[44px] w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
                />
              </div>
            </div>

            <div>
              <label htmlFor="race-schedule-note" className="block text-sm font-medium text-sl-ink mb-1">
                Race &amp; Season Schedule Note (optional)
              </label>
              <textarea
                id="race-schedule-note"
                rows={3}
                maxLength={2000}
                value={form.raceScheduleNote}
                onChange={(e) => setForm({ ...form, raceScheduleNote: e.target.value })}
                placeholder="e.g., Arrive at the team pit 90 minutes before wave staging. Bring two water bottles, helmet, and race plate."
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink focus:border-sl-pine focus:outline-none focus:ring-2 focus:ring-sl-pine/30 bg-sl-surface"
              />
              <p className="text-xs text-sl-ink-muted mt-1">
                Publicly visible on your Team Hub — never include athlete names or private medical details.
              </p>
            </div>
          </section>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-sl-border">
            <button
              type="submit"
              disabled={saving || uploadingLogo}
              className="min-h-[44px] rounded-lg px-6 py-2.5 text-sm font-semibold shadow-xs transition-opacity hover:opacity-90 disabled:opacity-50"
              style={{
                backgroundColor: safePrimary,
                color: getContrastTextColor(safePrimary),
              }}
            >
              {saving ? 'Saving...' : 'Save Team Branding'}
            </button>
          </div>
        </form>

        {/* Live Preview Column */}
        <aside className="lg:col-span-5 space-y-4 lg:sticky lg:top-6" style={previewCssVars}>
          <div className="bg-sl-surface rounded-2xl shadow-xs border border-sl-border overflow-hidden">
            <div className="px-4 py-3 border-b border-sl-border flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-sl-ink-muted">
                Live Public Hub Preview
              </span>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                  form.publicHubEnabled
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                    : 'bg-sl-surface-subtle text-sl-ink-muted'
                }`}
              >
                {form.publicHubEnabled ? 'Public Hub Live' : 'Hub Hidden'}
              </span>
            </div>

            <div
              className="p-5"
              style={{
                background: `linear-gradient(135deg, ${safeAccent} 0%, ${safePrimary} 100%)`,
                color: getContrastTextColor(safePrimary),
              }}
            >
              <div className="flex items-center gap-3.5">
                {safeLogoUrl ? (
                  <img
                    src={safeLogoUrl}
                    alt=""
                    className="h-12 w-12 rounded-xl object-contain bg-sl-surface p-1 shadow-xs shrink-0"
                  />
                ) : (
                  <div
                    className="h-12 w-12 rounded-xl flex items-center justify-center font-bold text-lg bg-current/15 shrink-0"
                    aria-hidden="true"
                  >
                    {(form.teamDisplayName.trim()[0] ?? 'S').toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-lg font-bold truncate">
                    {form.teamDisplayName.trim() || 'Your Team Name'}
                  </div>
                  <div className="text-xs opacity-90 truncate">
                    {form.tagline.trim() || 'Zero-login family schedule & race hub'}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-4 bg-sl-bg">
              <div className="flex flex-wrap gap-2">
                <span
                  className="inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold"
                  style={{
                    backgroundColor: safePrimary,
                    color: getContrastTextColor(safePrimary),
                  }}
                >
                  Subscribe to Calendar (.ics)
                </span>
                <span className="inline-flex items-center rounded-lg bg-sl-surface border border-sl-border px-3 py-1.5 text-xs font-medium text-sl-ink">
                  Copy Feed URL
                </span>
              </div>

              <div className="rounded-xl bg-sl-surface border border-sl-border p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-sl-ink">Tuesday Trail Practice</span>
                  <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[11px] font-medium text-emerald-900 dark:text-emerald-200">
                    Scheduled
                  </span>
                </div>
                <p className="text-xs text-sl-ink-muted">Tue · 5:30 PM – 7:30 PM · Corner Canyon Trailhead</p>
              </div>

              {form.raceScheduleNote.trim() && (
                <div className="rounded-xl bg-sl-surface border border-sl-border p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wide text-sl-ink-muted mb-1">
                    Race Schedule Note
                  </div>
                  <p className="text-xs text-sl-ink whitespace-pre-line">
                    {form.raceScheduleNote.trim()}
                  </p>
                </div>
              )}

              <div className="text-[11px] text-sl-ink-muted flex items-center justify-between pt-1">
                <span>{normalizedSlug ? `/t/${normalizedSlug}` : '/t/your-team-slug'}</span>
                <span>Powered by SquadLogic</span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
