import React, { useState, useEffect, useRef } from 'react';
import { LandingPage } from './components/LandingPage';
import { SimpleChatView } from './components/SimpleChatView';
import {
  DocumentRecord,
  ChatMessage,
  EngineHealth,
  Citation,
  AgentStep,
} from './types';

export default function App() {
  const [activeTab, setActiveTab] = useState<'landing' | 'chat'>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#chat') {
      return 'chat';
    }
    return 'landing';
  });

  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [activeDoc, setActiveDoc] = useState<DocumentRecord | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchHealth = async () => {
    try {
      await fetch('/api/health');
    } catch (err) {
      console.warn('Failed to fetch engine health:', err);
    }
  };

  const fetchDocuments = async (): Promise<DocumentRecord[]> => {
    try {
      const resp = await fetch('/api/documents');
      if (resp.ok) {
        const data = await resp.json();
        const docs: DocumentRecord[] = data.documents || [];
        setDocuments(docs);
        if (docs.length > 0 && !activeDoc) {
          setActiveDoc(docs[docs.length - 1]);
        }
        return docs;
      }
    } catch (err) {
      console.warn('Failed to fetch documents:', err);
    }
    return [];
  };

  useEffect(() => {
    fetchHealth();
    fetchDocuments();

    const handleHash = () => {
      if (window.location.hash === '#chat') {
        setActiveTab('chat');
      } else {
        setActiveTab('landing');
      }
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const handleUploadSuccess = (newDoc?: DocumentRecord) => {
    fetchDocuments().then((docs) => {
      if (newDoc) {
        setActiveDoc(newDoc);
      } else if (docs.length > 0) {
        setActiveDoc(docs[docs.length - 1]);
      }
    });

    // Start fresh conversation session for newly uploaded PDF
    const newConvId = `conv-${Date.now()}`;
    setActiveConversationId(newConvId);
    setMessages([]);
    window.location.hash = 'chat';
    setActiveTab('chat');
  };

  const handleNavigateToChat = () => {
    if (!activeConversationId) {
      setActiveConversationId(`conv-${Date.now()}`);
    }
    window.location.hash = 'chat';
    setActiveTab('chat');
  };

  const handleBackToHome = () => {
    window.location.hash = '';
    setActiveTab('landing');
  };

  const handleNewChat = () => {
    const newConvId = `conv-${Date.now()}`;
    setActiveConversationId(newConvId);
    setMessages([]);
  };

  const handleChangePDF = () => {
    fileInputRef.current?.click();
  };

  const handleQuickFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('files', file);

    try {
      setIsStreaming(true);
      const resp = await fetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      if (resp.ok) {
        const uploaded = await resp.json();
        const doc = Array.isArray(uploaded) ? uploaded[0] : uploaded;
        handleUploadSuccess(doc);
      }
    } catch (err) {
      console.error('Quick file upload error:', err);
    } finally {
      setIsStreaming(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleSendMessage = async (query: string) => {
    if (!query.trim() || isStreaming) return;

    let convId = activeConversationId;
    if (!convId) {
      convId = `conv-${Date.now()}`;
      setActiveConversationId(convId);
    }

    const userMsgId = `msg-${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: query,
      mode: 'rag',
      timestamp: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setIsStreaming(true);

    const assistantMsgId = `asst-${Date.now() + 1}`;
    const initialAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      mode: 'rag',
      timestamp: new Date().toISOString(),
      agentSteps: [],
      citations: [],
      isStreaming: true,
    };

    setMessages((prev) => [...prev, initialAssistantMsg]);

    const selectedDoc = activeDoc || (documents.length > 0 ? documents[documents.length - 1] : null);
    const filterDocIds = selectedDoc ? [selectedDoc.id] : undefined;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 50000);

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          query,
          mode: 'rag',
          conversation_id: convId,
          filter_doc_ids: filterDocIds,
          top_k: 10,
          alpha: 0.5,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`Streaming request failed with status: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';
      let accumulatedCitations: Citation[] = [];

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        // Normalize CRLF to LF
        const normalized = buffer.replace(/\r\n/g, '\n');
        const blocks = normalized.split('\n\n');
        buffer = blocks.pop() || '';

        for (const block of blocks) {
          if (!block.trim()) continue;

          let eventType = 'message';
          const dataLines: string[] = [];

          for (const line of block.split('\n')) {
            const trimmed = line.trim();
            if (trimmed.startsWith('event:')) {
              eventType = trimmed.slice(6).trim();
            } else if (trimmed.startsWith('data:')) {
              dataLines.push(trimmed.slice(5).trim());
            }
          }

          if (dataLines.length === 0) continue;
          const rawData = dataLines.join('\n');

          try {
            const parsed = JSON.parse(rawData);

            if (eventType === 'citations') {
              accumulatedCitations = Array.isArray(parsed) ? parsed : [];
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, citations: accumulatedCitations } : m
                )
              );
            } else if (eventType === 'token') {
              const textChunk = typeof parsed === 'string' ? parsed : (parsed.text || '');
              accumulatedText += textChunk;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, content: accumulatedText } : m
                )
              );
            } else if (eventType === 'done') {
              setMessages((prev) =>
                prev.map((m) => (m.id === assistantMsgId ? { ...m, isStreaming: false } : m))
              );
            } else if (eventType === 'error') {
              throw new Error(parsed.error || 'Stream error from server');
            }
          } catch (pErr: any) {
            if (eventType === 'error') throw pErr;
          }
        }
      }

      if (!accumulatedText.trim()) {
        throw new Error('Stream ended without returning text content.');
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, isStreaming: false } : m
          )
        );
      }
    } catch (err: any) {
      console.warn('Streaming error, falling back to synchronous /api/chat:', err);
      // Fallback to standard POST /api/chat
      try {
        const fallbackResp = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query,
            mode: 'rag',
            conversation_id: convId,
            filter_doc_ids: filterDocIds,
            top_k: 12,
            alpha: 0.5,
          }),
        });

        if (fallbackResp.ok) {
          const data = await fallbackResp.json();
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: data.answer || "I was unable to find relevant information in your uploaded document.",
                    citations: data.citations || [],
                    isStreaming: false,
                  }
                : m
            )
          );
        } else {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content: "Unable to process this request. Please try asking again.",
                    isStreaming: false,
                  }
                : m
            )
          );
        }
      } catch (fErr: any) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  content: "Connection error. Please check your network and try again.",
                  isStreaming: false,
                }
              : m
          )
        );
      }
    } finally {
      clearTimeout(timeoutId);
      setIsStreaming(false);
      // Ensure the assistant message loading state is permanently reset
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                content: m.content || "Unable to complete request. Please try asking again.",
                isStreaming: false,
              }
            : m
        )
      );
    }
  };

  return (
    <>
      {/* Hidden input for Change PDF in SimpleChatView */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,application/pdf"
        className="hidden"
        onChange={handleQuickFileInputChange}
      />

      {/* Screen 1: AskDoc Main Homepage (Image 1) */}
      {activeTab === 'landing' ? (
        <LandingPage
          onNavigateToChat={handleNavigateToChat}
          onUploadSuccess={handleUploadSuccess}
          docCount={documents.length}
        />
      ) : (
        /* Screen 2: Clean Full-Page Chat Window */
        <SimpleChatView
          document={activeDoc || (documents.length > 0 ? documents[documents.length - 1] : null)}
          messages={messages}
          onSendMessage={handleSendMessage}
          isStreaming={isStreaming}
          onBackToHome={handleBackToHome}
          onChangePDF={handleChangePDF}
          onNewChat={handleNewChat}
          onSelectPrompt={handleSendMessage}
        />
      )}
    </>
  );
}
