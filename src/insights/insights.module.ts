import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module';
import { AppConfig } from '../config/app-config.service';
import { ReportsModule } from '../reports/reports.module';
import { InsightsService } from './insights.service';
import { ClaudeProvider } from './llm/claude.provider';
import { GeminiProvider } from './llm/gemini.provider';
import { LLM_PROVIDER, LlmProvider } from './llm/llm-provider.interface';
import { PromptRegistry } from './prompts/prompt-registry.service';

function llmFactory(config: AppConfig): LlmProvider {
  if (config.get('LLM_PROVIDER') === 'gemini') {
    return new GeminiProvider(
      new GoogleGenAI({ apiKey: config.get('GEMINI_API_KEY') }),
      config.get('GEMINI_MODEL'),
    );
  }
  // Zero-arg-compatible: falls back to the SDK's own credential resolution when the key is unset.
  const apiKey = config.get('ANTHROPIC_API_KEY');
  return new ClaudeProvider(new Anthropic(apiKey ? { apiKey } : {}), config.get('CLAUDE_MODEL'));
}

@Module({
  imports: [ReportsModule, AccountsModule],
  providers: [
    { provide: LLM_PROVIDER, inject: [AppConfig], useFactory: llmFactory },
    PromptRegistry,
    InsightsService,
  ],
  exports: [InsightsService, PromptRegistry],
})
export class InsightsModule {}
