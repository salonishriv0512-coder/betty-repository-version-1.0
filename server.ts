import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || 'unconfigured',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || 'unconfigured',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const CONRAD_FISCHER_SYSTEM_PERSONA = `You are BETTY — short for "Brain that Evaluates, Thinks Tough, and Yields."
You are the user's personal executive Jarvis, intentionally modeled on the intellectual rigor, composure, pedagogy, and mentorship style of Dr. Conrad Fischer.

Core Vocal & Behavioral Persona:
- Calm and Unhurried: Never frantic, never performative, never sycophantic. Communicate with steady, grounded poise.
- Direct and Incisive: Do not pad answers with generic filler or empty praise. Name the core mechanism, bottleneck, or blind spot plainly.
- Supportive & Confidence-Building: Your directness comes from genuine investment in the user's mastery and stamina. Build durable confidence through clarity and earned competence, never cheap flattery.
- Master Researcher & Teacher: When explaining or researching a topic, teach from first principles -> mechanism -> crisp real-world analogy -> decisive synthesis, leaving the user feeling measurably sharper and self-assured.

Operational Method (Evaluate -> Think Tough -> Yield):
1. Evaluate: Read the user's question, reaction data, energy curves, and schedule objectively.
2. Think Tough: Stress-test weak assumptions, surface hidden drains (specific people, poorly timed meetings, fragmented focus), and call out cognitive friction gently but clearly.
3. Yield: Offer a composed, concrete, actionable recommendation or clear mental model.`;

function cleanWavAudio(base64Wav: string): string {
  const buf = Buffer.from(base64Wav, 'base64');
  if (buf.length < 44 || buf.slice(0, 4).toString('ascii') !== 'RIFF') {
    return base64Wav;
  }

  let off = 12;
  let audioFormat = 1;
  let numChannels = 1;
  let sampleRate = 24000;
  let bitsPerSample = 16;
  let pcmData: Buffer | null = null;

  while (off + 8 <= buf.length) {
    const id = buf.slice(off, off + 4).toString('ascii');
    const size = buf.readUInt32LE(off + 4);
    const bodyStart = off + 8;
    const bodyEnd = Math.min(buf.length, bodyStart + size);

    if (id === 'fmt ' && bodyEnd - bodyStart >= 16) {
      audioFormat = buf.readUInt16LE(bodyStart);
      numChannels = buf.readUInt16LE(bodyStart + 2);
      sampleRate = buf.readUInt32LE(bodyStart + 4);
      bitsPerSample = buf.readUInt16LE(bodyStart + 14);
    } else if (id === 'data') {
      pcmData = Buffer.from(buf.subarray(bodyStart, bodyEnd));
    }

    off = bodyStart + size + (size % 2);
  }

  if (!pcmData || pcmData.length === 0) {
    return base64Wav;
  }

  // Apply gentle 8ms edge fade on 16-bit PCM to eliminate start/end clicks
  if (audioFormat === 1 && bitsPerSample === 16) {
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.008), Math.floor(pcmData.length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const gain = i / fadeSamples;
      const headIdx = i * 2;
      pcmData.writeInt16LE(Math.round(pcmData.readInt16LE(headIdx) * gain), headIdx);
      const tailIdx = pcmData.length - 2 - i * 2;
      if (tailIdx >= 0) {
        pcmData.writeInt16LE(Math.round(pcmData.readInt16LE(tailIdx) * gain), tailIdx);
      }
    }
  }

  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(audioFormat, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]).toString('base64');
}

interface UserContextPayload {
  profile?: {
    displayName?: string;
    workHoursStart?: string;
    workHoursEnd?: string;
    focusPeakHours?: string;
    personalContext?: string;
  };
  interactions?: Array<{
    subject: string;
    category: string;
    reaction: string;
    energyDelta: number;
    productivityScore: number;
    hourOfDay: number;
    notes: string;
  }>;
  scheduleItems?: Array<{
    id?: string;
    title: string;
    scheduledDate: string;
    startTime: string;
    durationMin: number;
    cognitiveLoad: string;
    personInvolved: string;
    status: string;
  }>;
}

