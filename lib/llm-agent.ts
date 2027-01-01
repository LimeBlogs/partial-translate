import {
  callOpenAIChatWithTools,
  type OpenAIChatMessage,
  type OpenAIToolDefinition,
} from './llm-client';
import type {
  LlmConfig,
  LlmContextWindow,
  LlmPageContext,
  LlmRecentTranslation,
  LlmSentencePayload,
} from './types';

export interface LlmTranslationPair {
  id: string;
  translation: string;
}

export interface RunLlmBatchParams {
  config: LlmConfig;
  pageContext: LlmPageContext;
  sentences: LlmSentencePayload[];
  contextMap: Record<string, LlmContextWindow>;
  recentTranslations?: LlmRecentTranslation[];
  signal?: AbortSignal;
  onTranslations?: (items: LlmTranslationPair[]) => void;
}

export interface RunLlmBatchResult {
  ok: boolean;
  translated: LlmTranslationPair[];
  remainingIds: string[];
  turns: number;
  cancelled?: boolean;
  error?: string;
}

export const LLM_AGENT_TOOLS: OpenAIToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'translate_sentences',
      description: 'Submit translated Chinese sentences matched by sentence id.',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            description: 'List of translated sentences.',
            items: {
              type: 'object',
              properties: {
                id: {
                  type: 'string',
                  description: 'Sentence id such as s1, s2.',
                },
                translation: {
                  type: 'string',
                  description: 'Translated Chinese text for this sentence.',
                },
              },
              required: ['id', 'translation'],
            },
          },
        },
        required: ['items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_context',
      description: 'Read the full paragraph and neighboring paragraphs for a sentence id or paragraph id.',
      parameters: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Sentence id like s1 or paragraph id like p1.',
          },
        },
        required: ['id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'finish',
      description: 'Call this once all sentences in the batch have been translated.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
];

const YAML_RESERVED_SCALAR = /^(?:true|false|null|~|yes|no|on|off|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)$/i;

