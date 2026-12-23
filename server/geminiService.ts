import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import type {
  GroundedSource,
  MapsPlace,
  RouteDecisionResponse,
  RouteDecisionScore,
  TrainRoute,
} from '../src/types/rail';

const DEFAULT_HEADERS = { 'User-Agent': 'aistudio-build' };

function getApiKey(): string | undefined {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key && key.length > 0 ? key : undefined;
}

// Default Interactions API client
export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: DEFAULT_HEADERS },
});

// Decisions API requires v1beta on @google/genai >= 3.2.0
export const decisionsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: DEFAULT_HEADERS },
});

// Live API (BidiGenerateContent) requires v1beta
export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: DEFAULT_HEADERS },
});

export function ensureGeminiConfigured(): void {
  if (!getApiKey()) {
    const err = new Error(
      'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets to enable live Gemini features.'
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }
}

export async function searchRailAdvisory(query: string): Promise<{
  text: string;
  sources: GroundedSource[];
}> {
  ensureGeminiConfigured();

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are a concise rail travel operations analyst focused on Bengaluru (South Western Railway / suburban rail) and Indian Railways advisories. Provide up-to-date, factual information on train disruptions, engineering works, route advisories, and station alerts. Cite key dates and keep the answer structured and scannable in plain paragraphs and concise bullet points.',
    input: query,
    tools: [{ type: 'google_search' }],
    store: false,
  });

  const sourcesByUrl = new Map<string, GroundedSource>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !sourcesByUrl.has(ann.url)) {
              sourcesByUrl.set(ann.url, { url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }

  return {
    text: interaction.output_text?.trim() || 'No grounded rail advisory text returned for this query.',
    sources: Array.from(sourcesByUrl.values()),
  };
}

export async function getStationGuide(params: {
  stationName: string;
  city: string;
  question: string;
  latitude?: number;
  longitude?: number;
}): Promise<{
  text: string;
  places: MapsPlace[];
}> {
  ensureGeminiConfigured();

  const mapsTool: { type: 'google_maps'; latitude?: number; longitude?: number } = {
    type: 'google_maps',
  };
  if (typeof params.latitude === 'number' && typeof params.longitude === 'number') {
    mapsTool.latitude = params.latitude;
    mapsTool.longitude = params.longitude;
  }

  const prompt = `Near ${params.stationName} in ${params.city}: ${params.question}. Focus on real, walkable places, transit connections, coffee shops, luggage options, or hotels useful for rail passengers.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    tools: [mapsTool],
    store: false,
  });

  const placesByUrl = new Map<string, MapsPlace>();
  for (const step of interaction.steps ?? []) {
    if (step.type === 'google_maps_result') {
      for (const res of step.result ?? []) {
        for (const place of res.places ?? []) {
          if (place.url) {
            const snippets = Array.isArray(place.review_snippets)
              ? place.review_snippets
                  .map((s: unknown) =>
                    typeof s === 'string'
                      ? s
                      : s && typeof s === 'object' && 'text' in s && typeof (s as { text?: unknown }).text === 'string'
                        ? (s as { text: string }).text
                        : ''
                  )
                  .filter(Boolean)
                  .slice(0, 2)
              : undefined;
            placesByUrl.set(place.url, {
              name: place.name,
              url: place.url,
              reviewSnippets: snippets,
            });
          }
        }
      }
    } else if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'place_citation' && ann.url && !placesByUrl.has(ann.url)) {
              placesByUrl.set(ann.url, {
                name: ann.name,
                url: ann.url,
              });
            } else if (ann.type === 'url_citation' && ann.url && !placesByUrl.has(ann.url)) {
              placesByUrl.set(ann.url, {
                name: ann.title,
                url: ann.url,
              });
            }
          }
        }
      }
    }
  }

  return {
    text: interaction.output_text?.trim() || 'No station guide details returned.',
    places: Array.from(placesByUrl.values()),
  };
}

export async function scoreRoutesWithDecisions(params: {
  routes: TrainRoute[];
  priority: 'reliability' | 'speed' | 'budget' | 'comfort';
  tightConnection: boolean;
}): Promise<RouteDecisionResponse> {
  ensureGeminiConfigured();

  const candidateRoutes = params.routes.slice(0, 6);
  if (candidateRoutes.length === 0) {
    return {
      bestRouteId: null,
      bestRouteTrainNumber: null,
      bestChoiceReason: 'No candidate routes matched the current search.',
      bestChoiceConfidence: 0,
      scores: [],
    };
  }

  const routeSummaries = candidateRoutes.map((r) => ({
    id: r.id,
    trainNumber: r.trainNumber,
    operator: r.operator,
    origin: r.originCode,
    destination: r.destinationCode,
    durationMinutes: r.durationMinutes,
    stops: r.intermediateStops.length,
    baseFareEur: r.baseFare,
    delayMinutes: r.delayMinutes,
    status: r.status,
    onTimePercent: r.onTimePercent,
    amenities: r.amenities,
  }));

  const choiceCriteria: Record<string, string> = {};
  for (const r of routeSummaries) {
    choiceCriteria[r.id] =
      `${r.trainNumber} (${r.operator}): ${r.durationMinutes} min, ${r.stops} stop(s), INR ${r.baseFareEur}, ${r.onTimePercent}% on-time, current delay ${r.delayMinutes} min.`;
  }

  const rubric = [
    'High disruption risk: major delay or low punctuality below 80%.',
    'Below average reliability: noticeable delays or multiple stops.',
    'Average reliability: standard schedule with minor variability.',
    'Strong reliability: high punctuality above 90% and minimal delay.',
    'Excellent reliability: direct or near-direct service with 95%+ on-time rate and no current delay.',
  ];

  // Build mixed-type batch questions across all candidate routes in a single zero-token call
  const questions: Record<
    string,
    | { type: 'choice'; instructions: string; criteria: Record<string, string> }
    | { type: 'noul'; instructions: string; criteria: { true_description: string; false_description: string } }
    | { type: 'score'; instructions: string; criteria: string[] }
  > = {
    best_route: {
      type: 'choice',
      instructions: `Which single train route best matches a passenger optimizing for "${params.priority}"${
        params.tightConnection ? ' who also has a tight onward connection under 25 minutes' : ''
      }?`,
      criteria: choiceCriteria,
    },
  };

  for (const r of routeSummaries) {
    questions[`risk_${r.id}`] = {
      type: 'noul',
      instructions: `Does train ${r.trainNumber} (delay=${r.delayMinutes}m, onTime=${r.onTimePercent}%, status=${r.status}, stops=${r.stops}) carry a notable risk of missing a tight transfer or arriving late?`,
      criteria: {
        true_description: 'Currently delayed, platform changed with delay, or lower historical punctuality.',
        false_description: 'Running on time or boarding with strong punctuality above 92%.',
      },
    };
    questions[`rel_${r.id}`] = {
      type: 'score',
      instructions: `Rate the overall schedule reliability and travel smoothness of train ${r.trainNumber}.`,
      criteria: rubric,
    };
  }

  const result = await decisionsAi.decisions.create({
    model: 'gemini-decision-2',
    input: [
      {
        type: 'text',
        text: `Traveler priority: ${params.priority}. Tight connection: ${params.tightConnection}.\n`,
      },
      {
        type: 'text',
        text: JSON.stringify({ routes: routeSummaries }),
      },
    ],
    questions,
  });

  const answers = result.answers ?? {};
  const bestAnswer = answers.best_route;
  const bestRouteId = bestAnswer?.type === 'choice' ? bestAnswer.choice : candidateRoutes[0].id;
  const bestChoiceConfidence = bestAnswer?.type === 'choice' ? bestAnswer.confidence : 0;
  const bestRoute = candidateRoutes.find((r) => r.id === bestRouteId) ?? candidateRoutes[0];

  const minDuration = Math.min(...candidateRoutes.map((r) => r.durationMinutes));
  const minFare = Math.min(...candidateRoutes.map((r) => r.baseFare));

  const scores: RouteDecisionScore[] = candidateRoutes.map((r) => {
    const riskAns = answers[`risk_${r.id}`];
    const relAns = answers[`rel_${r.id}`];

    const delayRiskProbability = riskAns?.type === 'noul' ? riskAns.noul : 0;
    const delayRiskConfidence = riskAns?.type === 'noul' ? riskAns.confidence : 0;

    const reliabilityScore = relAns?.type === 'score' ? relAns.score : 0;
    const reliabilityNormalized = Math.round((reliabilityScore / (rubric.length - 1)) * 100);
    const topIdx =
      relAns?.type === 'score'
        ? Object.entries(relAns.probabilities).sort(([, a], [, b]) => b - a)[0]?.[0]
        : undefined;
    const reliabilityLabel =
      topIdx !== undefined && relAns?.type === 'score'
        ? relAns.legend[topIdx]?.split(':')[0] ?? 'Evaluated'
        : 'Evaluated';

    let recommendationTag: RouteDecisionScore['recommendationTag'] = 'reliable';
    if (r.id === bestRouteId) recommendationTag = 'best_overall';
    else if (r.durationMinutes === minDuration) recommendationTag = 'fastest';
    else if (r.baseFare === minFare) recommendationTag = 'budget';

    return {
      routeId: r.id,
      trainNumber: r.trainNumber,
      delayRiskProbability,
      delayRiskConfidence,
      reliabilityScore,
      reliabilityNormalized,
      reliabilityLabel,
      recommendationTag,
    };
  });

  return {
    bestRouteId: bestRoute.id,
    bestRouteTrainNumber: bestRoute.trainNumber,
    bestChoiceReason: `Selected for ${params.priority}${
      params.tightConnection ? ' with tight-connection protection' : ''
    } based on live delay status, punctuality rate, stops, and fare.`,
    bestChoiceConfidence,
    scores,
  };
}

export async function connectLiveTranslationSession(params: {
  targetLanguageCode: string;
  voiceName?: string;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onAudioChunk: (base64Pcm24k: string) => void;
  onInterrupted: () => void;
  onClose: (reason?: string) => void;
  onError: (err: Error) => void;
}) {
  ensureGeminiConfigured();

  const usePresetVoice = params.voiceName && params.voiceName !== 'mirror';

  const session = await liveAi.live.connect({
    model: 'gemini-4-live-translate',
    config: {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      translationConfig: {
        targetLanguageCode: params.targetLanguageCode,
        echoTargetLanguage: false,
      },
      ...(usePresetVoice
        ? {
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: params.voiceName },
              },
            },
          }
        : {}),
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        const content = message.serverContent;
        if (content?.inputTranscription?.text) {
          params.onInputTranscript(content.inputTranscription.text);
        }
        if (content?.outputTranscription?.text) {
          params.onOutputTranscript(content.outputTranscription.text);
        }
        for (const part of content?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            params.onAudioChunk(part.inlineData.data);
          }
        }
        if (content?.interrupted) {
          params.onInterrupted();
        }
      },
      onerror: (event) => {
        params.onError(new Error(event?.message || 'Live translation stream error.'));
      },
      onclose: (event) => {
        params.onClose(event?.reason || undefined);
      },
    },
  });

  return session;
}
