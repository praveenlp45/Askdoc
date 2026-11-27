import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  UploadCloud,
  MessageSquare,
  FileText,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  BookOpen,
} from 'lucide-react';

interface LandingPageProps {
  onNavigateToChat: () => void;
  onUploadSuccess: (newDoc?: any) => void;
  docCount: number;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigateToChat,
  onUploadSuccess,
  docCount,
}) => {
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStatusText, setUploadStatusText] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successDocName, setSuccessDocName] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleUploadClick = () => {
    setErrorMessage(null);
    setSuccessDocName(null);
    fileInputRef.current?.click();
  };

  const handleChatNowClick = () => {
    if (docCount === 0) {
      // Guide user to upload a PDF first if none exists
      handleUploadClick();
    } else {
      onNavigateToChat();
    }
  };

  const processFile = async (file: File) => {
    // Validate file type
    const validExtensions = ['.pdf', '.docx', '.txt', '.md'];
    const hasValidExt = validExtensions.some((ext) =>
      file.name.toLowerCase().endsWith(ext)
    );

    if (!hasValidExt) {
      setErrorMessage('Please upload a valid PDF document (or DOCX/TXT).');
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setErrorMessage('File size exceeds the 50MB limit.');
      return;
    }

    setIsUploading(true);
    setUploadProgress(15);
    setUploadStatusText('Uploading PDF...');
    setErrorMessage(null);

    const formData = new FormData();
    formData.append('files', file);

    try {
      // Step 2: Extracting Text
      setUploadProgress(35);
      setUploadStatusText('Extracting Text...');

      const response = await fetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });

      // Step 3 & 4: Processing Document & Creating Embeddings
      setUploadProgress(65);
      setUploadStatusText('Processing Document...');

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error || 'Failed to upload and index document.');
      }

      setUploadProgress(85);
      setUploadStatusText('Creating Embeddings...');

      const uploadedDocs = await response.json();
      const newDoc = Array.isArray(uploadedDocs) ? uploadedDocs[0] : uploadedDocs;

      // Step 5: Indexing Complete
      setUploadProgress(100);
      setUploadStatusText('Indexing Complete.');
      setSuccessDocName(file.name);
      onUploadSuccess(newDoc);

      // Automatically transition to Chat Window after indexing is complete
      setTimeout(() => {
        setIsUploading(false);
        onNavigateToChat();
      }, 1000);
    } catch (err: any) {
      console.error('Upload failed:', err);
      setErrorMessage(err.message || 'An unexpected error occurred during upload.');
      setIsUploading(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processFile(file);
    }
    // reset input so same file can be re-selected if needed
    if (e.target) e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processFile(file);
    }
  };

  return (
    <div
      className="relative min-h-screen w-full bg-white text-[#101D35] overflow-x-hidden flex flex-col justify-between selection:bg-[#EAF2FF] selection:text-[#0866F5]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Hidden File Input for Native File Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,application/pdf"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Drag Overlay feedback */}
      <AnimatePresence>
        {isDragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-[#0866F5]/10 backdrop-blur-xs border-4 border-dashed border-[#0866F5] flex items-center justify-center p-6"
          >
            <div className="bg-white rounded-2xl p-8 shadow-2xl flex flex-col items-center gap-3 text-center max-w-sm">
              <UploadCloud className="w-12 h-12 text-[#0866F5] animate-bounce" />
              <h3 className="text-xl font-bold text-[#101D35]">Drop your PDF here</h3>
              <p className="text-sm text-[#52617A]">
                AskDoc will instantly extract, index, and prepare it for AI chat.
              </p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Header - Pure, Clean, Top-Left AskDoc Logo Only */}
      <header className="w-full max-w-7xl mx-auto px-6 sm:px-10 lg:px-16 pt-8 pb-4 flex items-center justify-between z-20">
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className="flex items-center gap-2.5 cursor-pointer group"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          {/* AskDoc Brand Icon */}
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0866F5] to-[#044bc4] flex items-center justify-center shadow-md shadow-[#0866F5]/25 group-hover:scale-105 transition-transform">
            <svg
              className="w-5 h-5 text-white"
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
          {/* AskDoc Wordmark */}
          <span className="text-2xl font-black tracking-tight text-[#101D35] group-hover:text-[#0866F5] transition-colors">
            AskDoc
          </span>
        </motion.div>

        {/* Subtle Indicator / Quick Chat access if docs exist */}
        {docCount > 0 && (
          <motion.button
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            onClick={onNavigateToChat}
            className="flex items-center gap-2 text-xs font-semibold text-[#0866F5] bg-[#EAF2FF] hover:bg-[#dbe9ff] px-3.5 py-1.5 rounded-full transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#0866F5] animate-ping" />
            <span>{docCount} Document{docCount > 1 ? 's' : ''} Ready</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </motion.button>
        )}
      </header>

      {/* Main Hero Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 sm:px-10 lg:px-16 flex items-center py-6 sm:py-10 lg:py-14 z-10">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          {/* Left Column: Text Content & Actions */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-6 flex flex-col items-start text-left space-y-6"
          >
            {/* Small Badge: AI PDF Assistant (RAG) */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.1, duration: 0.5 }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EAF2FF] border border-[#0866F5]/15 text-[#0866F5] text-xs font-semibold tracking-wide shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#0866F5]" />
              <span>AI PDF Assistant (RAG)</span>
            </motion.div>

            {/* Main Heading */}
            <h1 className="text-4xl sm:text-5xl lg:text-[3.5rem] font-extrabold leading-[1.12] tracking-tight text-[#101D35]">
              Your PDF, <br className="hidden sm:inline" />
              <span className="text-[#0866F5]">Your AI Assistant</span>
            </h1>

            {/* Description */}
            <p className="text-base sm:text-lg text-[#52617A] max-w-lg leading-relaxed font-normal">
              Upload a PDF and ask questions to get accurate, context-aware answers using RAG.
            </p>

            {/* CTA Buttons */}
            <div className="flex flex-wrap items-center gap-4 pt-2 w-full sm:w-auto">
              {/* Primary: Upload PDF */}
              <button
                type="button"
                onClick={handleUploadClick}
                disabled={isUploading}
                className="group relative flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-full bg-[#0866F5] text-white text-sm sm:text-base font-semibold shadow-[0_8px_20px_rgba(8,102,245,0.28)] hover:shadow-[0_12px_28px_rgba(8,102,245,0.4)] hover:-translate-y-0.5 active:translate-y-0 transition-all duration-200 cursor-pointer disabled:opacity-75 disabled:pointer-events-none"
              >
                {isUploading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-white" />
                ) : (
                  <UploadCloud className="w-5 h-5 text-white transition-transform group-hover:-translate-y-0.5" />
                )}
                <span>Upload PDF</span>
              </button>

              {/* Secondary: Chat Now */}
              <button
                type="button"
                onClick={handleChatNowClick}
                className="flex items-center justify-center gap-2 px-7 py-3.5 rounded-full bg-[#EAF2FF] hover:bg-[#dbe9ff] text-[#0866F5] text-sm sm:text-base font-semibold transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 text-[#0866F5]" />
                <span>Chat Now</span>
              </button>
            </div>

            {/* Error Message Toast */}
            {errorMessage && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center gap-2 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-600 font-medium"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{errorMessage}</span>
                <button
                  onClick={() => setErrorMessage(null)}
                  className="ml-auto text-red-400 hover:text-red-700 p-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </motion.div>
            )}

            {/* Ingestion Progress Bar (Active Uploading) */}
            {isUploading && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="w-full max-w-md p-4 bg-[#EAF2FF]/60 border border-[#0866F5]/20 rounded-2xl space-y-2.5"
              >
                <div className="flex justify-between items-center text-xs font-semibold text-[#101D35]">
                  <span className="flex items-center gap-1.5 text-[#0866F5]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{uploadStatusText}</span>
                  </span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full h-2 bg-white rounded-full overflow-hidden shadow-inner">
                  <div
                    className="h-full bg-gradient-to-r from-[#0866F5] to-[#3b82f6] rounded-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </motion.div>
            )}

            {/* Success Notification */}
            {successDocName && !isUploading && (
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex items-center gap-2.5 p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-medium text-emerald-800"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>{successDocName}</strong> uploaded successfully! Opening chat...
                </span>
              </motion.div>
            )}
          </motion.div>

          {/* Right Column: 3D/Isometric Laptop & Desk Scene Illustration */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, x: 30 }}
            animate={{ opacity: 1, scale: 1, x: 0 }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
            className="lg:col-span-6 relative flex items-center justify-center pt-4 lg:pt-0"
          >
            {/* Ambient Radial Soft Blue Glow Behind Laptop */}
            <div className="absolute w-[360px] sm:w-[480px] h-[360px] sm:h-[480px] bg-gradient-to-tr from-[#EAF2FF] via-[#d6e7ff]/70 to-transparent rounded-full blur-3xl pointer-events-none -z-10" />

            {/* Illustration Canvas / Composition Container */}
            <div className="relative w-full max-w-[540px] px-2 sm:px-4">
              {/* 1. Floating PDF Document Illustration Badge (Top-Right / Angle) */}
              <motion.div
                className="absolute -top-6 sm:-top-8 -right-1 sm:right-2 z-30 animate-float"
                whileHover={{ scale: 1.05, rotate: 2 }}
                transition={{ type: 'spring', stiffness: 300, damping: 20 }}
              >
                <div className="bg-white/95 backdrop-blur-md rounded-2xl p-3.5 sm:p-4 shadow-[0_12px_32px_rgba(8,102,245,0.18)] border border-[#EAF2FF] flex items-center gap-3 w-52 sm:w-56 cursor-default">
                  {/* PDF Icon Emblem */}
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-red-500 to-rose-600 text-white flex flex-col items-center justify-center font-bold text-[10px] shadow-sm shadow-red-500/30 shrink-0">
                    <FileText className="w-5 h-5 text-white" />
                    <span className="text-[9px] font-black -mt-0.5 tracking-wider">PDF</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <h4 className="text-xs font-bold text-[#101D35] truncate">
                      Annual_Report.pdf
                    </h4>
                    <p className="text-[10px] text-[#52617A] flex items-center gap-1 mt-0.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                      <span>48 Pages • 2.4 MB</span>
                    </p>
                    <div className="w-full bg-[#EAF2FF] h-1.5 rounded-full mt-1.5 overflow-hidden">
                      <div className="bg-[#0866F5] h-full w-[82%] rounded-full" />
                    </div>
                  </div>
                </div>
              </motion.div>

              {/* 2. Sleek Modern Laptop Illustration */}
              <div className="relative w-full mx-auto filter drop-shadow-[0_20px_35px_rgba(16,29,53,0.14)]">
                {/* Laptop Screen Bezel */}
                <div className="relative w-full bg-[#101D35] rounded-t-2xl sm:rounded-t-3xl pt-3 px-3 sm:pt-4 sm:px-4 pb-2 border-t border-x border-slate-700 shadow-2xl">
                  {/* Laptop Camera Indicator */}
                  <div className="absolute top-1.5 sm:top-2 left-1/2 -translate-x-1/2 flex items-center gap-1">
                    <div className="w-1.5 h-1.5 rounded-full bg-slate-900 border border-slate-700" />
                    <div className="w-1 h-1 rounded-full bg-emerald-400 opacity-60" />
                  </div>

                  {/* Laptop Display (AskDoc Chat Interface Inside) */}
                  <div className="relative w-full bg-white rounded-t-lg sm:rounded-t-xl overflow-hidden aspect-[16/10.5] flex flex-col border border-slate-200/90 shadow-inner">
                    {/* Screen Mini Top Bar */}
                    <div className="bg-[#f8faff] border-b border-slate-200/70 px-3 py-2 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <div className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                        <div className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                        <div className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                        <span className="ml-2 text-[10px] font-bold text-[#101D35] flex items-center gap-1">
                          <span className="text-[#0866F5]">AskDoc</span> AI Workspace
                        </span>
                      </div>

                      {/* Active Document Tag */}
                      <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EAF2FF] text-[#0866F5] text-[9px] font-semibold">
                        <FileText className="w-2.5 h-2.5" />
                        <span className="truncate max-w-[90px] sm:max-w-[120px]">
                          Financial_Report_2024.pdf
                        </span>
                      </div>
                    </div>

                    {/* Chat Area Inside Laptop */}
                    <div className="flex-1 p-3 sm:p-4 space-y-3 bg-gradient-to-b from-white to-[#f9fbff] overflow-hidden flex flex-col justify-end text-[11px] sm:text-xs">
                      {/* User Chat Bubble */}
                      <div className="flex items-start justify-end gap-2">
                        <div className="bg-[#0866F5] text-white px-3.5 py-2 rounded-2xl rounded-tr-xs max-w-[85%] shadow-xs font-medium">
                          What are the primary revenue drivers for Q3?
                        </div>
                        <div className="w-6 h-6 rounded-full bg-slate-200 border border-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-700 shrink-0">
                          U
                        </div>
                      </div>

                      {/* AI Chat Bubble with Verified Source Citation */}
                      <div className="flex items-start gap-2">
                        <div className="w-6 h-6 rounded-full bg-gradient-to-tr from-[#0866F5] to-[#2563EB] text-white flex items-center justify-center text-[10px] font-bold shrink-0 shadow-xs">
                          <Sparkles className="w-3.5 h-3.5" />
                        </div>
                        <div className="bg-white border border-[#EAF2FF] text-[#101D35] px-3.5 py-2.5 rounded-2xl rounded-tl-xs max-w-[88%] shadow-xs space-y-1.5">
                          <p className="leading-relaxed">
                            Based on page 14 of the report, enterprise ARR expanded by{' '}
                            <strong>42% YoY</strong>, driven by accelerated cloud migration and high contract expansion rates.
                          </p>
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9px] font-bold">
                              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                              <span>Source: Page 14</span>
                            </span>
                            <span className="text-[9px] text-[#52617A]">
                              Relevance: 98%
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Mock Input Bar Inside Screen */}
                      <div className="pt-1">
                        <div className="w-full bg-white border border-slate-200 rounded-xl px-3 py-1.5 flex items-center justify-between text-slate-400 text-[10px] shadow-xs">
                          <span>Ask a question about this document...</span>
                          <div className="w-5 h-5 rounded-lg bg-[#0866F5] flex items-center justify-center text-white">
                            <ArrowRight className="w-3 h-3" />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Laptop Base / Keyboard Deck */}
                <div className="relative w-full h-4 sm:h-5 bg-gradient-to-b from-slate-200 via-slate-300 to-slate-400 rounded-b-xl sm:rounded-b-2xl shadow-lg border-t border-slate-300 flex items-center justify-center">
                  {/* Display Open Notch */}
                  <div className="w-14 sm:w-16 h-1 sm:h-1.5 bg-slate-400 rounded-b-md" />
                </div>
                {/* Laptop Underbody Shadow Foot */}
                <div className="w-[96%] mx-auto h-2 bg-gradient-to-r from-transparent via-slate-600/30 to-transparent blur-xs" />
              </div>

              {/* 3. Blue Books Stack & Plant Decorative Elements At Laptop Base */}
              <div className="relative -mt-2 sm:-mt-3 flex items-end justify-between px-2 sm:px-6 pointer-events-none">
                {/* Stack of Blue Hardcover Books (Left Base) */}
                <motion.div
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3, duration: 0.6 }}
                  className="relative flex flex-col items-start"
                >
                  {/* Book 1 (Top) */}
                  <div className="w-24 sm:w-28 h-4 bg-gradient-to-r from-[#0866F5] to-[#2563EB] rounded-xs shadow-md border-b border-blue-700 flex items-center px-2">
                    <span className="text-[7px] text-white/90 font-mono tracking-widest uppercase">
                      AskDoc RAG
                    </span>
                  </div>
                  {/* Book 2 (Middle) */}
                  <div className="w-28 sm:w-32 h-4.5 bg-gradient-to-r from-[#101D35] to-[#1e3258] rounded-xs -mt-1 shadow-md border-b border-slate-900 flex items-center px-2">
                    <span className="text-[7px] text-slate-200 font-mono tracking-wider">
                      AI Vol. 2
                    </span>
                  </div>
                  {/* Book 3 (Bottom) */}
                  <div className="w-32 sm:w-36 h-5 bg-gradient-to-r from-[#044bc4] to-[#0866F5] rounded-xs -mt-1 shadow-lg border-b border-blue-900 flex items-center justify-between px-2">
                    <span className="text-[7px] text-blue-100 font-mono tracking-wider">
                      Handbook
                    </span>
                    <div className="w-1.5 h-1.5 rounded-full bg-amber-300/80" />
                  </div>
                </motion.div>

                {/* Decorative Modern Potted Plant (Right Base) */}
                <motion.div
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.35, duration: 0.6 }}
                  className="relative flex flex-col items-center"
                >
                  {/* Green Foliage / Leaves (SVG) */}
                  <svg
                    className="w-16 h-16 sm:w-20 sm:h-20 text-emerald-500 filter drop-shadow-sm -mb-2"
                    viewBox="0 0 100 100"
                    fill="currentColor"
                  >
                    {/* Center Leaf */}
                    <path
                      d="M50 15 C45 35 48 55 50 65 C52 55 55 35 50 15 Z"
                      className="text-emerald-600"
                    />
                    {/* Left Leaves */}
                    <path
                      d="M50 60 C30 48 18 36 22 24 C36 28 45 45 50 60 Z"
                      className="text-emerald-500"
                    />
                    <path
                      d="M48 62 C25 60 12 55 16 45 C28 48 40 56 48 62 Z"
                      className="text-teal-600"
                    />
                    {/* Right Leaves */}
                    <path
                      d="M50 60 C70 48 82 36 78 24 C64 28 55 45 50 60 Z"
                      className="text-emerald-400"
                    />
                    <path
                      d="M52 62 C75 60 88 55 84 45 C72 48 60 56 52 62 Z"
                      className="text-emerald-600"
                    />
                  </svg>
                  {/* Ceramic Plant Pot */}
                  <div className="w-10 sm:w-12 h-10 bg-gradient-to-b from-white via-slate-100 to-slate-200 border border-slate-300 rounded-b-xl shadow-md flex items-center justify-center">
                    <div className="w-6 h-0.5 bg-slate-300 rounded-full" />
                  </div>
                </motion.div>
              </div>
            </div>
          </motion.div>
        </div>
      </main>

      {/* Bottom Decoration - Soft Blue Wave Design Spanning Full Width */}
      <div className="w-full relative pointer-events-none mt-auto">
        <svg
          className="w-full h-24 sm:h-32 lg:h-40 text-[#EAF2FF] preserve-3d"
          viewBox="0 0 1440 220"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          {/* Wave Layer 1 (Subtle darker blue back layer) */}
          <path
            opacity="0.5"
            d="M0 120C240 180 480 80 720 130C960 180 1200 110 1440 150V220H0V120Z"
            fill="#D6E7FF"
          />
          {/* Wave Layer 2 (Primary soft light blue #EAF2FF) */}
          <path
            d="M0 140C200 80 460 180 720 120C980 60 1220 160 1440 110V220H0V140Z"
            fill="#EAF2FF"
          />
        </svg>
      </div>
    </div>
  );
};
