/**
 * Groq LLM client — Bahasa Indonesia message composition + parsing assistance.
 * Model: openai/gpt-oss-120b (primary), qwen/qwen3.8-27b (fallback).
 */

import type { AppConfig } from '../env.js';

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class GroqClient {
  constructor(private readonly cfg: Pick<AppConfig, 'groqApiKey' | 'groqModel' | 'groqModelFast'>) {}

  async chatJson(messages: LlmMessage[], maxTokens = 512): Promise<unknown> {
    const raw = await this.chat(messages, maxTokens, true);
    // Strip code fences if any, then parse strictly.
    const cleaned = raw.replace(/```json|```/g, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('LLM returned no JSON object');
    return JSON.parse(cleaned.slice(start, end + 1));
  }

  async chat(messages: LlmMessage[], maxTokens = 512, jsonMode = false): Promise<string> {
    const models = [this.cfg.groqModel, this.cfg.groqModelFast];
    let lastErr: unknown;
    for (const model of models) {
      try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.cfg.groqApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            max_tokens: maxTokens,
            ...(jsonMode ? { response_format: { type: 'json_object' } } : {}),
          }),
          signal: AbortSignal.timeout(45_000),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new Error(`Groq HTTP ${res.status}: ${body.slice(0, 200)}`);
        }
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = data.choices?.[0]?.message?.content;
        if (!content) throw new Error('Groq: empty completion');
        return content;
      } catch (err) {
        lastErr = err;
      }
    }
    throw new Error(`Groq failed for all models: ${String(lastErr)}`);
  }
}
