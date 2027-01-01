import type { LlmConfig, LlmModelInfo } from './types';

export function normalizeOpenAIBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');
}

function buildAuthHeaders(apiKey: string, includeJson = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  const cleanKey = apiKey.trim();
  if (cleanKey) {
    headers.Authorization = `Bearer ${cleanKey}`;
  }
  return headers;
}

async function extractErrorText(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim();
      if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
        return parsed.error.message.trim();
      }
      if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim();
    } catch {
    }
    return text.slice(0, 160).trim() || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

export async function fetchOpenAIModels(
  baseUrl: string,
  apiKey: string,
): Promise<{ ok: boolean; models: LlmModelInfo[]; error?: string }> {
  const normalized = normalizeOpenAIBaseUrl(baseUrl);
  if (!/^https?:\/\//i.test(normalized)) {
    return { ok: false, models: [], error: '请输入以 http:// 或 https:// 开头的接口地址' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${normalized}/models`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      cache: 'no-cache',
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await extractErrorText(res);
      return { ok: false, models: [], error: `拉取失败：${detail}` };
    }

    const payload = (await res.json()) as { data?: unknown } | unknown[];
    const rawList = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.data)
        ? payload.data
        : [];

    const seen = new Set<string>();
    const models: LlmModelInfo[] = [];
    for (const item of rawList) {
      if (typeof item === 'string' && item.trim()) {
        const id = item.trim();
        if (!seen.has(id)) {
          seen.add(id);
          models.push({ id });
        }
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const ownedBy =
        typeof obj.owned_by === 'string' && obj.owned_by.trim() ? obj.owned_by.trim() : undefined;
      models.push({ id, ownedBy });
    }

    models.sort((a, b) => a.id.localeCompare(b.id));
    if (models.length === 0) {
      return { ok: false, models: [], error: '接口返回成功，但模型列表为空' };
    }
    return { ok: true, models };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, models: [], error: '请求超时，请检查接口地址或网络' };
    }
    const msg = err instanceof Error ? err.message : '网络请求失败';
    return { ok: false, models: [], error: `连接失败：${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

export interface OpenAIToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type OpenAIChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: OpenAIToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface OpenAIChatResult {
  ok: boolean;
  message?: {
    role: 'assistant';
    content: string | null;
    tool_calls?: OpenAIToolCall[];
  };
  error?: string;
}

export async function callOpenAIChatWithTools(params: {
  config: Pick<LlmConfig, 'baseUrl' | 'apiKey' | 'model' | 'temperature' | 'maxTokens'>;
  messages: OpenAIChatMessage[];
  tools: OpenAIToolDefinition[];
  signal?: AbortSignal;
}): Promise<OpenAIChatResult> {
  const normalized = normalizeOpenAIBaseUrl(params.config.baseUrl);
  if (!/^https?:\/\//i.test(normalized)) {
    return { ok: false, error: '接口地址格式不正确' };
  }
  const model = params.config.model.trim();
  if (!model) {
    return { ok: false, error: '尚未配置模型名称' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);
  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      clearTimeout(timer);
      return { ok: false, error: '已取消' };
    }
    params.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const reqBody: Record<string, unknown> = {
      model,
      messages: params.messages,
      tools: params.tools,
      tool_choice: 'auto',
      temperature: params.config.temperature,
    };
    if (params.config.maxTokens > 0) {
      reqBody.max_tokens = params.config.maxTokens;
    }
    const res = await fetch(`${normalized}/chat/completions`, {
      method: 'POST',
      headers: buildAuthHeaders(params.config.apiKey, true),
      body: JSON.stringify(reqBody),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await extractErrorText(res);
      return { ok: false, error: detail };
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: string | null;
          tool_calls?: OpenAIToolCall[];
        };
      }>;
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) {
      return { ok: false, error: '模型返回内容为空' };
    }
    return {
      ok: true,
      message: {
        role: 'assistant',
        content: typeof msg.content === 'string' ? msg.content : null,
        tool_calls: Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0 ? msg.tool_calls : undefined,
      },
    };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: params.signal?.aborted ? '已取消' : '请求超时' };
    }
    const text = err instanceof Error ? err.message : '网络请求失败';
    return { ok: false, error: text };
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function streamOpenAIChat(params: {
  config: Pick<LlmConfig, 'baseUrl' | 'apiKey' | 'model' | 'temperature' | 'maxTokens'>;
  messages: OpenAIChatMessage[];
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<{ ok: boolean; text: string; cancelled?: boolean; error?: string }> {
  const normalized = normalizeOpenAIBaseUrl(params.config.baseUrl);
  if (!/^https?:\/\//i.test(normalized)) {
    return { ok: false, text: '', error: '接口地址格式不正确' };
  }
  const model = params.config.model.trim();
  if (!model) {
    return { ok: false, text: '', error: '尚未配置模型名称' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90000);
  const onExternalAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      clearTimeout(timer);
      return { ok: false, text: '', cancelled: true, error: '已取消' };
    }
    params.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let fullText = '';
  try {
    const reqBody: Record<string, unknown> = {
      model,
      messages: params.messages,
      temperature: params.config.temperature,
      stream: true,
    };
    if (params.config.maxTokens > 0) {
      reqBody.max_tokens = params.config.maxTokens;
    }

    const res = await fetch(`${normalized}/chat/completions`, {
      method: 'POST',
      headers: buildAuthHeaders(params.config.apiKey, true),
      body: JSON.stringify(reqBody),
      signal: controller.signal,
    });
    if (!res.ok) {
      const detail = await extractErrorText(res);
      return { ok: false, text: '', error: detail };
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    if (!res.body || contentType.includes('application/json')) {
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      const text = typeof data.choices?.[0]?.message?.content === 'string'
        ? data.choices[0].message.content
        : '';
      if (text) {
        fullText = text;
        params.onDelta(text);
      }
      if (!fullText.trim()) {
        return { ok: false, text: '', error: '模型返回内容为空' };
      }
      return { ok: true, text: fullText };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line || !line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{
            delta?: { content?: string | null };
            message?: { content?: string | null };
          }>;
        };
        const piece =
          parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content;
        if (typeof piece === 'string' && piece.length > 0) {
          fullText += piece;
          params.onDelta(piece);
        }
      } catch {
      }
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        buffer += decoder.decode(value, { stream: true });
        let nlIdx = buffer.indexOf('\n');
        while (nlIdx !== -1) {
          const line = buffer.slice(0, nlIdx);
          buffer = buffer.slice(nlIdx + 1);
          processLine(line);
          nlIdx = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          processLine(line);
        }
      }
    } finally {
      void reader.cancel().catch(() => {});
    }

    if (!fullText.trim()) {
      return { ok: false, text: '', error: '模型返回内容为空' };
    }
    return { ok: true, text: fullText };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        text: fullText,
        cancelled: Boolean(params.signal?.aborted),
        error: params.signal?.aborted ? '已取消' : '请求超时',
      };
    }
    const text = err instanceof Error ? err.message : '网络请求失败';
    return { ok: false, text: fullText, error: text };
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export async function testOpenAIConnection(
  config: Pick<LlmConfig, 'baseUrl' | 'apiKey' | 'model'>,
): Promise<{ ok: boolean; latencyMs?: number; error?: string }> {
  const normalized = normalizeOpenAIBaseUrl(config.baseUrl);
  if (!/^https?:\/\//i.test(normalized)) {
    return { ok: false, error: '请输入以 http:// 或 https:// 开头的接口地址' };
  }
  const model = config.model.trim();
  if (!model) {
    return { ok: false, error: '请先选择或填写模型名称' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const start = Date.now();
  try {
    const res = await fetch(`${normalized}/chat/completions`, {
      method: 'POST',
      headers: buildAuthHeaders(config.apiKey, true),
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        max_tokens: 16,
        temperature: 0,
      }),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const detail = await extractErrorText(res);
      return { ok: false, error: `测试失败：${detail}` };
    }
    return { ok: true, latencyMs };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: '测试超时，请检查接口地址或网络' };
    }
    const msg = err instanceof Error ? err.message : '网络请求失败';
    return { ok: false, error: `连接失败：${msg}` };
  } finally {
    clearTimeout(timer);
  }
}
