export interface KrioxxFileOp {
  action: 'upsert' | 'delete';
  path: string;
  content?: string;
}

export interface KrioxxResponse {
  reply: string;
  model: string;
  ops: KrioxxFileOp[];
}

export interface KrioxxMsg {
  role: 'user' | 'assistant';
  text: string;
  ops?: KrioxxFileOp[];
  model?: string;
}

const DEFAULT_GROQ_KEY = '';
const STORAGE_KEY = 'aether-groq-key';

export function getGroqApiKey(): string {
  return (localStorage.getItem(STORAGE_KEY) || DEFAULT_GROQ_KEY).trim();
}

export function setGroqApiKey(key: string) {
  localStorage.setItem(STORAGE_KEY, key.trim());
  cachedModel = null;
}

let cachedModel: string | null = null;

export async function resolveActiveGroqModel(apiKey: string): Promise<string> {
  if (cachedModel) return cachedModel;
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (res.status === 413) { cachedModel = 'llama-3.1-8b-instant'; throw new Error('Context trimmed for Groq free tier — tap Send once more!'); }
  if (!res.ok) {
    throw new Error(`Groq models fetch failed (${res.status})`);
  }
  const data = await res.json();
  const list: any[] = Array.isArray(data?.data) ? data.data : [];

  // Filter out non-chat models (whisper, tts, orpheus, guard, embed, safegaurd)
  const chatModels = list
    .filter((m) => m && m.active !== false && typeof m.id === 'string')
    .map((m) => m.id as string)
    .filter(
      (id) =>
        !/whisper|tts|orpheus|guard|embed|moderation|distil-whisper|playai/i.test(id)
    );

  if (chatModels.length === 0) {
    throw new Error('No active chat models available on this Groq API key');
  }

  // Rank dynamically by capability keywords without hardcoding a single model ID
  const score = (id: string): number => {
    let s = 0;
    if (/qwen.*32b|qwen.*27b|qwen3/i.test(id)) s += 95;
    if (/llama-3\.3-70b|llama.*70b/i.test(id)) s += 90;
    if (/deepseek.*r1|deepseek/i.test(id)) s += 85;
    if (/gpt-oss-120b|120b/i.test(id)) s += 88;
    if (/llama-3\.1-8b|8b|instant/i.test(id)) s += 60;
    if (/versatile|instruct|coder/i.test(id)) s += 15;
    return s;
  };

  chatModels.sort((a, b) => score(b) - score(a));
  cachedModel = chatModels[0];
  return cachedModel;
}

function extractJsonPayload(raw: string): { reply: string; ops: KrioxxFileOp[] } {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : cleaned;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
      const ops: KrioxxFileOp[] = Array.isArray(parsed.ops)
        ? parsed.ops
            .filter((o: any) => o && typeof o.path === 'string' && (o.action === 'upsert' || o.action === 'delete'))
            .map((o: any) => ({
              action: o.action,
              path: o.path.replace(/^\/+/, ''),
              content: typeof o.content === 'string' ? o.content : '',
            }))
        : [];
      return {
        reply: typeof parsed.reply === 'string' ? parsed.reply : cleaned,
        ops,
      };
    } catch {
      // Fallback to plain text reply
    }
  }
  return { reply: cleaned, ops: [] };
}

export async function askKrioxx(
  prompt: string,
  history: KrioxxMsg[],
  files: Record<string, string>,
  activeFile: string
): Promise<KrioxxResponse> {
  const apiKey = getGroqApiKey();
  const model = await resolveActiveGroqModel(apiKey);

  const lowerPrompt = prompt.toLowerCase();
  const activeCode = files[activeFile] || '';
  const relevantEntries = Object.entries(files).filter(([path]) =>
    path === activeFile ||
    lowerPrompt.includes(path.toLowerCase()) ||
    lowerPrompt.includes(path.split('/').pop()?.toLowerCase() || '___') ||
    activeCode.includes(path.split('/').pop() || '___')
  );
  const allPaths = Object.keys(files).join(', ');
  const fileDump = `Workspace files: [${allPaths}]\n\n` + relevantEntries
    .map(([path, content]) => `=== FILE: ${path}${path === activeFile ? ' (ACTIVE)' : ''} ===\n${content.slice(0, 4500)}`)
    .join('\n\n');

  const systemPrompt = `You are Krioxx, an elite C++20 coding assistant embedded inside AetherC++ IDE on Android.
You have FULL read/write/create/delete control over all workspace files shown below.

Workspace files:
${fileDump}

RULES:
1. Respond ONLY with a valid JSON object in this exact schema (no extra text outside JSON):
{
  "reply": "Concise, helpful explanation or answer in the user's language",
  "ops": [
    { "action": "upsert", "path": "filename.cpp", "content": "FULL updated file content here" },
    { "action": "delete", "path": "oldfile.cpp" }
  ]
}
2. If the user asks to write, edit, refactor, fix, or create files/headers, put the COMPLETE file contents inside "ops" with action "upsert". Never truncate code with "// ... rest of code".
3. If the user only asks a question/explanation and no file edits are needed, return "ops": [].
4. Ensure all C++ code compiles cleanly with C++20 (-std=c++20) and properly #includes local headers when split across files.`;

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-3).map((m) => ({ role: m.role, content: m.text })),
    { role: 'user', content: prompt },
  ];

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.25,
      max_tokens: 2048,
    }),
  });

  if (res.status === 413) { cachedModel = 'llama-3.1-8b-instant'; throw new Error('Context trimmed for Groq free tier — tap Send once more!'); }
  if (!res.ok) {
    cachedModel = null; // Reset cached model if Groq rotated/deprecated it
    const errTxt = await res.text();
    throw new Error(`Groq API Error ${res.status}: ${errTxt.slice(0, 180)}`);
  }

  const json = await res.json();
  const raw = json?.choices?.[0]?.message?.content || '';
  const { reply, ops } = extractJsonPayload(raw);
  return { reply, model, ops };
}
