import { GoogleGenAI } from '@google/genai';

export const GEMINI_ASSISTANT_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  return key.length > 0 && key !== 'MY_GEMINI_API_KEY';
}

export function getGeminiClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new Error(
      'GEMINI_NOT_CONFIGURED: La clave GEMINI_API_KEY no está configurada en el servidor.'
    );
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export interface AssistantTurnMessage {
  role: 'user' | 'assistant';
  text: string;
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('500') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('UNAVAILABLE')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function generateAssistantInteraction(params: {
  systemInstruction: string;
  history: AssistantTurnMessage[];
  userMessage: string;
}): Promise<string> {
  const ai = getGeminiClient();

  const recentHistory = params.history.slice(-10);
  const inputSteps: Array<
    | { type: 'user_input'; content: Array<{ type: 'text'; text: string }> }
    | { type: 'model_output'; content: Array<{ type: 'text'; text: string }> }
  > = [];

  for (const turn of recentHistory) {
    const clean = turn.text.trim().slice(0, 2500);
    if (!clean) continue;
    inputSteps.push({
      type: turn.role === 'user' ? 'user_input' : 'model_output',
      content: [{ type: 'text', text: clean }],
    });
  }

  inputSteps.push({
    type: 'user_input',
    content: [{ type: 'text', text: params.userMessage.trim().slice(0, 2500) }],
  });

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: GEMINI_ASSISTANT_MODEL,
        input: inputSteps,
        system_instruction: params.systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
      });

      const outputText = (interaction.output_text ?? '').trim();
      if (!outputText) {
        throw new Error('EMPTY_MODEL_RESPONSE');
      }
      return outputText;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts && isTransientError(err)) {
        await sleep(350 * Math.pow(2, attempt - 1));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
