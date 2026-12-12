import type { RaceParticipant } from '../domain/race-event.js';

export interface ParsedCallUpCategory {
  categoryName: string;
  date: string; // ISO yyyy-mm-dd, from the category's STAGING/START TIME line
  stageTime: string;
  startTime: string;
  participants: RaceParticipant[];
}

export interface ParsedCallUpList {
  eventDate: string;
  categories: ParsedCallUpCategory[];
}

export interface CallUpListParserPort {
  parse(buffer: Buffer): Promise<ParsedCallUpList>;
}
