export interface CalendarTokenRecord {
  calendarToken: string;
  organizationId: string;
  teamId: string;
  createdAt: string;
}

export interface CalendarTokenRepository {
  getByToken(calendarToken: string): Promise<CalendarTokenRecord | null>;
  getByTeam(organizationId: string, teamId: string): Promise<CalendarTokenRecord | null>;
  getOrCreateForTeam(organizationId: string, teamId: string): Promise<CalendarTokenRecord>;
  rotateToken(organizationId: string, teamId: string): Promise<CalendarTokenRecord>;
}