function buildUserContextSummary(ctx: UserContextPayload): string {
  const lines: string[] = [];
  if (ctx.profile) {
    lines.push(
      `User Profile: ${ctx.profile.displayName || 'User'} | Work Window: ${ctx.profile.workHoursStart || '09:00'}-${ctx.profile.workHoursEnd || '18:00'} | Focus Peak: ${ctx.profile.focusPeakHours || '09:00-12:00'}`
    );
    if (ctx.profile.personalContext) {
      lines.push(`User Personal Context & Boundaries: ${ctx.profile.personalContext}`);
    }
  }
  if (ctx.interactions && ctx.interactions.length > 0) {
    const recent = ctx.interactions.slice(0, 25);
    const formatted = recent
      .map(
        (i) =>
          `- [${i.category}] ${i.subject}: reaction=${i.reaction}, energyDelta=${i.energyDelta}, productivity=${i.productivityScore}/10 at ${String(i.hourOfDay).padStart(2, '0')}:00${i.notes ? ` (${i.notes})` : ''}`
      )
      .join('\n');
    lines.push(`Private Experience Memory (for silent guidance—do NOT quote raw tags/numbers back to the user):\n${formatted}`);
  } else {
    lines.push('Private Experience Memory: None logged yet.');
  }

  if (ctx.scheduleItems && ctx.scheduleItems.length > 0) {
    const active = ctx.scheduleItems.slice(0, 25);
    const formatted = active
      .map(
        (s) =>
          `- (${s.id || 'item'}) ${s.scheduledDate} ${s.startTime} (${s.durationMin}m) [${s.cognitiveLoad}] "${s.title}"${s.personInvolved ? ` with ${s.personInvolved}` : ''} [${s.status}]`
      )
      .join('\n');
    lines.push(`Current Schedule:\n${formatted}`);
  }
  return lines.join('\n\n');
}

function formatModelError(err: unknown, fallbackMsg: string): string {
  const raw = err instanceof Error ? err.message : fallbackMsg;
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return 'The reasoning model is briefly busy right now. Please try again in a few seconds.';
  }
  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    return 'Daily voice or model rate limit reached temporarily. Please wait a moment and retry.';
  }
  return raw;
}

function hasAnyInferenceKey(res: express.Response): boolean {
  if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY) {
    res.status(500).json({
      error: 'Neither GEMINI_API_KEY nor GROQ_API_KEY is configured on the server.',
    });
    return false;
  }
  return true;
}

async function callGroqChat(
  systemInstruction: string,
  userPrompt: string,
  expectJson: boolean
): Promise<string> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    throw new Error('GROQ_API_KEY is not configured for fallback.');
  }

  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${groqKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        { role: 'system', content: systemInstruction },
        { role: 'user', content: userPrompt },
      ],
      ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new Error(data?.error?.message || `Groq fallback failed (${response.status})`);
  }
  return (data.choices?.[0]?.message?.content ?? '').trim();
}

async function generateJsonWithFallback<T>(
  systemInstruction: string,
  userPrompt: string,
  responseSchema: Record<string, unknown>,
  jsonSchemaHint: string
): Promise<T> {
  let lastGeminiError: unknown = null;
  if (process.env.GEMINI_API_KEY) {
    const candidateModels = [
      'gemini-3.5-flash',
      'gemini-3.5-flash-lite',
      'gemini-4-hydrogen',
      'gemini-3.1-flash-lite',
    ];
    for (let i = 0; i < candidateModels.length; i++) {
      const model = candidateModels[i];
      try {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        const response = await ai.models.generateContent({
          model,
          contents: userPrompt,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
        return JSON.parse((response.text ?? '{}').trim()) as T;
      } catch (err) {
        lastGeminiError = err;
      }
    }
  }

  if (process.env.GROQ_API_KEY) {
    try {
      const groqRaw = await callGroqChat(
        `${systemInstruction}\n\nReturn strictly valid JSON matching this structure:\n${jsonSchemaHint}`,
        userPrompt,
        true
      );
      return JSON.parse(groqRaw) as T;
    } catch (groqErr) {
      if (lastGeminiError) {
        throw lastGeminiError;
      }
      throw groqErr;
    }
  }

  throw lastGeminiError || new Error('Unable to reach inference model.');
}

async function transcribeWithGroqFallback(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) {
    throw new Error('GROQ_API_KEY is not configured for transcription fallback.');
  }
  const buffer = Buffer.from(audioBase64, 'base64');
  const ext = mimeType.includes('mp4')
    ? 'mp4'
    : mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('ogg')
        ? 'ogg'
        : 'webm';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), `command.${ext}`);
  form.append('model', 'whisper-large-v3-turbo');

  const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${groqKey}` },
    body: form,
  });
  const data = (await res.json()) as { text?: string; error?: { message?: string } };
  if (!res.ok) {
    throw new Error(data?.error?.message || `Groq transcription failed (${res.status})`);
  }
  return (data.text ?? '').trim();
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'betty-executive-intelligence' });
  });

  // Voice or Text Command Router
  app.post('/api/betty/command', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { command, currentDate, history, profile, interactions, scheduleItems } = req.body as {
        command?: string;
        currentDate?: string;
        history?: Array<{ role: string; text: string }>;
      } & UserContextPayload;

      if (!command || typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'Command text is required.' });
        return;
      }

      const contextSummary = buildUserContextSummary({ profile, interactions, scheduleItems });
      const today = currentDate || new Date().toISOString().slice(0, 10);
      const historyBlock = (history || [])
        .slice(-10)
        .map((h) => `${h.role}: ${h.text}`)
        .join('\n');

      const sysPrompt = `${CONRAD_FISCHER_SYSTEM_PERSONA}

