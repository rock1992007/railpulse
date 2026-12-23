import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import {
  addBooking,
  cancelUserBooking,
  getAlerts,
  getLiveRoutes,
  getRouteById,
  getUserBookings,
  getUserByToken,
  loginUser,
  pushAlert,
  registerUser,
  revokeSession,
} from './server/authStore';
import {
  connectLiveTranslationSession,
  getStationGuide,
  scoreRoutesWithDecisions,
  searchRailAdvisory,
} from './server/geminiService';
import { STATION_MAP } from './src/data/networkData';
import { calculateFare, detectCardBrand, generatePnr } from './src/utils/railLogic';
import type { AuthUser, Booking, PlatformAlert } from './src/types/rail';

const app = express();
app.use(express.json({ limit: '1mb' }));

// Track SSE clients for real-time platform change notifications
const sseClients = new Set<Response>();

function broadcastAlert(payload: { alert: PlatformAlert; routes: ReturnType<typeof getLiveRoutes> }) {
  const frame = `event: platform-alert\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return undefined;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : undefined;
}

interface AuthedRequest extends Request {
  authUser?: AuthUser;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const user = getUserByToken(extractBearer(req));
  if (!user) {
    res.status(401).json({ error: 'Please sign in to access your bookings.' });
    return;
  }
  req.authUser = user;
  next();
}

function formatApiError(error: unknown): { status: number; message: string } {
  if (error instanceof Error) {
    const customStatus = (error as Error & { status?: number }).status;
    if (customStatus && customStatus >= 400 && customStatus < 600) {
      return { status: customStatus, message: error.message };
    }
    return { status: 500, message: error.message || 'Upstream service error.' };
  }
  return { status: 500, message: 'Unexpected server error.' };
}

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Routes & live status board
app.get('/api/routes', (_req, res) => {
  res.json({ routes: getLiveRoutes(), alerts: getAlerts() });
});

app.get('/api/alerts', (_req, res) => {
  res.json({ alerts: getAlerts() });
});

// Server-Sent Events for real-time platform change notifications
app.get('/api/alerts/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  sseClients.add(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
});

// Trigger a real live platform change or delay broadcast
const simulateSchema = z.object({
  routeId: z.string().min(1).max(64).optional(),
  type: z.enum(['platform_change', 'delay', 'boarding', 'resolved']).optional(),
});

app.post('/api/alerts/simulate', (req, res) => {
  const parsed = simulateSchema.safeParse(req.body ?? {});
  const routes = getLiveRoutes();
  const requestedRoute = parsed.success && parsed.data.routeId
    ? routes.find((r) => r.id === parsed.data.routeId)
    : routes[Math.floor(Math.random() * Math.min(routes.length, 10))];

  if (!requestedRoute) {
    res.status(404).json({ error: 'No matching route found.' });
    return;
  }

  const origin = STATION_MAP[requestedRoute.originCode];
  const alertType = parsed.success && parsed.data.type ? parsed.data.type : 'platform_change';
  const candidatePlatforms = ['2', '3', '4', '6', '8', '11', '13', '14', '16', 'A', 'B'];
  const newPlatform =
    candidatePlatforms.find((p) => p !== requestedRoute.platform && p !== requestedRoute.previousPlatform) ?? '15';

  let alert: PlatformAlert;
  const nowIso = new Date().toISOString();
  const id = `al_${crypto.randomBytes(6).toString('hex')}`;

  if (alertType === 'platform_change') {
    alert = {
      id,
      routeId: requestedRoute.id,
      trainNumber: requestedRoute.trainNumber,
      stationCode: requestedRoute.originCode,
      stationName: origin?.name ?? requestedRoute.originCode,
      type: 'platform_change',
      previousPlatform: requestedRoute.platform,
      newPlatform,
      delayMinutes: requestedRoute.delayMinutes,
      message: `${requestedRoute.trainNumber} to ${STATION_MAP[requestedRoute.destinationCode]?.city ?? requestedRoute.destinationCode} reassigned from Platform ${requestedRoute.platform} to Platform ${newPlatform}.`,
      timestampIso: nowIso,
    };
  } else if (alertType === 'delay') {
    const added = requestedRoute.delayMinutes > 0 ? requestedRoute.delayMinutes + 5 : 12;
    alert = {
      id,
      routeId: requestedRoute.id,
      trainNumber: requestedRoute.trainNumber,
      stationCode: requestedRoute.originCode,
      stationName: origin?.name ?? requestedRoute.originCode,
      type: 'delay',
      delayMinutes: added,
      message: `${requestedRoute.trainNumber} is now delayed +${added} min due to track congestion ahead of departure.`,
      timestampIso: nowIso,
    };
  } else if (alertType === 'boarding') {
    alert = {
      id,
      routeId: requestedRoute.id,
      trainNumber: requestedRoute.trainNumber,
      stationCode: requestedRoute.originCode,
      stationName: origin?.name ?? requestedRoute.originCode,
      type: 'boarding',
      newPlatform: requestedRoute.platform,
      message: `${requestedRoute.trainNumber} is now boarding at Platform ${requestedRoute.platform}.`,
      timestampIso: nowIso,
    };
  } else {
    alert = {
      id,
      routeId: requestedRoute.id,
      trainNumber: requestedRoute.trainNumber,
      stationCode: requestedRoute.originCode,
      stationName: origin?.name ?? requestedRoute.originCode,
      type: 'resolved',
      delayMinutes: 0,
      message: `${requestedRoute.trainNumber} schedule recovered — now operating On Time from Platform ${requestedRoute.platform}.`,
      timestampIso: nowIso,
    };
  }

  const updated = pushAlert(alert);
  broadcastAlert(updated);
  res.json(updated);
});

// Authentication routes
const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

app.post('/api/auth/register', (req, res) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid registration data.' });
    return;
  }
  const result = registerUser(parsed.data);
  if (!result.ok) {
    res.status(409).json({ error: result.error });
    return;
  }
  res.status(201).json({ user: result.user, token: result.token });
});

app.post('/api/auth/login', (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a valid email and password.' });
    return;
  }
  const result = loginUser(parsed.data);
  if (!result.ok) {
    res.status(401).json({ error: result.error });
    return;
  }
  res.json({ user: result.user, token: result.token });
});

app.post('/api/auth/logout', (req, res) => {
  revokeSession(extractBearer(req));
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  const user = getUserByToken(extractBearer(req));
  if (!user) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  res.json({ user });
});

// Booking routes (authenticated, server-recomputed pricing)
const bookingSchema = z.object({
  routeId: z.string().min(1).max(64),
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  travelClass: z.enum(['standard', 'quiet', 'first']),
  passengers: z.number().int().min(1).max(6),
  promoCode: z.string().max(24).optional(),
  seats: z
    .array(
      z.object({
        coachNumber: z.number().int().min(1).max(20),
        coachLabel: z.string().min(1).max(60),
        seatCode: z.string().min(1).max(8),
        travelClass: z.enum(['standard', 'quiet', 'first']),
        fee: z.number().min(0).max(100),
      })
    )
    .min(1)
    .max(6),
  passengerDetails: z.object({
    fullName: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(160),
    phone: z.string().max(32).optional().default(''),
  }),
  payment: z.object({
    method: z.enum(['card', 'wallet', 'cash']),
    cardNumber: z.string().max(25).optional(),
  }),
});

app.get('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  res.json({ bookings: getUserBookings(req.authUser!.id) });
});

app.post('/api/bookings', requireAuth, (req: AuthedRequest, res) => {
  const parsed = bookingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid booking details.' });
    return;
  }
  const route = getRouteById(parsed.data.routeId);
  if (!route) {
    res.status(404).json({ error: 'Selected route was not found.' });
    return;
  }

  // Recompute fare on the server using canonical route prices
  const sanitizedSeats = parsed.data.seats.map((s) => {
    const coach = route.coaches.find((c) => c.number === s.coachNumber);
    return {
      coachNumber: s.coachNumber,
      coachLabel: coach?.label ?? s.coachLabel,
      seatCode: s.seatCode,
      travelClass: coach?.travelClass ?? parsed.data.travelClass,
      fee: coach?.seatFee ?? 0,
    };
  });

  const fare = calculateFare({
    baseFare: route.baseFare,
    travelClass: parsed.data.travelClass,
    passengers: parsed.data.passengers,
    selectedSeats: sanitizedSeats,
    promoCode: parsed.data.promoCode,
  });

  const bookingId = `bk_${crypto.randomBytes(6).toString('hex')}`;
  const cardDigits = (parsed.data.payment.cardNumber ?? '').replace(/\D/g, '');
  const booking: Booking = {
    id: bookingId,
    pnr: generatePnr(),
    userId: req.authUser!.id,
    routeId: route.id,
    trainNumber: route.trainNumber,
    operator: route.operator,
    originCode: route.originCode,
    originCity: STATION_MAP[route.originCode]?.city ?? route.originCode,
    destinationCode: route.destinationCode,
    destinationCity: STATION_MAP[route.destinationCode]?.city ?? route.destinationCode,
    travelDate: parsed.data.travelDate,
    departureTime: route.departureTime,
    arrivalTime: route.arrivalTime,
    durationMinutes: route.durationMinutes,
    platform: route.platform,
    travelClass: parsed.data.travelClass,
    passengers: parsed.data.passengers,
    passengerDetails: {
      fullName: parsed.data.passengerDetails.fullName,
      email: parsed.data.passengerDetails.email,
      phone: parsed.data.passengerDetails.phone ?? '',
    },
    seats: sanitizedSeats,
    fare,
    payment:
      parsed.data.payment.method === 'card'
        ? {
            method: 'card',
            cardBrand: detectCardBrand(cardDigits),
            last4: cardDigits.slice(-4) || '0000',
          }
        : parsed.data.payment.method === 'cash'
          ? {
              method: 'cash',
              cashStatus: 'due_at_counter',
              cashCounter: `${STATION_MAP[route.originCode]?.city ?? route.originCode} Ticket Counter`,
            }
          : { method: 'wallet' },
    status: 'confirmed',
    createdAtIso: new Date().toISOString(),
  };

  addBooking(booking);
  res.status(201).json({ booking });
});

app.patch('/api/bookings/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
  const bookingId = req.params.id;
  if (!bookingId || bookingId.length > 64) {
    res.status(400).json({ error: 'Invalid booking identifier.' });
    return;
  }
  const updated = cancelUserBooking(req.authUser!.id, bookingId);
  if (!updated) {
    res.status(404).json({ error: 'Booking not found.' });
    return;
  }
  res.json({ booking: updated });
});

// Gemini API: Search Grounding for live rail advisories
const advisorySchema = z.object({
  query: z.string().trim().min(3).max(400),
});

app.post('/api/gemini/advisory', async (req, res) => {
  const parsed = advisorySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter a travel advisory or disruption question.' });
    return;
  }
  try {
    const result = await searchRailAdvisory(parsed.data.query);
    res.json(result);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Gemini API: Maps Grounding for nearby station services & transit links
const stationGuideSchema = z.object({
  stationCode: z.string().trim().min(2).max(10),
  question: z.string().trim().min(3).max(300),
});

app.post('/api/gemini/station-guide', async (req, res) => {
  const parsed = stationGuideSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select a station and enter a question.' });
    return;
  }
  const station = STATION_MAP[parsed.data.stationCode.toUpperCase()];
  if (!station) {
    res.status(404).json({ error: 'Unknown station code.' });
    return;
  }
  try {
    const result = await getStationGuide({
      stationName: station.name,
      city: station.city,
      question: parsed.data.question,
      latitude: station.lat,
      longitude: station.lng,
    });
    res.json(result);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// Gemini Decisions API (gemini-decision-2) for calibrated route scoring
const scoreSchema = z.object({
  routeIds: z.array(z.string().min(1).max(64)).min(1).max(6),
  priority: z.enum(['reliability', 'speed', 'budget', 'comfort']),
  tightConnection: z.boolean().default(false),
});

app.post('/api/gemini/score-routes', async (req, res) => {
  const parsed = scoreSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select 1 to 6 routes and a priority to evaluate.' });
    return;
  }
  const liveRoutes = getLiveRoutes();
  const selected = parsed.data.routeIds
    .map((id) => liveRoutes.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  if (selected.length === 0) {
    res.status(404).json({ error: 'No matching routes found.' });
    return;
  }

  try {
    const result = await scoreRoutesWithDecisions({
      routes: selected,
      priority: parsed.data.priority,
      tightConnection: parsed.data.tightConnection,
    });
    res.json(result);
  } catch (error) {
    const formatted = formatApiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT ?? 3000);
  const server = http.createServer(app);

  // WebSocket bridge for Gemini Live Speech-to-Speech Translation (/ws/translate)
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (reqUrl.pathname === '/ws/translate') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, reqUrl);
      });
    }
    // Leave other upgrades (e.g. Vite) untouched
  });

  wss.on('connection', async (clientWs: WebSocket, _req: http.IncomingMessage, reqUrl: URL) => {
    const targetLang = reqUrl.searchParams.get('target') || 'es';
    const voice = reqUrl.searchParams.get('voice') || 'mirror';
    let session: Awaited<ReturnType<typeof connectLiveTranslationSession>> | null = null;
    let closed = false;

    const safeSend = (payload: unknown) => {
      if (clientWs.readyState === 1) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      session = await connectLiveTranslationSession({
        targetLanguageCode: targetLang,
        voiceName: voice,
        onInputTranscript: (text) => safeSend({ inputTranscript: text }),
        onOutputTranscript: (text) => safeSend({ outputTranscript: text }),
        onAudioChunk: (audio) => safeSend({ audio }),
        onInterrupted: () => safeSend({ interrupted: true }),
        onClose: (reason) => {
          if (!closed) {
            safeSend({ status: 'closed', reason });
          }
        },
        onError: (err) => {
          safeSend({ error: err.message });
        },
      });
      safeSend({ status: 'ready', targetLang, voice });
    } catch (error) {
      const formatted = formatApiError(error);
      safeSend({ error: formatted.message });
      clientWs.close();
      return;
    }

    clientWs.on('message', (data) => {
      if (!session || closed) return;
      try {
        const msg = JSON.parse(data.toString()) as { audio?: string };
        if (msg.audio && typeof msg.audio === 'string') {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        }
      } catch {
        // Ignore malformed audio frame
      }
    });

    clientWs.on('close', () => {
      closed = true;
      try {
        session?.close();
      } catch {
        // Ignore close error
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`RailPulse server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start RailPulse server:', err);
  process.exit(1);
});
