import type { CalendarEventItem } from '../types/study';
import { getCalendarAccessToken } from './firebase';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3';

export async function fetchUpcomingCalendarEvents(
  daysAhead = 14
): Promise<CalendarEventItem[]> {
  const token = getCalendarAccessToken();
  if (!token) {
    throw new Error('Conecte o Google Calendar primeiro para consultar seus horários.');
  }

  const now = new Date();
  const future = new Date(now.getTime() + daysAhead * 86_400_000);
  const params = new URLSearchParams({
    timeMin: now.toISOString(),
    timeMax: future.toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '40',
  });

  const res = await fetch(`${CALENDAR_API_BASE}/calendars/primary/events?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Erro ao consultar Google Calendar (${res.status}).`
    );
  }

  const data = (await res.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      htmlLink?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  };

  return (data.items ?? [])
    .filter((item) => item.start?.dateTime || item.start?.date)
    .map((item) => ({
      id: item.id,
      summary: item.summary || 'Evento sem título',
      startIso: item.start?.dateTime || `${item.start?.date}T00:00:00`,
      endIso: item.end?.dateTime || `${item.end?.date}T23:59:59`,
      htmlLink: item.htmlLink,
    }));
}

export async function createGoogleCalendarStudyEvent(params: {
  summary: string;
  description: string;
  startIso: string;
  endIso: string;
}): Promise<{ id: string; htmlLink?: string }> {
  const token = getCalendarAccessToken();
  if (!token) {
    throw new Error('Conecte o Google Calendar antes de agendar revisões.');
  }

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';

  const res = await fetch(`${CALENDAR_API_BASE}/calendars/primary/events`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      summary: params.summary,
      description: params.description,
      start: {
        dateTime: params.startIso,
        timeZone,
      },
      end: {
        dateTime: params.endIso,
        timeZone,
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 15 },
        ],
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Não foi possível criar o evento (${res.status}).`
    );
  }

  const created = (await res.json()) as { id: string; htmlLink?: string };
  return { id: created.id, htmlLink: created.htmlLink };
}