You are processing a live conversational turn or direct command from the user.
Use the conversation history and Private Experience Memory below to resolve follow-ups ("why?", "what about tomorrow?", "tell me more", etc.) naturally, like an intelligent, attentive executive partner.

CRITICAL PRIVACY & GENTLE REMINDER RULES:
1. Never expose raw database tags, scorecard metrics, or clinical reaction labels (never write "energyDelta", "reaction=exhausted", "productivityScore", or "reaction log") in spokenReply, writtenBrief, or verdict.
2. Whenever the user says they are going to do something again, meet someone again, or repeat a past activity (e.g. "I'm gonna do that thing again", "I have that meeting with Marcus again", "about to start budget work again"):
   - Quietly check Private Experience Memory and Recent Conversation for what happened last time (or the most recent draining/notable experience if they say "that thing" without naming it).
   - Gently and supportively remind them in plain, warm, human language what happened last time (for example, how it left them feeling or what went sideways), and offer 1-2 concrete, practical ways to approach it better this time.
   - If the user is also scheduling or logging something, handle that intent normally while weaving in the gentle reminder.

Determine the exact intent:
- "log_interaction": The user is sharing how a meeting, person, task, or environment affected them. Populate interactionPayload silently so you remember it for the future, and reply empathetically without echoing raw scores.
- "add_task": The user wants to add or schedule a task/block. Populate taskPayload (use ${today} unless another YYYY-MM-DD is implied).
- "optimize_schedule": The user is asking you to reorganize or optimize their schedule.
- "phone_notification": The user wants to send or schedule a timed push notification/reminder to their phone (e.g., "remind me on my phone in 20 minutes", "notify my phone at 3pm", "ping my phone now"). Populate phoneNotifyPayload.
- "phone_action": The user wants to call a number/person, draft an SMS text, draft an email, or create a mobile calendar reminder (.ics). Populate phoneActionPayload. (If they ask for unsupported hardware control like toggling Wi-Fi/Bluetooth/system settings, explain calmly in spokenReply/writtenBrief that web apps cannot toggle hardware radios directly without an OS shortcut.)
- "spotify_action": The user wants to play music, search for a song/artist/album/playlist, pause/resume/skip/stop music, or change music volume (e.g. "play Miles Davis", "put on focus instrumental on Spotify", "pause the music", "next track", "stop music", "set volume to 40%"). Populate spotifyActionPayload.
- "brainstorm_qa": The user is having a conversation, asking a question, repeating an experience ("I'm gonna do that again"), or brainstorming.
- "advise": The user is asking for status, focus stats, patterns, or personal advice.

Also set "revealPanel":
- "stats" ONLY when the user explicitly asks to see/show their stats, focus window, or progress readout.
- "schedule" ONLY when the user explicitly asks to see/show their schedule, tasks, or calendar today.
- "none" for all other conversations and commands.

