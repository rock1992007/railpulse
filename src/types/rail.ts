export type TravelClass = 'standard' | 'first' | 'quiet';

export type RouteStatus = 'on_time' | 'delayed' | 'platform_changed' | 'boarding';

export type SortOption = 'earliest' | 'fastest' | 'cheapest' | 'reliability';

export type AppView = 'search' | 'board' | 'map' | 'trips';

export interface Station {
  code: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  /** Normalized SVG coordinates on the 1000 x 560 interactive corridor canvas */
  mapX: number;
  mapY: number;
  platforms: number;
  hubTier: 'major' | 'interchange' | 'regional';
  facilities: string[];
}

export interface CorridorEdge {
  from: string;
  to: string;
  distanceKm: number;
  maxSpeedKmh: number;
  lineName: string;
  color: string;
}

export interface CoachLayout {
  id: string;
  number: number;
  label: string;
  travelClass: TravelClass;
  rows: number;
  /** 2+2 for standard/quiet, 2+1 for first class */
  columns: string[];
  aisleAfterIndex: number;
  occupiedSeats: string[];
  seatFee: number;
}

export interface TrainRoute {
  id: string;
  trainNumber: string;
  operator: string;
  lineName: string;
  originCode: string;
  destinationCode: string;
  intermediateStops: string[];
  departureTime: string; // HH:MM
  arrivalTime: string; // HH:MM
  durationMinutes: number;
  distanceKm: number;
  baseFare: number;
  platform: string;
  previousPlatform?: string;
  status: RouteStatus;
  delayMinutes: number;
  onTimePercent: number;
  seatsRemaining: number;
  coaches: CoachLayout[];
  amenities: string[];
  co2Kg: number;
  lastUpdatedIso: string;
}

export interface PlatformAlert {
  id: string;
  routeId: string;
  trainNumber: string;
  stationCode: string;
  stationName: string;
  type: 'platform_change' | 'delay' | 'boarding' | 'resolved';
  previousPlatform?: string;
  newPlatform?: string;
  delayMinutes?: number;
  message: string;
  timestampIso: string;
  read?: boolean;
}

export interface RouteSearchFilters {
  originCode: string;
  destinationCode: string;
  travelDate: string;
  passengers: number;
  travelClass: TravelClass | 'all';
  directOnly: boolean;
  onTimeOnly: boolean;
  sortBy: SortOption;
  searchQuery: string;
}

export interface SelectedSeat {
  coachNumber: number;
  coachLabel: string;
  seatCode: string;
  travelClass: TravelClass;
  fee: number;
}

export interface FareBreakdown {
  baseTotal: number;
  classSurcharge: number;
  seatFees: number;
  serviceFee: number;
  discount: number;
  total: number;
  promoApplied: string | null;
}

export interface BookingPassenger {
  fullName: string;
  email: string;
  phone: string;
}

export interface PaymentSummary {
  method: 'card' | 'wallet' | 'cash';
  cardBrand?: string;
  last4?: string;
  cashStatus?: 'due_at_counter' | 'paid';
  cashCounter?: string;
}

export interface Booking {
  id: string;
  pnr: string;
  userId: string | null;
  routeId: string;
  trainNumber: string;
  operator: string;
  originCode: string;
  originCity: string;
  destinationCode: string;
  destinationCity: string;
  travelDate: string;
  departureTime: string;
  arrivalTime: string;
  durationMinutes: number;
  platform: string;
  travelClass: TravelClass;
  passengers: number;
  passengerDetails: BookingPassenger;
  seats: SelectedSeat[];
  fare: FareBreakdown;
  payment: PaymentSummary;
  status: 'confirmed' | 'cancelled';
  createdAtIso: string;
}

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  memberTier: 'Commuter' | 'Frequent';
  createdAtIso: string;
}

export interface GroundedSource {
  title?: string;
  url: string;
}

export interface MapsPlace {
  name?: string;
  url: string;
  reviewSnippets?: string[];
}

export interface RouteDecisionScore {
  routeId: string;
  trainNumber: string;
  delayRiskProbability: number;
  delayRiskConfidence: number;
  reliabilityScore: number; // 0..4 rubric normalized display
  reliabilityNormalized: number; // 0..100
  reliabilityLabel: string;
  recommendationTag: 'best_overall' | 'fastest' | 'budget' | 'reliable';
}

export interface RouteDecisionResponse {
  bestRouteId: string | null;
  bestRouteTrainNumber: string | null;
  bestChoiceReason: string;
  bestChoiceConfidence: number;
  scores: RouteDecisionScore[];
}

export interface LiveTranslationLang {
  code: string;
  name: string;
  nativeName: string;
}
