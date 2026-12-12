import type { TeamWaveSchedule } from '../domain/race-event.js';
import { stripCategorySplitSuffix } from '../lib/category-split.js';
import type {
  PdfBranding,
  PdfExportRendererPort,
  PocketWaveGroup,
  RosterCategoryBlock,
} from '../ports/pdf-export-renderer.js';

export type { PdfBranding } from '../ports/pdf-export-renderer.js';

const DEFAULT_BRANDING: PdfBranding = {
  teamDisplayName: '',
  primaryColor: '#1A237E',
  tertiaryColor: '#E8EAF6',
  logoUrl: null,
};

export class PdfExportService {
  constructor(private readonly renderer: PdfExportRendererPort) {}

  // ─── Wave-detail schedule export (Tabloid, up to 2 waves per page) ────────
  async generatePdf(
    schedule: TeamWaveSchedule,
    branding?: Partial<PdfBranding>,
    eventLocation?: string,
  ): Promise<Buffer> {
    return this.generateSchedulePdf(schedule, branding, eventLocation);
  }

  async generateSchedulePdf(
    schedule: TeamWaveSchedule,
    branding?: Partial<PdfBranding>,
    eventLocation?: string,
  ): Promise<Buffer> {
    const brand = { ...DEFAULT_BRANDING, ...branding };

    // Sort categories within each wave by start time (earliest first) for consistent print order.
    const sorted: TeamWaveSchedule = {
      ...schedule,
      waves: schedule.waves.map((wave) => ({
        ...wave,
        categories: [...wave.categories].sort((a, b) => a.startTime.localeCompare(b.startTime)),
      })),
    };

    return this.renderer.renderSchedulePdf({
      schedule: sorted,
      branding: brand,
      eventLocation,
    });
  }

  // ─── Check-in roster export (Tabloid, forced onto one page) ───────────────
  async generateRosterPdf(
    schedule: TeamWaveSchedule,
    branding?: Partial<PdfBranding>,
    eventLocation?: string,
  ): Promise<Buffer> {
    const brand = { ...DEFAULT_BRANDING, ...branding };

    // Grouped by category (preserving the wave/category traversal order from the schedule),
    // athletes sorted by first name within each category — the category header band carries
    // the category name and its wave, so no per-row category column is needed. Colored per
    // wave (not per category) so one wave's splits read as a group, matching the detail page.
    const blocks: RosterCategoryBlock[] = schedule.waves.flatMap((wave, waveIndex) =>
      wave.categories.map((cat) => ({
        categoryName: cat.categoryName,
        waveName: wave.waveName,
        colorIndex: waveIndex,
        laps: cat.laps,
        rows: [...cat.athletes]
          .sort((x, y) => x.firstName.localeCompare(y.firstName) || x.lastName.localeCompare(y.lastName))
          .map((a) => ({
            name: `${a.firstName} ${a.lastName}`,
            firstName: a.firstName,
            lastName: a.lastName,
            callUpNumber: a.callUpNumber ?? '',
            calledUp: a.calledUp,
            waveMeetingTime: a.logistics?.waveMeetingTime ?? '',
            stagingTime: a.logistics?.stagingTime ?? '',
            raceStart: a.logistics?.raceStart ?? '',
          })),
      })),
    );
    const totalRows = blocks.reduce((s, b) => s + b.rows.length, 0);

    // A category's splits ("<Category> Split N") often sit in different waves, so they'd be
    // packed as unrelated blocks and could land in different columns. Bundle every split of a
    // category (per race day) into one unit, placed where its first split appears, so the whole
    // category always stays together in one column.
    const unitKeys = schedule.waves.flatMap((wave) =>
      wave.categories.map((cat) => `${wave.date ?? ''}|${stripCategorySplitSuffix(cat.categoryName)}`),
    );
    const unitsByKey = new Map<string, RosterCategoryBlock[]>();
    blocks.forEach((block, i) => {
      if (!unitsByKey.has(unitKeys[i])) unitsByKey.set(unitKeys[i], []);
      unitsByKey.get(unitKeys[i])!.push(block);
    });
    const units = [...unitsByKey.values()];

    return this.renderer.renderRosterPdf({
      schedule,
      units,
      totalRows,
      branding: brand,
      eventLocation,
    });
  }

  // ─── Pocket printout export (Letter, quarter-fold, double-sided) ──────────
  async generatePocketPdf(
    schedule: TeamWaveSchedule,
    branding?: Partial<PdfBranding>,
  ): Promise<Buffer> {
    const brand = { ...DEFAULT_BRANDING, ...branding };
    const waveGroups = this.buildPocketWaveGroups(schedule);

    return this.renderer.renderPocketPdf({
      waveGroups,
      branding: brand,
    });
  }

  generateFilename(
    teamName: string,
    eventDate: string,
    variant: 'schedule' | 'roster' | 'pocket' = 'schedule',
  ): string {
    const sanitized = teamName.replace(/[^a-zA-Z0-9\s-]/g, '').replace(/\s+/g, '_');
    return `${sanitized}_${eventDate}_${variant}.pdf`;
  }

  // ─── Pocket printout: one group per wave, categories sorted by start time, ─
  // ─── athletes within each category sorted alphabetically by first name ────
  private buildPocketWaveGroups(schedule: TeamWaveSchedule): PocketWaveGroup[] {
    // Color index runs across the whole document (not reset per wave) so two categories
    // that happen to be the only one in their own panel don't both land on the same color.
    let pocketColorIndex = 0;
    return schedule.waves.map((wave) => ({
      waveName: wave.waveName,
      day: wave.day ?? null,
      categories: [...wave.categories]
        .sort((a, b) => a.startTime.localeCompare(b.startTime))
        .map((cat) => ({
          categoryName: cat.categoryName,
          stageTime: cat.stageTime,
          startTime: cat.startTime,
          laps: cat.laps,
          colorIndex: pocketColorIndex++,
          athletes: [...cat.athletes]
            .sort((x, y) => x.firstName.localeCompare(y.firstName) || x.lastName.localeCompare(y.lastName))
            .map((a) => ({
              name: `${a.firstName} ${a.lastName}`,
              bibNumber: a.bibNumber,
              callUpNumber: a.callUpNumber ?? '—',
            })),
        })),
    }));
  }
}
