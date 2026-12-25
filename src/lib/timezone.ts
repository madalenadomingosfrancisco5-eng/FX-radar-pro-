export interface CountryTimezone {
  name: string;
  flag: string;
  countryCode: string;
  timeZoneId: string;
  abbrev: string;
}

export const COUNTRIES: CountryTimezone[] = [
  { name: 'Angola', flag: '🇦🇴', countryCode: 'AO', timeZoneId: 'Africa/Luanda', abbrev: 'WAT' },
  { name: 'Portugal', flag: '🇵🇹', countryCode: 'PT', timeZoneId: 'Europe/Lisbon', abbrev: 'WET/WEST' },
  { name: 'Brasil (Brasília)', flag: '🇧🇷', countryCode: 'BR', timeZoneId: 'America/Sao_Paulo', abbrev: 'BRT' },
  { name: 'Moçambique', flag: '🇲🇿', countryCode: 'MZ', timeZoneId: 'Africa/Maputo', abbrev: 'CAT' },
  { name: 'Cabo Verde', flag: '🇨🇻', countryCode: 'CV', timeZoneId: 'Atlantic/Cape_Verde', abbrev: 'CVT' },
  { name: 'São Tomé e Príncipe', flag: '🇸🇹', countryCode: 'ST', timeZoneId: 'Africa/Sao_Tome', abbrev: 'GMT' },
  { name: 'Reino Unido', flag: '🇬🇧', countryCode: 'GB', timeZoneId: 'Europe/London', abbrev: 'GMT/BST' },
  { name: 'Estados Unidos (Nova Iorque)', flag: '🇺🇸', countryCode: 'US', timeZoneId: 'America/New_York', abbrev: 'ET' },
  { name: 'Japão', flag: '🇯🇵', countryCode: 'JP', timeZoneId: 'Asia/Tokyo', abbrev: 'JST' },
  { name: 'Austrália (Sydney)', flag: '🇦🇺', countryCode: 'AU', timeZoneId: 'Australia/Sydney', abbrev: 'AET' },
  { name: 'Alemanha / França', flag: '🇪🇺', countryCode: 'EU', timeZoneId: 'Europe/Paris', abbrev: 'CET/CEST' },
  { name: 'Suíça', flag: '🇨🇭', countryCode: 'CH', timeZoneId: 'Europe/Zurich', abbrev: 'CET/CEST' },
  { name: 'Emirados Árabes (Dubai)', flag: '🇦🇪', countryCode: 'AE', timeZoneId: 'Asia/Dubai', abbrev: 'GST' },
];

export const FOREX_MARKET_TIMEZONE = 'America/New_York';

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sun ... 6 = Sat
}

export interface MarketStatus {
  isOpen: boolean;
  is24x7: boolean;
  assetType: 'crypto' | 'forex_gold';
  statusLabel: string;
  reopenDateUtc: Date | null;
  nextCloseDateUtc: Date | null;
  countdownMs: number;
  nyTimeFormatted: string;
}

export interface TradingSessionStatus {
  id: 'sydney' | 'tokyo' | 'london' | 'new_york';
  name: string;
  timeZoneId: string;
  isOpen: boolean;
  openLocalUser: string;
  closeLocalUser: string;
  currentTimeSession: string;
}

const WEEKDAY_SHORT_TO_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Extract date/time components in any IANA timezone using native Intl APIs.
 * Never uses fixed UTC offsets, so DST is handled automatically.
 */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  let hour = parseInt(map.hour, 10);
  if (hour === 24) hour = 0;

  return {
    year: parseInt(map.year, 10),
    month: parseInt(map.month, 10),
    day: parseInt(map.day, 10),
    hour,
    minute: parseInt(map.minute, 10),
    second: parseInt(map.second, 10),
    weekday: WEEKDAY_SHORT_TO_INDEX[map.weekday] ?? 0,
  };
}

/**
 * Convert a wall-clock date/time in an IANA timezone to an exact UTC timestamp (ms).
 * Iterates offset adjustment to stay exact across DST transitions.
 */
export function zonedTimeToUtcMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  timeZone: string
): number {
  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = targetAsUtc;
  for (let i = 0; i < 3; i++) {
    const parts = getZonedParts(new Date(guess), timeZone);
    const guessAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    const diff = targetAsUtc - guessAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export function getDeviceTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && typeof tz === 'string') return tz;
  } catch {
    // ignore
  }
  return 'Africa/Luanda';
}

export function detectDeviceCountry(): CountryTimezone {
  const tz = getDeviceTimeZone();
  const matched = COUNTRIES.find(c => c.timeZoneId === tz);
  if (matched) return matched;

  const shortOffset = getDynamicOffsetLabel(new Date(), tz);
  const label = tz.split('/').pop()?.replace(/_/g, ' ') || tz;
  return {
    name: label,
    flag: '🌍',
    countryCode: `AUTO_${tz}`,
    timeZoneId: tz,
    abbrev: shortOffset,
  };
}

