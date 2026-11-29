import { randomUUID } from 'node:crypto';
import type { Athlete, DuesStatus, Guardian } from '../domain/athlete.js';
import type { Coach, NicaLicenseLevel } from '../domain/coach.js';
import { withRaceEligible, type Obligation } from '../domain/obligation.js';
import { parseCsv, toCsv } from '../lib/csv.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { ObligationRepository } from '../ports/obligation-repository.js';

export interface ZeffyImportSummary {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

export interface PitzoneReconcileSummary {
  athletesVerified: number;
  coachesUpdated: number;
  unmatchedRows: string[];
}

function normalizeHeader(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getField(row: Record<string, string>, aliases: string[]): string {
  const normalized = new Map<string, string>();
  for (const [k, v] of Object.entries(row)) {
    normalized.set(normalizeHeader(k), v);
  }
  for (const alias of aliases) {
    const val = normalized.get(normalizeHeader(alias));
    if (val !== undefined && val !== '') return val;
  }
  return '';
}

function nameKey(firstName: string, lastName: string): string {
  return `${firstName.trim().toLowerCase()}|${lastName.trim().toLowerCase()}`;
}

function parseDuesStatus(raw: string): DuesStatus {
  const lower = raw.toLowerCase();
  if (lower.includes('scholarship') || lower.includes('aid')) return 'scholarship';
  if (lower.includes('paid') || lower.includes('succeed') || lower.includes('complet')) return 'paid';
  if (lower.includes('partial') || lower.includes('installment')) return 'partial';
  return 'unpaid';
}

function parseNicaLevel(raw: string): NicaLicenseLevel | undefined {
  const match = raw.match(/[123]/);
  if (!match) return undefined;
  return match[0] as NicaLicenseLevel;
}

function parseGrade(raw: string): number | undefined {
  const num = parseInt(raw, 10);
  if (Number.isInteger(num) && num >= 6 && num <= 12) return num;
  return undefined;
}

export class RosterSyncService {
  constructor(
    private readonly athleteRepo: AthleteRepository,
    private readonly coachRepo: CoachRepository,
    private readonly obligationRepo: ObligationRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  private async loadAllAthletes(organizationId: string): Promise<Athlete[]> {
    const items: Athlete[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.athleteRepo.listByOrganization(organizationId, {
        limit: 100,
        cursor,
      });
      items.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return items;
  }

  private async loadAllCoaches(organizationId: string): Promise<Coach[]> {
    const items: Coach[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.coachRepo.listByOrganization(organizationId, {
        limit: 100,
        cursor,
      });
      items.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return items;
  }

  private async loadAllObligations(
    organizationId: string,
    seasonYear: number,
  ): Promise<Map<string, Obligation>> {
    const map = new Map<string, Obligation>();
    let cursor: string | undefined;
    do {
      const page = await this.obligationRepo.listBySeason(organizationId, seasonYear, {
        limit: 100,
        cursor,
      });
      for (const rec of page.items) {
        map.set(rec.athleteId, withRaceEligible(rec));
      }
      cursor = page.cursor;
    } while (cursor);
    return map;
  }

  async importZeffyCsv(
    organizationId: string,
    seasonYear: number,
    csvText: string,
  ): Promise<ZeffyImportSummary> {
    const rows = parseCsv(csvText);
    const existing = await this.loadAllAthletes(organizationId);
    const byName = new Map<string, Athlete>();
    const byEmail = new Map<string, Athlete>();

    for (const athlete of existing) {
      byName.set(nameKey(athlete.firstName, athlete.lastName), athlete);
      if (athlete.email) byEmail.set(athlete.email.toLowerCase(), athlete);
    }

    const summary: ZeffyImportSummary = { created: 0, updated: 0, skipped: 0, errors: [] };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const firstName = getField(row, ['Rider First Name', 'Athlete First Name', 'First Name']);
      const lastName = getField(row, ['Rider Last Name', 'Athlete Last Name', 'Last Name']);

      if (!firstName || !lastName) {
        summary.skipped++;
        summary.errors.push(`Row ${i + 2}: missing rider first or last name`);
        continue;
      }

      const riderEmail = getField(row, ['Rider Email', 'Athlete Email', 'Email']);
      const guardianName = getField(row, ['Guardian Name', 'Parent Name', 'Buyer Name']);
      const guardianEmail = getField(row, ['Guardian Email', 'Parent Email', 'Buyer Email']);
      const guardianPhone = getField(row, ['Guardian Phone', 'Parent Phone', 'Phone']);
      const grade = parseGrade(getField(row, ['Grade', 'Rider Grade']));
      const allergies = getField(row, ['Allergies']);
      const dietaryNotes = getField(row, ['Dietary Notes', 'Dietary Restrictions', 'Dietary']);
      const medicalConditions = getField(row, ['Medical Conditions', 'Medical Notes', 'Medical']);
      const medications = getField(row, ['Medications']);
      const rawDues = getField(row, ['Payment Status', 'Dues Status', 'Status']);
      const duesStatus = rawDues ? parseDuesStatus(rawDues) : undefined;

      const guardians: Guardian[] | undefined = guardianName
        ? [{ name: guardianName, email: guardianEmail, phone: guardianPhone, isPrimary: true }]
        : undefined;

      const matched =
        (riderEmail ? byEmail.get(riderEmail.toLowerCase()) : undefined) ??
        byName.get(nameKey(firstName, lastName));

      if (matched) {
        await this.athleteRepo.update(organizationId, matched.athleteId, {
          ...(riderEmail && { email: riderEmail }),
          ...(grade !== undefined && { grade }),
          ...(guardians && { guardians }),
          ...(guardianName && { emergencyContactName: guardianName }),
          ...(guardianPhone && { emergencyContactPhone: guardianPhone }),
          ...(allergies && { allergies }),
          ...(dietaryNotes && { dietaryNotes }),
          ...(medicalConditions && { medicalConditions }),
          ...(medications && { medications }),
          ...(duesStatus && { duesStatus }),
          seasonYear,
        });
        summary.updated++;
      } else {
        const athleteId = randomUUID();
        const created = await this.athleteRepo.create({
          athleteId,
          organizationId,
          firstName,
          lastName,
          email: riderEmail,
          positions: [],
          grade,
          guardians,
          emergencyContactName: guardianName || undefined,
          emergencyContactPhone: guardianPhone || undefined,
          allergies: allergies || undefined,
          dietaryNotes: dietaryNotes || undefined,
          medicalConditions: medicalConditions || undefined,
          medications: medications || undefined,
          duesStatus: duesStatus ?? 'paid',
          pitzoneStatus: 'pending',
          seasonYear,
        });
        byName.set(nameKey(firstName, lastName), created);
        if (riderEmail) byEmail.set(riderEmail.toLowerCase(), created);
        summary.created++;
      }
    }

    await this.eventPublisher.publish('ZeffyRosterImported', {
      organizationId,
      seasonYear,
      created: summary.created,
      updated: summary.updated,
      skipped: summary.skipped,
    });

    return summary;
  }

  async reconcilePitzoneCsv(
    organizationId: string,
    seasonYear: number,
    csvText: string,
  ): Promise<PitzoneReconcileSummary> {
    const rows = parseCsv(csvText);
    const [athletes, coaches, obligations] = await Promise.all([
      this.loadAllAthletes(organizationId),
      this.loadAllCoaches(organizationId),
      this.loadAllObligations(organizationId, seasonYear),
    ]);

    const athletesByName = new Map(athletes.map((a) => [nameKey(a.firstName, a.lastName), a]));
    const coachesByName = new Map(coaches.map((c) => [nameKey(c.firstName, c.lastName), c]));
    const coachesByEmail = new Map(coaches.map((c) => [c.email.toLowerCase(), c]));

    const summary: PitzoneReconcileSummary = {
      athletesVerified: 0,
      coachesUpdated: 0,
      unmatchedRows: [],
    };

    for (const row of rows) {
      const firstName = getField(row, ['First Name', 'Rider First Name']);
      const lastName = getField(row, ['Last Name', 'Rider Last Name']);
      const email = getField(row, ['Email', 'Primary Email']).toLowerCase();
      const roleHint = getField(row, ['Role', 'Member Type', 'Type']).toLowerCase();
      const key = nameKey(firstName, lastName);

      const isCoachRow = roleHint.includes('coach') || roleHint.includes('leader');
      const matchedCoach = coachesByEmail.get(email) ?? coachesByName.get(key);

      if (isCoachRow || matchedCoach) {
        if (!matchedCoach) {
          summary.unmatchedRows.push(`${firstName} ${lastName} (coach)`.trim());
          continue;
        }
        const level = parseNicaLevel(getField(row, ['License Level', 'Coach Level', 'Level']));
        const expiresAt = getField(row, ['License Expiration', 'Expires', 'Expiration Date']);
        await this.coachRepo.update(organizationId, matchedCoach.coachId, {
          ...(level && { nicaLicenseLevel: level }),
          ...(expiresAt && /^\d{4}-\d{2}-\d{2}$/.test(expiresAt) && { licenseExpiresAt: expiresAt }),
        });
        summary.coachesUpdated++;
        continue;
      }

      const matchedAthlete = athletesByName.get(key);
      if (!matchedAthlete) {
        summary.unmatchedRows.push(`${firstName} ${lastName}`.trim());
        continue;
      }

      const grade = parseGrade(getField(row, ['Grade']));
      await this.athleteRepo.update(organizationId, matchedAthlete.athleteId, {
        pitzoneStatus: 'verified',
        ...(grade !== undefined && { grade }),
      });

      const currentOb = obligations.get(matchedAthlete.athleteId);
      await this.obligationRepo.upsert(organizationId, seasonYear, matchedAthlete.athleteId, {
        teamId: currentOb?.teamId ?? '',
        pitzoneVerified: true,
        trailWorkHours: currentOb?.trailWorkHours ?? 0,
        teamShiftsCompleted: currentOb?.teamShiftsCompleted ?? 0,
        leagueShiftsCompleted: currentOb?.leagueShiftsCompleted ?? 0,
        notes: currentOb?.notes ?? undefined,
      });

      summary.athletesVerified++;
    }

    await this.eventPublisher.publish('PitzoneReconciled', {
      organizationId,
      seasonYear,
      athletesVerified: summary.athletesVerified,
      coachesUpdated: summary.coachesUpdated,
      unmatchedCount: summary.unmatchedRows.length,
    });

    return summary;
  }

  async exportRosterCsv(organizationId: string, seasonYear: number): Promise<string> {
    const [athletes, obligations] = await Promise.all([
      this.loadAllAthletes(organizationId),
      this.loadAllObligations(organizationId, seasonYear),
    ]);

    const headers = [
      'Athlete ID',
      'First Name',
      'Last Name',
      'Grade',
      'Email',
      'Phone',
      'Status',
      'PitZone',
      'Dues',
      'Kit Ordered',
      'Kit Picked Up',
      'Trail Hours',
      'Team Shifts',
      'League Shifts',
      'Race Eligible',
      'Primary Guardian',
      'Guardian Email',
      'Guardian Phone',
    ];

    const rows = athletes.map((a) => {
      const ob = obligations.get(a.athleteId);
      const primaryGuardian = a.guardians?.find((g) => g.isPrimary) ?? a.guardians?.[0];
      return [
        a.athleteId,
        a.firstName,
        a.lastName,
        a.grade ?? '',
        a.email,
        a.phone,
        a.status,
        a.pitzoneStatus ?? 'pending',
        a.duesStatus ?? 'unpaid',
        a.kitOrdered ? 'Yes' : 'No',
        a.kitPickedUp ? 'Yes' : 'No',
        ob?.trailWorkHours ?? 0,
        ob?.teamShiftsCompleted ?? 0,
        ob?.leagueShiftsCompleted ?? 0,
        ob?.raceEligible ? 'Yes' : 'No',
        primaryGuardian?.name ?? a.emergencyContactName ?? '',
        primaryGuardian?.email ?? '',
        primaryGuardian?.phone ?? a.emergencyContactPhone ?? '',
      ];
    });

    return toCsv(headers, rows);
  }

  async exportDietaryCsv(organizationId: string): Promise<string> {
    const athletes = await this.loadAllAthletes(organizationId);
    const flagged = athletes.filter((a) => Boolean(a.allergies || a.dietaryNotes));

    const headers = [
      'First Name',
      'Last Name',
      'Grade',
      'Allergies',
      'Dietary Notes',
      'Emergency Contact',
      'Emergency Phone',
    ];

    const rows = flagged.map((a) => [
      a.firstName,
      a.lastName,
      a.grade ?? '',
      a.allergies ?? '',
      a.dietaryNotes ?? '',
      a.emergencyContactName ?? '',
      a.emergencyContactPhone ?? '',
    ]);

    return toCsv(headers, rows);
  }
}
