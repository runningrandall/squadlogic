import type { TeamWaveSchedule } from '../domain/race-event.js';

export interface PdfBranding {
  teamDisplayName: string;
  primaryColor: string;
  tertiaryColor: string;
  logoUrl: string | null;
}

export interface RosterRow {
  name: string;
  firstName: string;
  lastName: string;
  callUpNumber: string;
  calledUp: boolean;
  waveMeetingTime: string;
  stagingTime: string;
  raceStart: string;
}

export interface RosterCategoryBlock {
  categoryName: string;
  waveName: string;
  colorIndex: number;
  laps: number | null;
  rows: RosterRow[];
}

export interface PocketAthlete {
  name: string; // "First Last"
  bibNumber: string;
  callUpNumber: string;
}

export interface PocketCategoryGroup {
  categoryName: string;
  stageTime: string;
  startTime: string;
  laps: number | null;
  colorIndex: number;
  athletes: PocketAthlete[]; // pre-sorted alphabetically by first name
}

export interface PocketWaveGroup {
  waveName: string;
  day: number | null;
  categories: PocketCategoryGroup[];
}

export interface SchedulePdfRenderInput {
  schedule: TeamWaveSchedule;
  branding: PdfBranding;
  eventLocation?: string;
}

export interface RosterPdfRenderInput {
  schedule: TeamWaveSchedule;
  units: RosterCategoryBlock[][];
  totalRows: number;
  branding: PdfBranding;
  eventLocation?: string;
}

export interface PocketPdfRenderInput {
  waveGroups: PocketWaveGroup[];
  branding: PdfBranding;
}

export interface PdfExportRendererPort {
  renderSchedulePdf(input: SchedulePdfRenderInput): Promise<Buffer>;
  renderRosterPdf(input: RosterPdfRenderInput): Promise<Buffer>;
  renderPocketPdf(input: PocketPdfRenderInput): Promise<Buffer>;
}