export function getSavedCountry(): CountryTimezone {
  if (typeof window === 'undefined') return COUNTRIES[0];
  try {
    const saved = localStorage.getItem('fx_radar_country');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed?.timeZoneId) {
        const found = COUNTRIES.find(c => c.timeZoneId === parsed.timeZoneId);
        if (found) return found;
        // Validate dynamic saved IANA zone
        new Intl.DateTimeFormat('pt-PT', { timeZone: parsed.timeZoneId });
        return {
          name: parsed.name || parsed.timeZoneId,
          flag: parsed.flag || '🌍',
          countryCode: parsed.countryCode || `AUTO_${parsed.timeZoneId}`,
          timeZoneId: parsed.timeZoneId,
          abbrev: parsed.abbrev || getDynamicOffsetLabel(new Date(), parsed.timeZoneId),
        };
      }
    }
  } catch {
    // fallback to device auto-detection
  }

  return detectDeviceCountry();
}

export function saveCountry(country: CountryTimezone) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem('fx_radar_country', JSON.stringify(country));
  } catch {
    // ignore
  }
}

export function getDynamicOffsetLabel(date: Date, timeZoneId: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZoneId,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzPart = parts.find(p => p.type === 'timeZoneName')?.value;
    if (tzPart) {
      return tzPart === 'GMT' ? 'UTC+0' : tzPart.replace('GMT', 'UTC');
    }
  } catch {
    // ignore
  }
  return '';
}

export function getDynamicZoneAbbrev(date: Date, timeZoneId: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZoneId,
      timeZoneName: 'short',
    }).formatToParts(date);
    return parts.find(p => p.type === 'timeZoneName')?.value || getDynamicOffsetLabel(date, timeZoneId);
  } catch {
    return '';
  }
}

