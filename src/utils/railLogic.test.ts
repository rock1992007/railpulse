import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPlatformAlert,
  buildQrMatrix,
  calculateFare,
  filterAndSortRoutes,
  formatDuration,
  generatePnr,
  toggleSeatSelection,
  validateAuthInput,
  validateCheckoutForm,
} from './railLogic';
import { INITIAL_ROUTES, STATION_MAP } from '../data/networkData';
import type { PlatformAlert, RouteSearchFilters } from '../types/rail';

test('formatDuration handles minutes, exact hours, and mixed durations', () => {
  assert.equal(formatDuration(45), '45m');
  assert.equal(formatDuration(120), '2h');
  assert.equal(formatDuration(136), '2h 16m');
});

test('calculateFare computes base fare, class multiplier, seat fees, service fee, and promo discount', () => {
  const result = calculateFare({
    baseFare: 100,
    travelClass: 'first',
    passengers: 2,
    selectedSeats: [
      { coachNumber: 1, coachLabel: 'First', seatCode: '1A', travelClass: 'first', fee: 10 },
      { coachNumber: 1, coachLabel: 'First', seatCode: '1B', travelClass: 'first', fee: 0 },
    ],
    promoCode: 'rail15',
  });

  assert.equal(result.baseTotal, 200);
  assert.equal(result.classSurcharge, 130);
  assert.equal(result.seatFees, 10);
  assert.equal(result.serviceFee, 5);
  assert.equal(result.discount, 49.5);
  assert.equal(result.promoApplied, 'RAIL15');
  assert.equal(result.total, 295.5);
});

test('calculateFare ignores invalid promo codes', () => {
  const result = calculateFare({
    baseFare: 50,
    travelClass: 'standard',
    passengers: 1,
    selectedSeats: [],
    promoCode: 'NOPE99',
  });
  assert.equal(result.discount, 0);
  assert.equal(result.promoApplied, null);
  assert.equal(result.total, 52.5);
});

test('filterAndSortRoutes filters by origin, destination, direct only, and sorts cheapest', () => {
  const filters: RouteSearchFilters = {
    originCode: 'SBC',
    destinationCode: 'WFD',
    travelDate: '2026-12-22',
    passengers: 1,
    travelClass: 'all',
    directOnly: false,
    onTimeOnly: false,
    sortBy: 'cheapest',
    searchQuery: '',
  };

  const results = filterAndSortRoutes(INITIAL_ROUTES, filters, STATION_MAP);
  assert.equal(results.length, 3);
  assert.equal(results[0].baseFare, 35);
  assert.equal(results[2].baseFare, 60);

  const directResults = filterAndSortRoutes(
    INITIAL_ROUTES,
    { ...filters, directOnly: true },
    STATION_MAP
  );
  assert.equal(directResults.length, 2);
});

test('toggleSeatSelection rejects occupied seats and respects max passenger limit', () => {
  const occupied = ['1A'];
  const blocked = toggleSeatSelection({
    current: [],
    candidate: { coachNumber: 3, coachLabel: 'Standard', seatCode: '1A', travelClass: 'standard', fee: 0 },
    maxPassengers: 2,
    occupiedSeats: occupied,
  });
  assert.equal(blocked.next.length, 0);
  assert.ok(blocked.error);

  const first = toggleSeatSelection({
    current: [],
    candidate: { coachNumber: 3, coachLabel: 'Standard', seatCode: '2A', travelClass: 'standard', fee: 0 },
    maxPassengers: 2,
    occupiedSeats: occupied,
  });
  const second = toggleSeatSelection({
    current: first.next,
    candidate: { coachNumber: 3, coachLabel: 'Standard', seatCode: '2B', travelClass: 'standard', fee: 0 },
    maxPassengers: 2,
    occupiedSeats: occupied,
  });
  const third = toggleSeatSelection({
    current: second.next,
    candidate: { coachNumber: 3, coachLabel: 'Standard', seatCode: '2C', travelClass: 'standard', fee: 0 },
    maxPassengers: 2,
    occupiedSeats: occupied,
  });
  assert.equal(third.next.length, 2);
  assert.ok(third.error);

  const toggledOff = toggleSeatSelection({
    current: second.next,
    candidate: { coachNumber: 3, coachLabel: 'Standard', seatCode: '2A', travelClass: 'standard', fee: 0 },
    maxPassengers: 2,
    occupiedSeats: occupied,
  });
  assert.equal(toggledOff.next.length, 1);
  assert.equal(toggledOff.next[0].seatCode, '2B');
});

test('validateCheckoutForm rejects invalid card details and accepts valid wallet checkout', () => {
  const invalidCard = validateCheckoutForm({
    fullName: 'A',
    email: 'not-an-email',
    phone: '',
    method: 'card',
    cardNumber: '1234',
    expiry: '19/30',
    cvv: '1',
  });
  assert.equal(invalidCard.valid, false);
  assert.ok(invalidCard.errors.fullName);
  assert.ok(invalidCard.errors.email);
  assert.ok(invalidCard.errors.cardNumber);
  assert.ok(invalidCard.errors.expiry);
  assert.ok(invalidCard.errors.cvv);

  const validWallet = validateCheckoutForm({
    fullName: 'Claire Moreau',
    email: 'claire@example.com',
    phone: '+33 1 42 68 53 00',
    method: 'wallet',
  });
  assert.equal(validWallet.valid, true);

  const validCash = validateCheckoutForm({
    fullName: 'Arjun Rao',
    email: 'arjun@example.com',
    phone: '+91 98450 12345',
    method: 'cash',
  });
  assert.equal(validCash.valid, true);
});

test('validateAuthInput checks registration fields properly', () => {
  const bad = validateAuthInput({ mode: 'register', fullName: '', email: 'bad', password: '123' });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.fullName);
  assert.ok(bad.errors.email);
  assert.ok(bad.errors.password);

  const good = validateAuthInput({
    mode: 'register',
    fullName: 'Marco Rossi',
    email: 'marco@example.com',
    password: 'securePassword1',
  });
  assert.equal(good.valid, true);
});

test('applyPlatformAlert immutably updates matching route platform and status', () => {
  const alert: PlatformAlert = {
    id: 'al-test',
    routeId: 'rt-101',
    trainNumber: 'SWR 06531',
    stationCode: 'SBC',
    stationName: 'KSR Bengaluru City Junction',
    type: 'platform_change',
    previousPlatform: '9',
    newPlatform: '14',
    delayMinutes: 8,
    message: 'Moved to platform 14',
    timestampIso: '2026-12-21T17:00:00.000Z',
  };

  const next = applyPlatformAlert(INITIAL_ROUTES, alert);
  const updated = next.find((r) => r.id === 'rt-101');
  const original = INITIAL_ROUTES.find((r) => r.id === 'rt-101');
  assert.equal(updated?.platform, '14');
  assert.equal(updated?.previousPlatform, '9');
  assert.equal(updated?.status, 'platform_changed');
  assert.equal(updated?.delayMinutes, 8);
  assert.equal(original?.platform, '9');
});

test('generatePnr and buildQrMatrix are deterministic with seed input', () => {
  assert.equal(generatePnr('booking-1'), generatePnr('booking-1'));
  assert.equal(generatePnr('booking-1').length, 8);
  const matrix = buildQrMatrix('RPAB12CD', 15);
  assert.equal(matrix.length, 15);
  assert.equal(matrix[0].length, 15);
  assert.equal(matrix[0][0], true);
  assert.equal(matrix[2][2], true);
});