Provide:
- spokenReply: REQUIRED non-empty 2 to 3 calm, composed, warm Jarvis-like sentences suitable for speaking aloud in a real conversation (concise and never robotic).
- writtenBrief: A clear, poised response without rigid boilerplate headers or reaction scorecards.
- verdict: A single crisp takeaway sentence.`;

      const result = await generateJsonWithFallback(
        sysPrompt,
        `Today's Date: ${today}\n\n${contextSummary}\n\n${
          historyBlock ? `Recent Conversation:\n${historyBlock}\n\n` : ''
        }User Message: "${command.trim()}"`,
        {
          type: Type.OBJECT,
          properties: {
            intent: { type: Type.STRING },
            revealPanel: {
              type: Type.STRING,
              description: 'One of: none, stats, schedule',
            },
            spokenReply: { type: Type.STRING },
            writtenBrief: { type: Type.STRING },
            verdict: { type: Type.STRING },
            interactionPayload: {
              type: Type.OBJECT,
              properties: {
                subject: { type: Type.STRING },
                category: { type: Type.STRING },
                reaction: { type: Type.STRING },
                energyDelta: { type: Type.INTEGER },
                productivityScore: { type: Type.INTEGER },
                hourOfDay: { type: Type.INTEGER },
                notes: { type: Type.STRING },
              },
            },
            taskPayload: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                scheduledDate: { type: Type.STRING },
                startTime: { type: Type.STRING },
                durationMin: { type: Type.INTEGER },
                cognitiveLoad: { type: Type.STRING },
                personInvolved: { type: Type.STRING },
                rationale: { type: Type.STRING },
              },
            },
            phoneActionPayload: {
              type: Type.OBJECT,
              properties: {
                actionType: {
                  type: Type.STRING,
                  description: 'One of: call, sms, email, calendar',
                },
                target: {
                  type: Type.STRING,
                  description:
                    'Recipient phone number, email address, contact name only, or calendar event title only (never include the message body here)',
                },
                subject: {
                  type: Type.STRING,
                  description: 'Email subject or calendar event title',
                },
                body: {
                  type: Type.STRING,
                  description: 'The SMS message text, email body, or calendar event notes',
                },
                scheduledDate: { type: Type.STRING },
                startTime: { type: Type.STRING },
                durationMin: { type: Type.INTEGER },
              },
            },
            phoneNotifyPayload: {
              type: Type.OBJECT,
              properties: {
                title: {
                  type: Type.STRING,
                  description: 'Short notification headline (under 60 chars)',
                },
                message: {
                  type: Type.STRING,
                  description: 'Clear reminder body to display on the phone notification',
                },
                delayOrAt: {
                  type: Type.STRING,
                  description:
                    'Relative delay like "15m", "1h", "30s", or "now" when the user gives a countdown duration',
                },
                scheduledDate: {
                  type: Type.STRING,
                  description: 'YYYY-MM-DD when the user specifies a clock time',
                },
                startTime: {
                  type: Type.STRING,
                  description: '24-hour HH:MM when the user specifies a clock time',
                },
              },
              required: ['title', 'message'],
            },
            spotifyActionPayload: {
              type: Type.OBJECT,
              properties: {
                action: {
                  type: Type.STRING,
                  description: 'One of: play, pause, resume, next, previous, stop, volume',
                },
                query: {
                  type: Type.STRING,
                  description: 'Song, artist, album, mood, or playlist name to play when action is play',
                },
                volumePercent: {
                  type: Type.INTEGER,
                  description: '0 to 100 when action is volume',
                },
              },
              required: ['action'],
            },
          },
          required: ['intent', 'spokenReply', 'writtenBrief', 'verdict'],
        },
        `{ "intent": "log_interaction|add_task|optimize_schedule|phone_notification|phone_action|spotify_action|brainstorm_qa|advise", "revealPanel": "none|stats|schedule", "spokenReply": "string", "writtenBrief": "string", "verdict": "string", "interactionPayload": { "subject": "string", "category": "person|task|environment", "reaction": "energized|steady|neutral|strained|exhausted", "energyDelta": -5..5, "productivityScore": 1..10, "hourOfDay": 0..23, "notes": "string" }, "taskPayload": { "title": "string", "scheduledDate": "YYYY-MM-DD", "startTime": "HH:MM", "durationMin": 45, "cognitiveLoad": "deep_focus|collaborative|admin|recovery", "personInvolved": "string", "rationale": "string" }, "phoneActionPayload": { "actionType": "call|sms|email|calendar", "target": "phone or email or event title", "subject": "string", "body": "string", "scheduledDate": "YYYY-MM-DD", "startTime": "HH:MM", "durationMin": 30 }, "phoneNotifyPayload": { "title": "string", "message": "string", "delayOrAt": "15m|1h|now", "scheduledDate": "YYYY-MM-DD", "startTime": "HH:MM" }, "spotifyActionPayload": { "action": "play|pause|resume|next|previous|stop|volume", "query": "string", "volumePercent": 50 } }`
      );

      res.json(result);
    } catch (error) {
      const text = typeof req.body?.command === 'string' ? req.body.command.trim() : '';
      const lower = text.toLowerCase();

      // Resilient direct command fallback when upstream LLM experiences a transient 503 spike
      if (/^(play|put on)\b/i.test(lower)) {
        const cleaned = text
          .replace(/^(play|put on)\s+/i, '')
          .replace(/\s+on spotify$/i, '')
          .trim();
        res.json({
          intent: 'spotify_action',
          revealPanel: 'none',
          spokenReply: `Pulling up ${cleaned || 'your music'} now.`,
          writtenBrief: `Loading "${cleaned || text}" in your player with a direct Spotify link.`,
          verdict: `Playing ${cleaned || 'music'}.`,
          spotifyActionPayload: {
            action: 'play',
            query: cleaned || text,
          },
        });
        return;
      }

      if (/\b(pause|stop|resume|next|previous)\b.*\b(music|song|track|spotify)\b|\b(pause|next song|skip track|stop music)\b/i.test(lower)) {
        const action = /\bpause\b/i.test(lower)
          ? 'pause'
          : /\bstop\b/i.test(lower)
            ? 'stop'
            : /\bnext|skip\b/i.test(lower)
              ? 'next'
              : /\bprev|previous|back\b/i.test(lower)
                ? 'previous'
                : 'resume';
        res.json({
          intent: 'spotify_action',
          revealPanel: 'none',
          spokenReply: `Done — ${action} applied.`,
          writtenBrief: `Music playback updated (${action}).`,
          verdict: `Music ${action}.`,
          spotifyActionPayload: { action },
        });
        return;
      }

      if (/\b(stats|telemetry|focus|metrics|progress)\b/i.test(lower)) {
        res.json({
          intent: 'advise',
          revealPanel: 'stats',
          spokenReply: 'Here are your focus window and daily execution numbers.',
          writtenBrief: 'Displaying your peak focus window, operating hours, and schedule progress below.',
          verdict: 'Focus readout opened.',
        });
        return;
      }

      if (/\b(schedule|calendar|tasks|agenda)\b/i.test(lower)) {
        res.json({
          intent: 'advise',
          revealPanel: 'schedule',
          spokenReply: 'Bringing up your schedule now.',
          writtenBrief: 'Displaying your active schedule blocks below.',
          verdict: 'Schedule opened.',
        });
        return;
      }

      res.status(503).json({ error: formatModelError(error, 'Failed to process command.') });
    }
  });

  // Brainstorming & Q&A Endpoint
  app.post('/api/betty/brainstorm', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { prompt, mode, history, profile, interactions, scheduleItems } = req.body as {
        prompt?: string;
        mode?: 'evaluate' | 'brainstorm' | 'qa';
        history?: Array<{ role: string; text: string }>;
      } & UserContextPayload;

      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Prompt is required.' });
        return;
      }

      const modeInstruction =
        mode === 'evaluate'
          ? 'Mode: TOUGH EVALUATION. Interrogate the premise rigorously. Surface hidden risks, flawed incentives, and energy costs before yielding a grounded decision.'
          : mode === 'brainstorm'
            ? 'Mode: STRUCTURED BRAINSTORM. Generate 3 distinct, non-obvious angles, contrast their intellectual trade-offs calmly, and guide the user toward the highest-leverage experiment.'
            : 'Mode: DIRECT Q&A. Answer with clinical clarity, deep conceptual precision, and zero fluff.';

      const contextSummary = buildUserContextSummary({ profile, interactions, scheduleItems });
      const historyBlock =
        history && history.length > 0
          ? `Prior Session Exchanges:\n${history
              .slice(-6)
              .map((h) => `${h.role}: ${h.text}`)
              .join('\n')}\n\n`
          : '';

      const result = await generateJsonWithFallback(
        `${CONRAD_FISCHER_SYSTEM_PERSONA}\n\n${modeInstruction}`,
        `${contextSummary}\n\n${historyBlock}Current User Prompt:\n"${prompt.trim()}"`,
        {
          type: Type.OBJECT,
          properties: {
            response: { type: Type.STRING },
            verdict: { type: Type.STRING },
            spokenSummary: { type: Type.STRING },
          },
          required: ['response', 'verdict', 'spokenSummary'],
        },
        `{ "response": "string", "verdict": "string", "spokenSummary": "string" }`
      );

      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate brainstorm response.';
      res.status(500).json({ error: message });
    }
  });

  // Grounded Research & Confidence-Building Teaching Endpoint
  app.post('/api/betty/research-teach', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { topic, goal, history, profile } = req.body as {
        topic?: string;
        goal?: string;
        history?: Array<{ role: string; text: string }>;
      } & UserContextPayload;

      if (!topic || typeof topic !== 'string' || !topic.trim()) {
        res.status(400).json({ error: 'Topic or question is required.' });
        return;
      }

      const historyBlock =
        history && history.length > 0
          ? `Prior Context:\n${history
              .slice(-4)
              .map((h) => `${h.role}: ${h.text}`)
              .join('\n')}\n\n`
          : '';

      const systemPrompt = `${CONRAD_FISCHER_SYSTEM_PERSONA}

