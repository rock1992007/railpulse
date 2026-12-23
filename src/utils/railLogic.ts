import type {
  FareBreakdown,
  PlatformAlert,
  RouteSearchFilters,
  SelectedSeat,
  TrainRoute,
  TravelClass,
} from '../types/rail';

export const CLASS_MULTIPLIERS: Record<TravelClass, number> = {
  standard: 1.0,
  quiet: 1.15,
  first: 1.65,
};

export const PROMO_CODES: Record<string, number> = {
  RAIL15: 0.15,
  EXPRESS10: 0.1,
};

export const SERVICE_FEE_PER_PASSENGER = 2.5;

export function formatDuration(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatCurrency(amount: number, currency = 'INR'): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function calculateFare(params: {
  baseFare: number;
  travelClass: TravelClass;
  passengers: number;
  selectedSeats: SelectedSeat[];
  promoCode?: string;
}): FareBreakdown {
  const count = Math.max(1, Math.floor(params.passengers));
  const baseTotal = roundMoney(params.baseFare * count);
  const multiplier = CLASS_MULTIPLIERS[params.travelClass] ?? 1;
  const classSurcharge = roundMoney(baseTotal * (multiplier - 1));
  const seatFees = roundMoney(params.selectedSeats.reduce((sum, s) => sum + s.fee, 0));
  const serviceFee = roundMoney(SERVICE_FEE_PER_PASSENGER * count);

  const normalizedPromo = (params.promoCode ?? '').trim().toUpperCase();
  const discountRate = PROMO_CODES[normalizedPromo] ?? 0;
  const discountable = baseTotal + classSurcharge;
  const discount = discountRate > 0 ? roundMoney(discountable * discountRate) : 0;

  const total = roundMoney(Math.max(0, baseTotal + classSurcharge + seatFees + serviceFee - discount));

  return {
    baseTotal,
    classSurcharge,
    seatFees,
    serviceFee,
    discount,
    total,
    promoApplied: discountRate > 0 ? normalizedPromo : null,
  };
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function filterAndSortRoutes(
  routes: TrainRoute[],
  filters: RouteSearchFilters,
  stationLookup: Record<string, { city: string; name: string }>
): TrainRoute[] {
  const query = filters.searchQuery.trim().toLowerCase();

  const filtered = routes.filter((route) => {
    if (filters.originCode && filters.originCode !== 'ALL' && route.originCode !== filters.originCode) {
      return false;
    }
    if (
      filters.destinationCode &&
      filters.destinationCode !== 'ALL' &&
      route.destinationCode !== filters.destinationCode
    ) {
      return false;
    }
    if (filters.directOnly && route.intermediateStops.length > 0) {
      return false;
    }
    if (filters.onTimeOnly && route.delayMinutes > 0) {
      return false;
    }
    if (filters.travelClass !== 'all') {
      const hasClass = route.coaches.some((c) => c.travelClass === filters.travelClass);
      if (!hasClass) return false;
    }
    if (query) {
      const origin = stationLookup[route.originCode];
      const dest = stationLookup[route.destinationCode];
      const haystack = [
        route.trainNumber,
        route.operator,
        route.lineName,
        route.originCode,
        route.destinationCode,
        origin?.city ?? '',
        origin?.name ?? '',
        dest?.city ?? '',
        dest?.name ?? '',
        ...route.intermediateStops,
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  switch (filters.sortBy) {
    case 'fastest':
      sorted.sort((a, b) => a.durationMinutes - b.durationMinutes);
      break;
    case 'cheapest':
      sorted.sort((a, b) => a.baseFare - b.baseFare);
      break;
    case 'reliability':
      sorted.sort((a, b) => b.onTimePercent - a.onTimePercent || a.delayMinutes - b.delayMinutes);
      break;
    case 'earliest':
    default:
      sorted.sort((a, b) => a.departureTime.localeCompare(b.departureTime));
      break;
  }

  return sorted;
}

export function toggleSeatSelection(params: {
  current: SelectedSeat[];
  candidate: SelectedSeat;
  maxPassengers: number;
  occupiedSeats: string[];
}): { next: SelectedSeat[]; error: string | null } {
  if (params.occupiedSeats.includes(params.candidate.seatCode)) {
    return { next: params.current, error: `Seat ${params.candidate.seatCode} is already occupied.` };
  }

  const existingIndex = params.current.findIndex(
    (s) => s.coachNumber === params.candidate.coachNumber && s.seatCode === params.candidate.seatCode
  );

  if (existingIndex >= 0) {
    const next = params.current.filter((_, idx) => idx !== existingIndex);
    return { next, error: null };
  }

  if (params.current.length >= params.maxPassengers) {
    if (params.maxPassengers === 1) {
      return { next: [params.candidate], error: null };
    }
    return {
      next: params.current,
      error: `You can select up to ${params.maxPassengers} seat${params.maxPassengers === 1 ? '' : 's'}. Deselect one first.`,
    };
  }

  return { next: [...params.current, params.candidate], error: null };
}

export interface CheckoutValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function validateCheckoutForm(input: {
  fullName: string;
  email: string;
  phone: string;
  method: 'card' | 'wallet' | 'cash';
  cardNumber?: string;
  expiry?: string;
  cvv?: string;
}): CheckoutValidationResult {
  const errors: Record<string, string> = {};

  if (!input.fullName.trim() || input.fullName.trim().length < 2) {
    errors.fullName = 'Enter the primary passenger full name.';
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address for your e-ticket.';
  }

  if (input.phone.trim() && !/^[+\d][\d\s()-]{6,20}$/.test(input.phone.trim())) {
    errors.phone = 'Enter a valid phone number or leave blank.';
  }

  if (input.method === 'card') {
    const digits = (input.cardNumber ?? '').replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) {
      errors.cardNumber = 'Enter a valid 13–19 digit card number.';
    }

    const exp = (input.expiry ?? '').trim();
    const expMatch = /^(\d{2})\/(\d{2})$/.exec(exp);
    if (!expMatch) {
      errors.expiry = 'Use MM/YY format.';
    } else {
      const month = Number(expMatch[1]);
      if (month < 1 || month > 12) {
        errors.expiry = 'Month must be between 01 and 12.';
      }
    }

    const cvv = (input.cvv ?? '').replace(/\D/g, '');
    if (cvv.length < 3 || cvv.length > 4) {
      errors.cvv = 'Enter a 3 or 4 digit security code.';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateAuthInput(input: {
  mode: 'login' | 'register';
  fullName?: string;
  email: string;
  password: string;
}): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  if (input.mode === 'register' && (!input.fullName || input.fullName.trim().length < 2)) {
    errors.fullName = 'Enter your full name (at least 2 characters).';
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    errors.email = 'Enter a valid email address.';
  }

  if (!input.password || input.password.length < 6) {
    errors.password = 'Password must be at least 6 characters.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function applyPlatformAlert(routes: TrainRoute[], alert: PlatformAlert): TrainRoute[] {
  return routes.map((route) => {
    if (route.id !== alert.routeId) return route;
    if (alert.type === 'platform_change' && alert.newPlatform) {
      const platformChanged = alert.newPlatform !== route.platform;
      return {
        ...route,
        previousPlatform: platformChanged ? route.platform : route.previousPlatform,
        platform: alert.newPlatform,
        status: 'platform_changed',
        delayMinutes: alert.delayMinutes ?? route.delayMinutes,
        lastUpdatedIso: alert.timestampIso,
      };
    }
    if (alert.type === 'delay') {
      return {
        ...route,
        status: 'delayed',
        delayMinutes: alert.delayMinutes ?? Math.max(route.delayMinutes, 10),
        lastUpdatedIso: alert.timestampIso,
      };
    }
    if (alert.type === 'boarding') {
      return {
        ...route,
        status: 'boarding',
        platform: alert.newPlatform ?? route.platform,
        lastUpdatedIso: alert.timestampIso,
      };
    }
    if (alert.type === 'resolved') {
      return {
        ...route,
        status: 'on_time',
        delayMinutes: 0,
        lastUpdatedIso: alert.timestampIso,
      };
    }
    return route;
  });
}

export function generatePnr(seedInput?: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = 'RP';
  if (seedInput) {
    let hash = 2166136261;
    for (let i = 0; i < seedInput.length; i++) {
      hash ^= seedInput.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    for (let i = 0; i < 6; i++) {
      hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
      result += chars[Math.abs(hash) % chars.length];
    }
    return result;
  }
  for (let i = 0; i < 6; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

export function statusLabel(status: TrainRoute['status'], delayMinutes = 0): string {
  switch (status) {
    case 'delayed':
      return delayMinutes > 0 ? `Delayed +${delayMinutes}m` : 'Delayed';
    case 'platform_changed':
      return 'Platform Changed';
    case 'boarding':
      return 'Boarding Now';
    case 'on_time':
    default:
      return 'On Time';
  }
}

export function detectCardBrand(cardNumber: string): string {
  const digits = cardNumber.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^5[1-5]/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  return 'Card';
}

export function formatCardInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function buildQrMatrix(code: string, size = 15): boolean[][] {
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const placeFinder = (row: number, col: number) => {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const border = r === 0 || r === 4 || c === 0 || c === 4;
        const center = r === 2 && c === 2;
        matrix[row + r][col + c] = border || center;
      }
    }
  };

  placeFinder(0, 0);
  placeFinder(0, size - 5);
  placeFinder(size - 5, 0);

  let hash = 5381;
  for (let i = 0; i < code.length; i++) {
    hash = ((hash << 5) + hash + code.charCodeAt(i)) | 0;
  }

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 6 && c < 6;
      const inTopRight = r < 6 && c >= size - 6;
      const inBottomLeft = r >= size - 6 && c < 6;
      if (inTopLeft || inTopRight || inBottomLeft) continue;
      hash = (Math.imul(hash, 1664525) + 1013904223) | 0;
      matrix[r][c] = (hash & 1) === 1;
    }
  }

  return matrix;
}
