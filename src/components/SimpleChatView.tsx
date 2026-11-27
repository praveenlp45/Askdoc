import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Home,
  UploadCloud,
  Plus,
  Send,
  FileText,
  Sparkles,
  CheckCircle2,
  Copy,
  Check,
  Loader2,
  User,
  ArrowRight,
  HelpCircle,
} from 'lucide-react';
import { ChatMessage, DocumentRecord } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';

interface SimpleChatViewProps {
  document: DocumentRecord | null;
  messages: ChatMessage[];
  onSendMessage: (query: string) => void;
  isStreaming: boolean;
  onBackToHome: () => void;
  onChangePDF: () => void;
  onNewChat: () => void;
  onSelectPrompt: (prompt: string) => void;
}

export const SimpleChatView: React.FC<SimpleChatViewProps> = ({
  document,
  messages,
  onSendMessage,
  isStreaming,
  onBackToHome,
  onChangePDF,
  onNewChat,
  onSelectPrompt,
}) => {
  const [input, setInput] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isStreaming]);

  // Auto-resize textarea based on content
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 180)}px`;
    }
  }, [input]);

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || isStreaming) return;
    onSendMessage(input.trim());
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const docName = document?.name || 'Uploaded Document';
  const cleanDocName = docName.replace(/\.[^/.]+$/, '');

  // 4 dynamic suggested questions tailored to the document
  const suggestedQuestions = [
    `Summarize the key takeaways and main conclusions of ${cleanDocName}`,
    'What are the most significant findings, metrics, or financial results?',
    'Explain the core methodologies, strategies, or procedures described',
    'List all critical key points and recommendations mentioned across pages',
  ];

  return (
    <div className="flex flex-col h-[100dvh] w-full bg-[#FFFFFF] text-[#101D35] overflow-hidden selection:bg-[#EAF2FF] selection:text-[#0866F5]">
      {/* ============================================================== */}
      {/* 1. TOP NAVIGATION BAR (Height ~72px, Sticky, 3 Action Buttons) */}
      {/* ============================================================== */}
      <header className="h-[72px] min-h-[72px] shrink-0 w-full bg-white/95 backdrop-blur-md border-b border-[#EAF2FF] px-4 sm:px-8 lg:px-12 flex items-center justify-between sticky top-0 z-30 shadow-xs">
        {/* Left: AskDoc Logo & Wordmark */}
        <div
          onClick={onBackToHome}
          className="flex items-center gap-2.5 cursor-pointer group shrink-0"
          title="AskDoc Home"
        >
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0866F5] to-[#044bc4] flex items-center justify-center text-white shadow-xs group-hover:scale-105 transition-transform duration-200">
            <svg
              className="w-4.5 h-4.5 text-white"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <path d="M10 13a2 2 0 1 0 4 0 2 2 0 0 0-4 0" />
              <path d="M12 15v3" />
            </svg>
          </div>
          <span className="font-extrabold text-xl tracking-tight text-[#101D35] group-hover:text-[#0866F5] transition-colors">
            AskDoc
          </span>
        </div>

        {/* Center: Three Primary Navigation Buttons (Home, Upload PDF, New Chat) */}
        <nav className="flex items-center gap-1.5 sm:gap-2.5 bg-[#F8FAFF] p-1 rounded-2xl border border-[#EAF2FF]">
          {/* Button 1: Home */}
          <button
            type="button"
            onClick={onBackToHome}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[#52617A] hover:text-[#0866F5] hover:bg-[#EAF2FF] transition-all duration-200 cursor-pointer active:scale-95"
            title="Return to AskDoc Homepage"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Home</span>
          </button>

          {/* Button 2: Upload PDF */}
          <button
            type="button"
            onClick={onChangePDF}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[#52617A] hover:text-[#0866F5] hover:bg-[#EAF2FF] transition-all duration-200 cursor-pointer active:scale-95"
            title="Upload a new or different PDF"
          >
            <UploadCloud className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Upload PDF</span>
          </button>

          {/* Button 3: New Chat */}
          <button
            type="button"
            onClick={onNewChat}
            className="flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold text-[#0866F5] bg-[#EAF2FF] hover:bg-[#d6e7ff] transition-all duration-200 cursor-pointer shadow-xs active:scale-95"
            title="Start a fresh chat conversation"
          >
            <Plus className="w-4 h-4 shrink-0 text-[#0866F5]" />
            <span>New Chat</span>
          </button>
        </nav>

        {/* Right: Active Uploaded PDF & Ready Status */}
        <div className="flex items-center gap-2">
          <div
            onClick={onChangePDF}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#EAF2FF]/80 border border-[#0866F5]/20 text-[#0866F5] text-xs font-medium max-w-[170px] sm:max-w-[240px] md:max-w-xs truncate shadow-xs hover:bg-[#dbe9ff] transition-colors cursor-pointer group"
            title={`Active document: ${docName} (Click to change)`}
          >
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <FileText className="w-3.5 h-3.5 shrink-0 text-[#0866F5]" />
            <span className="truncate font-semibold text-[#101D35] group-hover:text-[#0866F5] transition-colors">
              {docName}
            </span>
            <span className="hidden md:inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-white text-emerald-700 border border-emerald-200 shrink-0">
              Ready
            </span>
          </div>
        </div>
      </header>

      {/* ============================================================== */}
      {/* 2. CHAT WINDOW – MAIN CONTENT (Full-page, spacious, readable)  */}
      {/* ============================================================== */}
      <main className="flex-1 overflow-y-auto px-4 sm:px-8 lg:px-12 py-6 w-full scroll-smooth">
        <div className="w-full max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto space-y-6">
          {messages.length === 0 ? (
            /* ========================================================== */
            /* 3. EMPTY CHAT STATE: Document Ready & Suggested Questions  */
            /* ========================================================== */
            <div className="py-10 sm:py-16 flex flex-col items-center justify-center text-center space-y-8 animate-fadeIn">
              {/* Document Ready Emblem */}
              <div className="relative">
                <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-[#EAF2FF] to-[#d6e7ff] text-[#0866F5] flex items-center justify-center shadow-[0_8px_24px_rgba(8,102,245,0.14)] border border-[#0866F5]/15">
                  <FileText className="w-10 h-10 text-[#0866F5]" />
                </div>
                <div className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center text-white shadow-xs">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
              </div>

              {/* Title & Description */}
              <div className="space-y-2.5 max-w-xl">
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#101D35]">
                  <span className="text-[#0866F5]">{cleanDocName}</span> is ready!
                </h2>
                <p className="text-sm sm:text-base text-[#52617A] leading-relaxed">
                  Ask any question about this document. AskDoc uses strict anti-hallucination verification to provide accurate answers with exact page citations.
                </p>
              </div>

              {/* 4 Suggested Questions Grid (Subtle Lift Hover Effect) */}
              <div className="w-full max-w-3xl space-y-3 pt-2">
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#52617A] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#0866F5]" />
                    <span>Suggested Questions from Document</span>
                  </p>
                  <span className="text-[11px] text-[#52617A]">Click to ask immediately</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {suggestedQuestions.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSelectPrompt(prompt)}
                      className="p-4 rounded-2xl bg-white border border-[#EAF2FF] hover:border-[#0866F5]/40 hover:bg-[#F8FAFF] shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 text-left group cursor-pointer flex flex-col justify-between h-full"
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="w-6 h-6 rounded-lg bg-[#EAF2FF] text-[#0866F5] font-bold text-xs flex items-center justify-center shrink-0 group-hover:bg-[#0866F5] group-hover:text-white transition-colors">
                          {idx + 1}
                        </span>
                        <p className="text-xs sm:text-sm font-medium text-[#101D35] group-hover:text-[#0866F5] transition-colors leading-snug">
                          {prompt}
                        </p>
                      </div>
                      <div className="mt-3 flex items-center justify-end text-[11px] font-semibold text-[#0866F5] opacity-0 group-hover:opacity-100 transition-opacity">
                        <span>Ask question</span>
                        <ArrowRight className="w-3 h-3 ml-1" />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            /* ========================================================== */
            /* 4. ACTIVE CONVERSATION MESSAGES                            */
            /* ========================================================== */
            <div className="space-y-6 pb-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex gap-3 sm:gap-4 ${
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  {/* AI Assistant Avatar */}
                  {msg.role === 'assistant' && (
                    <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-[#0866F5] to-[#2563EB] text-white flex items-center justify-center text-xs font-bold shrink-0 shadow-sm mt-1">
                      <Sparkles className="w-4.5 h-4.5" />
                    </div>
                  )}

                  {/* Message Bubble Container */}
                  <div
                    className={`relative group max-w-[95%] sm:max-w-[85%] md:max-w-[80%] rounded-2xl p-4 sm:p-5.5 text-sm sm:text-[15px] leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-[#0866F5] text-white rounded-tr-xs shadow-[0_4px_16px_rgba(8,102,245,0.18)]'
                        : 'bg-white border border-[#EAF2FF] text-[#101D35] rounded-tl-xs shadow-[0_2px_12px_rgba(16,29,53,0.04)]'
                    }`}
                  >
                    {/* Message Content */}
                    <div>
                      {msg.role === 'user' ? (
                        <div className="whitespace-pre-wrap font-medium break-words">
                          {msg.content}
                        </div>
                      ) : msg.content ? (
                        <MarkdownRenderer content={msg.content} />
                      ) : (msg.isStreaming !== false && isStreaming) ? (
                        /* Typing / Generating Indicator */
                        <div className="flex items-center gap-3 text-[#52617A] py-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-[#0866F5] animate-bounce" style={{ animationDelay: '0ms' }} />
                            <span className="w-2 h-2 rounded-full bg-[#0866F5] animate-bounce" style={{ animationDelay: '150ms' }} />
                            <span className="w-2 h-2 rounded-full bg-[#0866F5] animate-bounce" style={{ animationDelay: '300ms' }} />
                          </div>
                          <span className="text-xs sm:text-sm font-medium text-[#0866F5]">
                            Retrieving context from {docName} & generating verified answer...
                          </span>
                        </div>
                      ) : (
                        <div className="text-sm text-[#52617A] italic py-1">
                          No answer could be retrieved. Please try asking again.
                        </div>
                      )}
                    </div>

                    {/* Citations Pill on AI Assistant message */}
                    {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                      <div className="pt-3.5 mt-3.5 border-t border-[#EAF2FF] flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#52617A] flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Verified Citations ({msg.citations.length}):</span>
                        </span>
                        {msg.citations.map((cite, idx) => (
                          <div
                            key={idx}
                            className="group/cite relative inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50/90 border border-emerald-200 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 transition-colors cursor-help"
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                            <span>
                              Source {idx + 1}
                              {cite.page_number ? ` • Page ${cite.page_number}` : ''}
                            </span>
                            {cite.relevance_score ? (
                              <span className="text-[10px] text-emerald-700 bg-white px-1.5 py-0.5 rounded-full border border-emerald-300 font-bold">
                                {(cite.relevance_score * 100).toFixed(0)}%
                              </span>
                            ) : null}

                            {/* Snippet Tooltip on Hover */}
                            {cite.text_snippet && (
                              <div className="hidden group-hover/cite:block absolute bottom-full left-0 mb-2 w-72 sm:w-80 p-3 bg-[#101D35] text-white text-[11px] font-normal rounded-xl shadow-2xl z-40 pointer-events-none line-clamp-4 leading-relaxed border border-slate-700">
                                <div className="text-[10px] text-emerald-400 font-bold mb-1">
                                  Excerpt from Page {cite.page_number || '1'}:
                                </div>
                                {cite.text_snippet}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Copy Button */}
                    {msg.role === 'assistant' && msg.content && (
                      <div className="absolute top-3 right-3 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg.id, msg.content)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-[#0866F5] hover:bg-[#EAF2FF] transition-colors"
                          title="Copy answer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* User Avatar */}
                  {msg.role === 'user' && (
                    <div className="w-9 h-9 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-bold text-slate-700 shrink-0 mt-1 shadow-xs">
                      <User className="w-4.5 h-4.5 text-slate-600" />
                    </div>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>
      </main>

      {/* ============================================================== */}
      {/* 5. CHAT INPUT AREA (Fixed Bottom Composer)                     */}
      {/* ============================================================== */}
      <footer className="shrink-0 w-full bg-white/95 backdrop-blur-md border-t border-[#EAF2FF] px-4 sm:px-8 lg:px-12 py-3.5 sm:py-4 z-20 shadow-[0_-4px_20px_rgba(16,29,53,0.03)]">
        <div className="w-full max-w-5xl lg:max-w-6xl xl:max-w-7xl mx-auto space-y-2">
          <form
            onSubmit={handleSubmit}
            className="flex items-end gap-3 bg-white border border-[#EAF2FF] rounded-2xl p-2.5 shadow-sm focus-within:border-[#0866F5] focus-within:ring-2 focus-within:ring-[#0866F5]/10 transition-all duration-200"
          >
            {/* Auto-expanding Textarea */}
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Ask a question about ${docName}... (Press Enter to send, Shift+Enter for new line)`}
              disabled={isStreaming}
              className="flex-1 max-h-44 min-h-[44px] bg-transparent border-none outline-none text-sm sm:text-base text-[#101D35] placeholder-[#52617A]/60 px-3 py-2.5 resize-none leading-relaxed"
              autoFocus
            />

            {/* Send Button */}
            <button
              type="submit"
              disabled={!input.trim() || isStreaming}
              className={`flex items-center justify-center h-11 w-11 rounded-xl transition-all duration-200 shrink-0 cursor-pointer ${
                input.trim() && !isStreaming
                  ? 'bg-[#0866F5] hover:bg-[#0654cd] text-white shadow-md shadow-[#0866F5]/25 active:scale-95'
                  : 'bg-slate-100 text-slate-300 cursor-not-allowed'
              }`}
              title="Send message (Enter)"
            >
              {isStreaming ? (
                <Loader2 className="w-5 h-5 animate-spin text-white" />
              ) : (
                <Send className="w-5 h-5 text-white" />
              )}
            </button>
          </form>

          {/* Bottom Grounding Caption */}
          <div className="flex items-center justify-between text-[11px] text-[#52617A] px-2">
            <span>
              AskDoc AI answers strictly using retrieved context from <strong>{docName}</strong>.
            </span>
            <span className="hidden sm:inline-block text-[#0866F5] font-medium">
              Zero Hallucination Guaranteed
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
};