function formatYamlString(value: string): string {
  if (
    !value ||
    /^\s|\s$/.test(value) ||
    /[\r\n\t]/.test(value) ||
    /:\s|:$|\s#|^#/.test(value) ||
    /^[-?:,[\]{}&*!|>'"%@`]/.test(value) ||
    YAML_RESERVED_SCALAR.test(value)
  ) {
    return JSON.stringify(value);
  }
  return value;
}

function formatYamlIdList(ids: string[]): string {
  return `[${ids.map((id) => formatYamlString(id)).join(', ')}]`;
}

function buildBatchUserPayload(
  pageContext: LlmPageContext,
  sentences: LlmSentencePayload[],
  recentTranslations?: LlmRecentTranslation[],
): string {
  const lines: string[] = [
    'page:',
    `  title: ${formatYamlString(pageContext.title)}`,
    `  hostname: ${formatYamlString(pageContext.hostname)}`,
    `  topic: ${formatYamlString(pageContext.domainLabel)}`,
    'progress:',
    `  totalSentences: ${pageContext.totalSentences}`,
    `  totalParagraphs: ${pageContext.totalParagraphs}`,
    `  batchCount: ${sentences.length}`,
    'sentences:',
  ];

  for (const s of sentences) {
    lines.push(`  - id: ${formatYamlString(s.id)}`);
    lines.push(`    paragraphId: ${formatYamlString(s.paragraphId)}`);
    lines.push(`    text: ${formatYamlString(s.text)}`);
  }

  if (recentTranslations && recentTranslations.length > 0) {
    lines.push('recentTranslations:');
    for (const r of recentTranslations) {
      lines.push(`  - id: ${formatYamlString(r.id)}`);
      lines.push(`    text: ${formatYamlString(r.text)}`);
      lines.push(`    translation: ${formatYamlString(r.translation)}`);
    }
  }

  return lines.join('\n');
}

function formatContextWindowYaml(win: LlmContextWindow): string {
  const lines: string[] = [
    `paragraphId: ${formatYamlString(win.paragraphId)}`,
    'sentences:',
  ];
  for (const s of win.sentences) {
    lines.push(`  - id: ${formatYamlString(s.id)}`);
    lines.push(`    text: ${formatYamlString(s.text)}`);
  }
  if (win.prevParagraph) {
    lines.push('prevParagraph:');
    lines.push(`  id: ${formatYamlString(win.prevParagraph.id)}`);
    lines.push(`  text: ${formatYamlString(win.prevParagraph.text)}`);
  }
  if (win.nextParagraph) {
    lines.push('nextParagraph:');
    lines.push(`  id: ${formatYamlString(win.nextParagraph.id)}`);
    lines.push(`  text: ${formatYamlString(win.nextParagraph.text)}`);
  }
  return lines.join('\n');
}

function safeParseArgs(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export async function runLlmBatchAgent(
  params: RunLlmBatchParams,
): Promise<RunLlmBatchResult> {
  const { config, pageContext, sentences, contextMap, recentTranslations, signal, onTranslations } =
    params;
  if (sentences.length === 0) {
    return { ok: true, translated: [], remainingIds: [], turns: 0 };
  }

  const validIds = new Set(sentences.map((s) => s.id));
  const sentenceToParagraph = new Map<string, string>();
  for (const s of sentences) {
    sentenceToParagraph.set(s.id, s.paragraphId);
  }

  const translatedMap = new Map<string, string>();
  const messages: OpenAIChatMessage[] = [];
  if (config.systemPrompt.trim()) {
    messages.push({ role: 'system', content: config.systemPrompt.trim() });
  }
  messages.push({
    role: 'user',
    content: buildBatchUserPayload(pageContext, sentences, recentTranslations),
  });

  const maxTurns = Math.max(2, Math.min(20, config.maxTurns || 8));
  let turns = 0;
  let nudged = false;

  while (turns < maxTurns) {
    if (signal?.aborted) {
      return {
        ok: false,
        translated: Array.from(translatedMap.entries()).map(([id, translation]) => ({
          id,
          translation,
        })),
        remainingIds: sentences.map((s) => s.id).filter((id) => !translatedMap.has(id)),
        turns,
        cancelled: true,
      };
    }

    turns += 1;
    const res = await callOpenAIChatWithTools({
      config,
      messages,
      tools: LLM_AGENT_TOOLS,
      signal,
    });

    if (!res.ok || !res.message) {
      const remainingIds = sentences.map((s) => s.id).filter((id) => !translatedMap.has(id));
      return {
        ok: false,
        translated: Array.from(translatedMap.entries()).map(([id, translation]) => ({
          id,
          translation,
        })),
        remainingIds,
        turns,
        cancelled: Boolean(signal?.aborted),
        error: res.error ?? '模型调用失败',
      };
    }

    const assistantMsg = res.message;
    messages.push(assistantMsg);

    const toolCalls = assistantMsg.tool_calls;
    if (!toolCalls || toolCalls.length === 0) {
      const remainingIds = sentences.map((s) => s.id).filter((id) => !translatedMap.has(id));
      if (remainingIds.length === 0 || nudged) {
        break;
      }
      nudged = true;
      messages.push({
        role: 'user',
        content: [
          `remainingIds: ${formatYamlIdList(remainingIds)}`,
          'hint: Use translate_sentences tool to submit remaining translations.',
        ].join('\n'),
      });
      continue;
    }

    let finished = false;
    for (const call of toolCalls) {
      const name = call.function?.name;
      const args = safeParseArgs(call.function?.arguments ?? '{}');

      if (name === 'translate_sentences') {
        const rawItems = Array.isArray(args?.items) ? args.items : [];
        const accepted: LlmTranslationPair[] = [];
        const rejected: string[] = [];

        for (const entry of rawItems) {
          if (!entry || typeof entry !== 'object') continue;
          const obj = entry as Record<string, unknown>;
          const id = typeof obj.id === 'string' ? obj.id.trim() : '';
          const translation =
            typeof obj.translation === 'string' ? obj.translation.trim() : '';
          if (!id || !validIds.has(id) || !translation) {
            if (id) rejected.push(id);
            continue;
          }
          translatedMap.set(id, translation);
          accepted.push({ id, translation });
        }

        if (accepted.length > 0 && onTranslations) {
          onTranslations(accepted);
        }

        const remaining = sentences.map((s) => s.id).filter((id) => !translatedMap.has(id));
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: [
            `accepted: ${formatYamlIdList(accepted.map((a) => a.id))}`,
            `rejected: ${formatYamlIdList(rejected)}`,
            `doneCount: ${translatedMap.size}`,
            `batchCount: ${sentences.length}`,
            `remaining: ${formatYamlIdList(remaining)}`,
          ].join('\n'),
        });
        continue;
      }

      if (name === 'get_context') {
        const reqId = typeof args?.id === 'string' ? args.id.trim() : '';
        const paraId = sentenceToParagraph.get(reqId) ?? reqId;
        const win = contextMap[paraId];
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: win
            ? formatContextWindowYaml(win)
            : `error: context_not_found\nid: ${formatYamlString(reqId)}`,
        });
        continue;
      }

      if (name === 'finish') {
        finished = true;
        messages.push({
          role: 'tool',
          tool_call_id: call.id,
          content: 'ok: true',
        });
        continue;
      }

      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: `error: unknown_tool\nname: ${formatYamlString(name ?? '')}`,
      });
    }

    const remainingIds = sentences.map((s) => s.id).filter((id) => !translatedMap.has(id));
    if (finished || remainingIds.length === 0) {
      break;
    }
  }

  const remainingIds = sentences.map((s) => s.id).filter((id) => !translatedMap.has(id));
  return {
    ok: remainingIds.length === 0 || translatedMap.size > 0,
    translated: Array.from(translatedMap.entries()).map(([id, translation]) => ({
      id,
      translation,
    })),
    remainingIds,
    turns,
  };
}