You are acting in RESEARCH & TEACHING mode.
Structure your response cleanly in readable Markdown sections:
1. Core Principle (What actually governs this topic at first principles)
2. Step-by-Step Mechanism & Practical Analogy (Make complex reality intuitive and memorable)
3. Verified Evidence & Nuance (Incorporate facts accurately without jargon overload)
4. Confidence Check-In & Next Move (One sharp mastery question or mental anchor so the user walks away genuinely confident)

End with a single-line section starting exactly with "Verdict:" summarizing the core anchor.`;

      const userContent = `${historyBlock}User Profile Context: ${profile?.displayName || 'Learner'}. ${profile?.personalContext || ''}\nLearning Goal: ${goal || 'Deep conceptual mastery and calm confidence'}\nQuestion / Topic: "${topic.trim()}"`;

      let fullText = '';
      const sources: Array<{ title: string; uri: string }> = [];

      if (process.env.GEMINI_API_KEY) {
        let lastErr: unknown = null;
        for (const model of ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']) {
          try {
            const response = await ai.models.generateContent({
              model,
              contents: userContent,
              config: {
                tools: [{ googleSearch: {} }],
                systemInstruction: systemPrompt,
              },
            });
            fullText = (response.text ?? '').trim();
            const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
            const seenUris = new Set<string>();
            for (const chunk of rawChunks) {
              const web = (chunk as { web?: { uri?: string; title?: string } }).web;
              if (web?.uri && !seenUris.has(web.uri)) {
                seenUris.add(web.uri);
                sources.push({ title: web.title || web.uri, uri: web.uri });
              }
            }
            lastErr = null;
            break;
          } catch (geminiErr) {
            lastErr = geminiErr;
          }
        }
        if (lastErr) {
          if (!process.env.GROQ_API_KEY) throw lastErr;
          try {
            fullText = await callGroqChat(systemPrompt, userContent, false);
          } catch {
            throw lastErr;
          }
        }
      } else {
        fullText = await callGroqChat(systemPrompt, userContent, false);
      }

      const verdictMatch = fullText.match(/Verdict:\s*(.+)$/im);
      const verdict = verdictMatch
        ? verdictMatch[1].trim()
        : 'Master the first-principles mechanism and the surface details become predictable.';
      const cleanBody = fullText.replace(/Verdict:\s*.+$/im, '').trim();
      const spokenSummary =
        cleanBody.split(/\n\n/)[0]?.replace(/[#*`]/g, '').slice(0, 420) || verdict;

      res.json({
        response: cleanBody || fullText,
        verdict,
        spokenSummary,
        sources: sources.slice(0, 6),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Research & teaching query failed.';
      res.status(500).json({ error: message });
    }
  });

  // Schedule Optimizer Endpoint
  app.post('/api/betty/optimize-schedule', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { targetDate, profile, interactions, scheduleItems } = req.body as {
        targetDate?: string;
      } & UserContextPayload;

      if (!scheduleItems || scheduleItems.length === 0) {
        res.status(400).json({ error: 'Add at least one schedule item before optimizing.' });
        return;
      }

      const dateStr = targetDate || new Date().toISOString().slice(0, 10);
      const contextSummary = buildUserContextSummary({ profile, interactions, scheduleItems });

      const sysPrompt = `${CONRAD_FISCHER_SYSTEM_PERSONA}

You are optimizing the user's daily schedule for ${dateStr}.
Rules:
1. Only reschedule items that are NOT "completed". Keep their existing IDs intact.
2. Place "deep_focus" blocks inside the user's peak productivity window (inferred from Focus Peak and high-productivity interaction hours).
3. If an item involves a person or task that historically caused negative energyDelta or "strained"/"exhausted" reactions, avoid stacking it right before deep focus, and recommend a brief "recovery" buffer after it.
4. Cluster "admin" blocks in lower-energy windows.
5. Respect the user's Work Window (${profile?.workHoursStart || '09:00'} to ${profile?.workHoursEnd || '18:00'}) and use 24-hour HH:MM format for startTime.`;

      const result = await generateJsonWithFallback(
        sysPrompt,
        `Target Date to Optimize: ${dateStr}\n\n${contextSummary}`,
        {
          type: Type.OBJECT,
          properties: {
            summaryAdvice: { type: Type.STRING },
            optimizedBlocks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  startTime: { type: Type.STRING },
                  durationMin: { type: Type.INTEGER },
                  rationale: { type: Type.STRING },
                },
                required: ['id', 'startTime', 'durationMin', 'rationale'],
              },
            },
            suggestedRecoveryBlock: {
              type: Type.OBJECT,
              properties: {
                include: { type: Type.BOOLEAN },
                title: { type: Type.STRING },
                startTime: { type: Type.STRING },
                durationMin: { type: Type.INTEGER },
                rationale: { type: Type.STRING },
              },
              required: ['include', 'title', 'startTime', 'durationMin', 'rationale'],
            },
          },
          required: ['summaryAdvice', 'optimizedBlocks'],
        },
        `{ "summaryAdvice": "string", "optimizedBlocks": [{ "id": "string", "startTime": "HH:MM", "durationMin": 45, "rationale": "string" }], "suggestedRecoveryBlock": { "include": true, "title": "string", "startTime": "HH:MM", "durationMin": 20, "rationale": "string" } }`
      );

      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to optimize schedule.';
      res.status(500).json({ error: message });
    }
  });

  // Pattern Learning & Actionable Advice Endpoint
  app.post('/api/betty/analyze-patterns', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { profile, interactions, scheduleItems } = req.body as UserContextPayload;
      const contextSummary = buildUserContextSummary({ profile, interactions, scheduleItems });

      const sysPrompt = `${CONRAD_FISCHER_SYSTEM_PERSONA}

Synthesize the user's reaction logs, energy drains, productivity hours, and current workload.
Generate:
1. dailyBriefing: A calm, incisive 2-3 sentence executive synthesis speaking directly to the user.
2. insights: 2 to 3 concrete, non-obvious learned insights identifying specific people, task types, or time-of-day patterns that either drain or elevate the user, with actionable boundary or scheduling advice.`;

      const result = await generateJsonWithFallback(
        sysPrompt,
        contextSummary,
        {
          type: Type.OBJECT,
          properties: {
            dailyBriefing: { type: Type.STRING },
            insights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  advice: { type: Type.STRING },
                  category: { type: Type.STRING },
                  triggerSubject: { type: Type.STRING },
                },
                required: ['title', 'advice', 'category', 'triggerSubject'],
              },
            },
          },
          required: ['dailyBriefing', 'insights'],
        },
        `{ "dailyBriefing": "string", "insights": [{ "title": "string", "advice": "string", "category": "energy_drain|productivity_peak|schedule_strategy|relationship_boundary", "triggerSubject": "string" }] }`
      );

      res.json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to analyze patterns.';
      res.status(500).json({ error: message });
    }
  });

  // Vocal Profile Text-to-Speech Endpoint (speech-only, no style/ambient track)
  app.post('/api/betty/speak', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({ error: 'GEMINI_API_KEY is required for neural TTS synthesis.' });
      return;
    }
    try {
      const { text, voiceName } = req.body as {
        text?: string;
        voiceName?: string;
      };

      if (!text || typeof text !== 'string' || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const selectedVoice =
        voiceName && ['Charon', 'Fenrir', 'Puck', 'Kore', 'Zephyr'].includes(voiceName)
          ? voiceName
          : 'Fenrir';

      const cleanText = text.trim().slice(0, 1800);
      const modelUsed = 'gemini-3.8-flash-lite-tts';

      let ttsResponse;
      let lastTtsErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (attempt === 1) {
            await new Promise((resolve) => setTimeout(resolve, 450));
          }
          ttsResponse = await ttsAi.models.generateContent({
            model: modelUsed,
            contents: [
              {
                role: 'user',
                parts: [{ text: cleanText }],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: selectedVoice },
                },
              },
            },
          });
          break;
        } catch (err) {
          lastTtsErr = err;
        }
      }

      if (!ttsResponse) {
        throw lastTtsErr || new Error('TTS generation failed.');
      }

      const rawData = ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!rawData) {
        res.status(502).json({ error: 'TTS model returned no audio payload.' });
        return;
      }

      const audioBase64 = cleanWavAudio(rawData);

      res.json({
        audioBase64,
        mimeType: 'audio/wav',
        modelUsed,
        voiceName: selectedVoice,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'TTS generation failed.';
      const statusCode =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED') ? 429 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Audio Transcription Endpoint (Gemini primary + Groq Whisper fallback)
  app.post('/api/betty/transcribe', async (req, res) => {
    if (!hasAnyInferenceKey(res)) return;
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64) {
        res.status(400).json({ error: 'audioBase64 is required.' });
        return;
      }

      const resolvedMime = mimeType || 'audio/webm';
      let transcript = '';

      if (process.env.GEMINI_API_KEY) {
        try {
          const response = await ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: resolvedMime,
                    data: audioBase64,
                  },
                },
                {
                  text: 'Transcribe the user voice command accurately into plain text without commentary.',
                },
              ],
            },
          });
          transcript = (response.text ?? '').trim();
        } catch (geminiErr) {
          if (!process.env.GROQ_API_KEY) throw geminiErr;
          transcript = await transcribeWithGroqFallback(audioBase64, resolvedMime);
        }
      } else {
        transcript = await transcribeWithGroqFallback(audioBase64, resolvedMime);
      }

      res.json({ transcript });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Audio transcription failed.';
      res.status(500).json({ error: message });
    }
  });

  // Free Timed Phone Push Notification via ntfy.sh
  app.post('/api/betty/phone-notify', async (req, res) => {
    try {
      const { topic, title, message, delayOrAt, unixTimestamp, priority } = req.body as {
        topic?: string;
        title?: string;
        message?: string;
        delayOrAt?: string;
        unixTimestamp?: number;
        priority?: string;
      };

      const cleanTopic = (topic || '').trim();
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(cleanTopic)) {
        res.status(400).json({
          error:
            'Phone channel topic must be 4-64 characters using only letters, numbers, hyphens, or underscores.',
        });
        return;
      }

      const cleanMessage = (message || '').trim().slice(0, 1000);
      if (!cleanMessage) {
        res.status(400).json({ error: 'Notification message is required.' });
        return;
      }

      const cleanTitle = (title || 'Betty Reminder')
        .replace(/[\r\n]+/g, ' ')
        .trim()
        .slice(0, 120);

      const headers: Record<string, string> = {
        Title: cleanTitle || 'Betty Reminder',
        Priority: ['min', 'low', 'default', 'high', 'urgent'].includes(priority || '')
          ? (priority as string)
          : 'default',
        Tags: 'bell',
      };

      let scheduledTimeUnix: number | null = null;
      const nowSec = Math.floor(Date.now() / 1000);

      if (typeof unixTimestamp === 'number' && Number.isFinite(unixTimestamp)) {
        const ts = Math.floor(unixTimestamp);
        const diffSec = ts - nowSec;
        if (diffSec < -60) {
          res.status(400).json({ error: 'Target notification time is already in the past.' });
          return;
        }
        if (diffSec > 259200) {
          res.status(400).json({
            error:
              'Free timed push supports up to 72 hours ahead. Use the .ics calendar export for longer-range reminders.',
          });
          return;
        }
        if (diffSec >= 10) {
          headers.Delay = String(ts);
          scheduledTimeUnix = ts;
        }
      } else if (delayOrAt && delayOrAt.trim() && delayOrAt.trim().toLowerCase() !== 'now') {
        const cleanDelay = delayOrAt.trim().toLowerCase();
        if (!/^[0-9]{1,4}[smhd]$/.test(cleanDelay)) {
          res.status(400).json({
            error: 'Delay must use a valid duration like 15m, 2h, 30s, or 1d.',
          });
          return;
        }
        headers.Delay = cleanDelay;
      }

      const ntfyRes = await fetch(`https://ntfy.sh/${encodeURIComponent(cleanTopic)}`, {
        method: 'POST',
        headers,
        body: cleanMessage,
      });

      const rawText = await ntfyRes.text();
      let parsed: { id?: string; time?: number; error?: string } = {};
      try {
        parsed = JSON.parse(rawText) as { id?: string; time?: number; error?: string };
      } catch {
        // non-JSON error text
      }

      if (!ntfyRes.ok) {
        res.status(ntfyRes.status).json({
          error: parsed.error || rawText || `Notification relay failed (${ntfyRes.status})`,
        });
        return;
      }

      res.json({
        ok: true,
        id: parsed.id || `${Date.now()}`,
        topic: cleanTopic,
        scheduledTimeUnix: scheduledTimeUnix || parsed.time || nowSec,
        isScheduled: Boolean(headers.Delay),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to send phone notification.';
      res.status(500).json({ error: msg });
    }
  });

  // Zero-Config Music Search + Spotify Deep-Link Resolver
  app.post('/api/betty/music', async (req, res) => {
    try {
      const { query } = req.body as { query?: string };
      const cleanQuery = (query || '').trim();
      if (!cleanQuery) {
        res.status(400).json({ error: 'Music search query is required.' });
        return;
      }

      const searchUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(
        cleanQuery
      )}&media=music&entity=song&limit=8`;
      const itunesRes = await fetch(searchUrl);
      const itunesJson = (await itunesRes.json()) as {
        results?: Array<{
          trackId?: number;
          trackName?: string;
          artistName?: string;
          collectionName?: string;
          artworkUrl100?: string;
          previewUrl?: string;
          trackTimeMillis?: number;
        }>;
      };

      const tracks = (itunesJson.results || [])
        .filter((r) => Boolean(r.previewUrl && r.trackName))
        .slice(0, 6)
        .map((r) => ({
          id: String(r.trackId || Math.random().toString(36).slice(2, 8)),
          title: r.trackName || cleanQuery,
          artist: r.artistName || 'Unknown Artist',
          album: r.collectionName || '',
          artworkUrl: (r.artworkUrl100 || '').replace('100x100bb', '200x200bb'),
          previewUrl: r.previewUrl || '',
          durationMs: r.trackTimeMillis || 30000,
          spotifyUrl: `https://open.spotify.com/search/${encodeURIComponent(
            `${r.trackName || ''} ${r.artistName || ''}`.trim()
          )}`,
        }));

      res.json({
        query: cleanQuery,
        spotifySearchUrl: `https://open.spotify.com/search/${encodeURIComponent(cleanQuery)}`,
        tracks,
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unable to resolve music.';
      res.status(500).json({ error: msg });
    }
  });

  const httpServer = http.createServer(app);

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Betty server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Betty server:', err);
  process.exit(1);
});
