// worker/services/generalChat.ts
import { callGeminiGenerate } from './gemini';

export interface GeneralChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export async function executeGeneralChat(
  query: string,
  history: GeneralChatTurn[] = [],
  apiKey: string,
  model?: string
): Promise<{
  answer: string;
  agentSteps: any[];
  latencyMs: number;
}> {
  const startTime = Date.now();

  const systemInstruction = `You are AskDoc Intelligence Assistant, an articulate, friendly, and expert AI partner.
You assist with daily conversations, coding, debugging, mathematics, essays, general knowledge, explanations, and brainstorming.
Provide thorough, well-structured answers formatted in clear Markdown with bold headings, clean bullet points, and code blocks where helpful.
Maintain context across multi-turn follow-ups.`;

  // Format multi-turn history
  let conversationText = '';
  if (history && history.length > 0) {
    const recent = history.slice(-6);
    conversationText = recent
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');
  }

  const promptContent = conversationText
    ? `--- RECENT CONVERSATION HISTORY ---\n${conversationText}\n\nUser Question: ${query}`
    : `User Question: ${query}`;

  const answer = await callGeminiGenerate(promptContent, systemInstruction, apiKey, model);

  return {
    answer: answer || "I'm ready to help! Ask me anything about programming, writing, math, or general topics.",
    agentSteps: [
      {
        node: 'general_dialogue',
        status: 'completed',
        summary: 'Answered using general AI assistant model',
        duration_ms: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      },
    ],
    latencyMs: Date.now() - startTime,
  };
}
