import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthUser, Booking, PlatformAlert, TrainRoute } from '../src/types/rail';
import { INITIAL_ALERTS, INITIAL_ROUTES } from '../src/data/networkData';
import { applyPlatformAlert } from '../src/utils/railLogic';

interface StoredUser {
  id: string;
  fullName: string;
  email: string;
  passwordSalt: string;
  passwordHash: string;
  memberTier: 'Commuter' | 'Frequent';
  createdAtIso: string;
}

interface StoreShape {
  users: StoredUser[];
  bookings: Booking[];
  alerts: PlatformAlert[];
}

interface SessionRecord {
  userId: string;
  expiresAtMs: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.resolve(DATA_DIR, 'railpulse-store.json');
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

let store: StoreShape = {
  users: [],
  bookings: [],
  alerts: [...INITIAL_ALERTS],
};

let liveRoutes: TrainRoute[] = INITIAL_ROUTES.map((r) => ({ ...r }));
const sessions = new Map<string, SessionRecord>();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadStore(): void {
  ensureDataDir();
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path configuration.');
  }
  if (!fs.existsSync(STORE_PATH)) {
    // Seed a single demo commuter account with a scrypt-hashed password only if user logs in manually
    const demoBookings: Booking[] = [];
    store = { users: [], bookings: demoBookings, alerts: [...INITIAL_ALERTS] };
    persistStore();
    return;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreShape>;
    store = {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : [],
      alerts: Array.isArray(parsed.alerts) && parsed.alerts.length > 0 ? parsed.alerts : [...INITIAL_ALERTS],
    };
  } catch {
    store = { users: [], bookings: [], alerts: [...INITIAL_ALERTS] };
  }
  // Apply persisted alerts to in-memory route board
  liveRoutes = INITIAL_ROUTES.map((r) => ({ ...r }));
  for (const alert of [...store.alerts].reverse()) {
    liveRoutes = applyPlatformAlert(liveRoutes, alert);
  }
}

function persistStore(): void {
  ensureDataDir();
  if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path configuration.');
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function toPublicUser(user: StoredUser): AuthUser {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    memberTier: user.memberTier,
    createdAtIso: user.createdAtIso,
  };
}

export function createSession(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { userId, expiresAtMs: Date.now() + SESSION_TTL_MS });
  return token;
}

export function revokeSession(token: string | undefined): void {
  if (!token) return;
  sessions.delete(token);
}

export function getUserByToken(token: string | undefined): AuthUser | null {
  if (!token) return null;
  const record = sessions.get(token);
  if (!record) return null;
  if (Date.now() > record.expiresAtMs) {
    sessions.delete(token);
    return null;
  }
  const user = store.users.find((u) => u.id === record.userId);
  return user ? toPublicUser(user) : null;
}

export function registerUser(params: {
  fullName: string;
  email: string;
  password: string;
}): { ok: true; user: AuthUser; token: string } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  if (store.users.some((u) => u.email === email)) {
    return { ok: false, error: 'An account with this email already exists. Try signing in instead.' };
  }
  const { salt, hash } = hashPassword(params.password);
  const user: StoredUser = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    fullName: params.fullName.trim(),
    email,
    passwordSalt: salt,
    passwordHash: hash,
    memberTier: 'Commuter',
    createdAtIso: new Date().toISOString(),
  };
  store.users.push(user);
  persistStore();
  const token = createSession(user.id);
  return { ok: true, user: toPublicUser(user), token };
}

export function loginUser(params: {
  email: string;
  password: string;
}): { ok: true; user: AuthUser; token: string } | { ok: false; error: string } {
  const email = params.email.trim().toLowerCase();
  const user = store.users.find((u) => u.email === email);
  if (!user || !verifyPassword(params.password, user.passwordSalt, user.passwordHash)) {
    return { ok: false, error: 'Invalid email or password.' };
  }
  const token = createSession(user.id);
  return { ok: true, user: toPublicUser(user), token };
}

export function getUserBookings(userId: string): Booking[] {
  return store.bookings
    .filter((b) => b.userId === userId)
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
}

export function addBooking(booking: Booking): Booking {
  store.bookings.unshift(booking);
  // Upgrade member tier after 3 bookings
  if (booking.userId) {
    const user = store.users.find((u) => u.id === booking.userId);
    const count = store.bookings.filter((b) => b.userId === booking.userId).length;
    if (user && count >= 3 && user.memberTier !== 'Frequent') {
      user.memberTier = 'Frequent';
    }
  }
  persistStore();
  return booking;
}

export function cancelUserBooking(userId: string, bookingId: string): Booking | null {
  const target = store.bookings.find((b) => b.id === bookingId && b.userId === userId);
  if (!target) return null;
  target.status = 'cancelled';
  persistStore();
  return target;
}

export function getLiveRoutes(): TrainRoute[] {
  return liveRoutes;
}

export function getRouteById(routeId: string): TrainRoute | undefined {
  return liveRoutes.find((r) => r.id === routeId);
}

export function getAlerts(): PlatformAlert[] {
  return store.alerts.slice(0, 25);
}

export function pushAlert(alert: PlatformAlert): { alert: PlatformAlert; routes: TrainRoute[] } {
  store.alerts.unshift(alert);
  if (store.alerts.length > 30) {
    store.alerts = store.alerts.slice(0, 30);
  }
  liveRoutes = applyPlatformAlert(liveRoutes, alert);
  persistStore();
  return { alert, routes: liveRoutes };
}

loadStore();