export function formatTimeInZone(date: Date, timeZoneId: string, abbrev?: string): string {
  try {
    const timeStr = new Intl.DateTimeFormat('pt-PT', {
      timeZone: timeZoneId,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    const label = abbrev || getDynamicOffsetLabel(date, timeZoneId);
    return label ? `${timeStr} ${label}` : timeStr;
  } catch {
    return date.toLocaleTimeString('pt-PT');
  }
}

export function formatDateTimeInZone(date: Date, timeZoneId: string): string {
  try {
    return new Intl.DateTimeFormat('pt-PT', {
      timeZone: timeZoneId,
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleString('pt-PT');
  }
}

export function formatHourMinuteInZone(date: Date, timeZoneId: string): string {
  try {
    return new Intl.DateTimeFormat('pt-PT', {
      timeZone: timeZoneId,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date);
  } catch {
    return date.toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' });
  }
}

export function formatCountdownMs(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const hh = hours.toString().padStart(2, '0');
  const mm = minutes.toString().padStart(2, '0');
  const ss = seconds.toString().padStart(2, '0');

  if (days > 0) {
    return `${days}d ${hh}h ${mm}m ${ss}s`;
  }
  return `${hh}h ${mm}m ${ss}s`;
}

/**
 * Determine whether Forex/Gold or Crypto market is open at the given UTC Date.
 * Forex & Gold rule:
 *   - Opens:  Sunday 17:00 America/New_York (handles EST/EDT DST automatically)
 *   - Closes: Friday 17:00 America/New_York (handles EST/EDT DST automatically)
 * Crypto (BTC/USD, ETH/USD, SOL/USD):
 *   - Open 24/7
 */
export function isCryptoPair(pair: string): boolean {
  const upper = pair.toUpperCase();
  return upper.startsWith('BTC/') || upper.startsWith('ETH/') || upper.startsWith('SOL/');
}

export function getMarketStatus(nowUtc: Date, pair: string): MarketStatus {
  const isCrypto = isCryptoPair(pair);
  const nyFormatted = formatTimeInZone(nowUtc, FOREX_MARKET_TIMEZONE, getDynamicOffsetLabel(nowUtc, FOREX_MARKET_TIMEZONE));

  if (isCrypto) {
    return {
      isOpen: true,
      is24x7: true,
      assetType: 'crypto',
      statusLabel: 'Aberto 24/7 (Cripto)',
      reopenDateUtc: null,
      nextCloseDateUtc: null,
      countdownMs: 0,
      nyTimeFormatted: nyFormatted,
    };
  }

  const ny = getZonedParts(nowUtc, FOREX_MARKET_TIMEZONE);
  const isClosed =
    ny.weekday === 6 ||
    (ny.weekday === 5 && ny.hour >= 17) ||
    (ny.weekday === 0 && ny.hour < 17);

  if (isClosed) {
    const daysUntilSunday = ny.weekday === 0 ? 0 : 7 - ny.weekday;
    const sunRef = new Date(Date.UTC(ny.year, ny.month - 1, ny.day + daysUntilSunday));
    const reopenMs = zonedTimeToUtcMs(
      sunRef.getUTCFullYear(),
      sunRef.getUTCMonth() + 1,
      sunRef.getUTCDate(),
      17,
      0,
      0,
      FOREX_MARKET_TIMEZONE
    );
    const reopenDateUtc = new Date(reopenMs);
    return {
      isOpen: false,
      is24x7: false,
      assetType: 'forex_gold',
      statusLabel: 'MERCADO FECHADO',
      reopenDateUtc,
      nextCloseDateUtc: null,
      countdownMs: Math.max(0, reopenMs - nowUtc.getTime()),
      nyTimeFormatted: nyFormatted,
    };
  }

  const daysUntilFriday = ny.weekday === 5 ? 0 : (5 - ny.weekday + 7) % 7;
  const friRef = new Date(Date.UTC(ny.year, ny.month - 1, ny.day + daysUntilFriday));
  const closeMs = zonedTimeToUtcMs(
    friRef.getUTCFullYear(),
    friRef.getUTCMonth() + 1,
    friRef.getUTCDate(),
    17,
    0,
    0,
    FOREX_MARKET_TIMEZONE
  );
  const nextCloseDateUtc = new Date(closeMs);

  return {
    isOpen: true,
    is24x7: false,
    assetType: 'forex_gold',
    statusLabel: 'MERCADO ABERTO',
    reopenDateUtc: null,
    nextCloseDateUtc,
    countdownMs: Math.max(0, closeMs - nowUtc.getTime()),
    nyTimeFormatted: nyFormatted,
  };
}

export function formatMarketReopenMessage(reopenDateUtc: Date, userTimeZone: string): string {
  const weekday = new Intl.DateTimeFormat('pt-PT', {
    timeZone: userTimeZone,
    weekday: 'long',
  }).format(reopenDateUtc);
  const hourMinute = formatHourMinuteInZone(reopenDateUtc, userTimeZone);
  return `MERCADO FECHADO. Reabre em ${weekday} às ${hourMinute}`;
}

interface SessionDef {
  id: 'sydney' | 'tokyo' | 'london' | 'new_york';
  name: string;
  timeZoneId: string;
  openHour: number;
  closeHour: number;
}

const SESSION_DEFS: SessionDef[] = [
  { id: 'sydney', name: 'Sydney', timeZoneId: 'Australia/Sydney', openHour: 8, closeHour: 17 },
  { id: 'tokyo', name: 'Tóquio', timeZoneId: 'Asia/Tokyo', openHour: 9, closeHour: 18 },
  { id: 'london', name: 'Londres', timeZoneId: 'Europe/London', openHour: 8, closeHour: 17 },
  { id: 'new_york', name: 'Nova Iorque', timeZoneId: 'America/New_York', openHour: 8, closeHour: 17 },
];

/**
 * Compute status and converted hours for Sydney, Tokyo, London, and New York sessions.
 * Uses each center's real IANA timezone and converts into user's IANA timezone via Intl.
 */
export function getTradingSessionsStatus(nowUtc: Date, userTimeZone: string): TradingSessionStatus[] {
  const forexStatus = getMarketStatus(nowUtc, 'EUR/USD');

  return SESSION_DEFS.map(def => {
    const local = getZonedParts(nowUtc, def.timeZoneId);
    const isWeekdayLocal = local.weekday >= 1 && local.weekday <= 5;
    const isWithinHours = local.hour >= def.openHour && local.hour < def.closeHour;
    const isOpen = forexStatus.isOpen && isWeekdayLocal && isWithinHours;

    // Pick next weekday date (or today if weekday) in the session's own IANA zone for accurate DST conversion
    let dayOffset = 0;
    if (local.weekday === 6) dayOffset = 2; // Sat -> Mon
    else if (local.weekday === 0) dayOffset = 1; // Sun -> Mon
    const ref = new Date(Date.UTC(local.year, local.month - 1, local.day + dayOffset));
    const y = ref.getUTCFullYear();
    const m = ref.getUTCMonth() + 1;
    const d = ref.getUTCDate();

    const openUtc = new Date(zonedTimeToUtcMs(y, m, d, def.openHour, 0, 0, def.timeZoneId));
    const closeUtc = new Date(zonedTimeToUtcMs(y, m, d, def.closeHour, 0, 0, def.timeZoneId));

    return {
      id: def.id,
      name: def.name,
      timeZoneId: def.timeZoneId,
      isOpen,
      openLocalUser: formatHourMinuteInZone(openUtc, userTimeZone),
      closeLocalUser: formatHourMinuteInZone(closeUtc, userTimeZone),
      currentTimeSession: formatHourMinuteInZone(nowUtc, def.timeZoneId),
    };
  });
}
