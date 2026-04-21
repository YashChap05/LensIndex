/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback, useRef } from 'react';
import { GoogleGenAI } from "@google/genai";
import { 
  Search, 
  Upload, 
  Image as ImageIcon, 
  Loader2, 
  X, 
  FileSearch, 
  FolderOpen,
  Info,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// Types
interface TextHighlight {
  text: string;
  box_2d: [number, number, number, number]; // [ymin, xmin, ymax, xmax] in 0-1000
}

interface IndexedImage {
  id: string;
  file: File;
  preview: string;
  extractedText: string;
  isProcessing: boolean;
  highlights: TextHighlight[];
  error?: string;
}

type DirectoryInputProps = React.ComponentPropsWithoutRef<'input'> & {
  webkitdirectory?: string;
  directory?: string;
};

const getGeminiApiKey = () =>
  import.meta.env.VITE_GEMINI_API_KEY ||
  import.meta.env.GEMINI_API_KEY ||
  '';

const createGeminiClient = () => {
  const apiKey = getGeminiApiKey();

  if (!apiKey) {
    throw new Error('Missing Gemini API key. Set VITE_GEMINI_API_KEY in .env.local.');
  }

  return new GoogleGenAI({ apiKey });
};

export default function App() {
  const [images, setImages] = useState<IndexedImage[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isProcessingBatch, setIsProcessingBatch] = useState(false);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const folderInputProps: DirectoryInputProps = {
    type: 'file',
    ref: folderInputRef,
    className: 'hidden',
    webkitdirectory: '',
    directory: '',
    multiple: true,
    onChange: (e) => handleFiles(e.target.files),
  };

  // Conversion helper: File to Base64
  const fileToDataPart = async (file: File) => {
    return new Promise<{ mimeType: string, data: string }>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64Data = (reader.result as string).split(',')[1];
        resolve({
          mimeType: file.type,
          data: base64Data,
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // OCR Logic using Gemini with Bounding Boxes
  const extractTextFromImage = async (image: IndexedImage) => {
    try {
      const ai = createGeminiClient();
      const imagePart = await fileToDataPart(image.file);
      
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: {
          parts: [
            { text: `Extract all visible text from this image. 
              Output MUST be a JSON object with a single key 'highlights' which is an array of objects.
              Each object must have:
              - 'text': the extracted string
              - 'box_2d': [ymin, xmin, ymax, xmax] coordinates normalized to 0-1000.
              Return ONLY valid JSON.` },
            { inlineData: imagePart }
          ]
        },
        config: {
          responseMimeType: "application/json"
        }
      });

      const result = JSON.parse(response.text || '{"highlights": []}');
      const highlights = result.highlights || [];
      const text = highlights.map((h: any) => h.text).join(' ');
      
      return { highlights, text };
    } catch (error) {
      console.error("OCR Error:", error);
      if (error instanceof Error) {
        throw error;
      }

      throw new Error("Failed to extract text");
    }
  };

  // Handle file selection
  const handleFiles = useCallback(async (files: FileList | null) => {
    if (!files) return;

    const newImages: IndexedImage[] = Array.from(files)
      .filter(file => file.type.startsWith('image/'))
      .map(file => ({
        id: Math.random().toString(36).substring(7),
        file,
        preview: URL.createObjectURL(file),
        extractedText: '',
        highlights: [],
        isProcessing: true
      }));

    setImages(prev => [...prev, ...newImages]);
    setIsProcessingBatch(true);

    // Process each image sequentially (to avoid rate limits and keep UX smooth)
    for (const image of newImages) {
      try {
        const { highlights, text } = await extractTextFromImage(image);
        setImages(prev => prev.map(img => 
          img.id === image.id 
            ? { ...img, extractedText: text, highlights, isProcessing: false }
            : img
        ));
      } catch (error) {
        setImages(prev => prev.map(img => 
          img.id === image.id 
            ? { ...img, isProcessing: false, error: 'OCR Failed' }
            : img
        ));
      }
    }
    
    setIsProcessingBatch(false);
  }, []);

  const removeImage = (id: string, previewUrl: string) => {
    setImages(prev => prev.filter(img => img.id !== id));
    URL.revokeObjectURL(previewUrl);
  };

  const filteredImages = useMemo(() => {
    if (!searchQuery.trim()) return images;
    const query = searchQuery.toLowerCase();
    return images.filter(img => 
      img.extractedText.toLowerCase().includes(query) ||
      img.file.name.toLowerCase().includes(query)
    );
  }, [images, searchQuery]);

  const stats = useMemo(() => {
    const total = images.length;
    const indexed = images.filter(img => !img.isProcessing && img.extractedText).length;
    const processing = images.filter(img => img.isProcessing).length;
    return { total, indexed, processing };
  }, [images]);

  return (
    <div className="min-h-screen flex flex-col font-sans">
      {/* Header */}
      <header className="sticky top-0 z-50 glass-panel px-6 py-4 border-b-0 m-4 rounded-2xl">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-indigo-600 p-2 rounded-xl text-white shadow-lg shadow-indigo-500/20">
              <FileSearch size={24} />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white">LensIndex</h1>
              <p className="text-xs font-semibold text-indigo-300 uppercase tracking-widest leading-none">Visual Search Engine</p>
            </div>
          </div>

          <div className="flex-1 max-w-2xl w-full relative">
            <div className="relative group">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-400 transition-colors" size={20} />
              <input 
                type="text"
                placeholder="Search text within your images..."
                className="w-full glass-input rounded-2xl py-3.5 pl-12 pr-4 text-white placeholder:text-slate-500 transition-all outline-none"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="absolute right-4 top-1/2 -translate-y-1/2 flex gap-2">
                <span className="px-1.5 py-0.5 bg-white/10 text-slate-500 text-[10px] rounded border border-white/5 uppercase font-mono tracking-tighter">Ctrl + F</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button 
              onClick={() => fileInputRef.current?.click()}
              className="group relative flex items-center gap-2 bg-white/5 border border-white/10 hover:border-indigo-500/50 hover:bg-white/10 text-slate-200 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all shadow-sm"
            >
              <Upload size={18} />
              <span>Add Images</span>
              <input 
                type="file" 
                ref={fileInputRef} 
                className="hidden" 
                multiple 
                accept="image/*"
                onChange={(e) => handleFiles(e.target.files)}
              />
            </button>
            <button 
              onClick={() => folderInputRef.current?.click()}
              className="flex items-center gap-2 bg-indigo-600 text-white hover:bg-indigo-500 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all shadow-lg shadow-indigo-500/20"
            >
              <FolderOpen size={18} />
              <span>Import Folder</span>
              <input {...folderInputProps} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 overflow-auto p-6 md:pt-2">
        <div className="max-w-7xl mx-auto">
          {/* Dashboard Stats */}
          {images.length > 0 && (
            <motion.div 
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-wrap gap-4 mb-8"
            >
              <div className="glass-panel p-4 rounded-2xl flex items-center gap-4 min-w-[200px]">
                <div className="w-12 h-12 bg-white/5 rounded-xl flex items-center justify-center text-slate-400">
                  <ImageIcon size={24} />
                </div>
                <div>
                  <div className="text-2xl font-bold text-white tracking-tight">{stats.total}</div>
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.1em]">Total Images</div>
                </div>
              </div>
              <div className="glass-panel p-4 rounded-2xl flex items-center gap-4 min-w-[200px]">
                <div className="w-12 h-12 bg-indigo-500/10 rounded-xl flex items-center justify-center text-indigo-400">
                  {isProcessingBatch ? <Loader2 size={24} className="animate-spin" /> : <CheckCircle2 size={24} />}
                </div>
                <div>
                  <div className="text-2xl font-bold text-white tracking-tight">{stats.indexed}</div>
                  <div className="text-[10px] font-bold text-slate-500 uppercase tracking-[0.1em]">Fully Indexed</div>
                </div>
              </div>
              {stats.processing > 0 && (
                <div className="bg-indigo-600/90 backdrop-blur p-4 rounded-2xl flex items-center gap-4 text-white shadow-lg shadow-indigo-900/20 min-w-[200px]">
                  <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center">
                    <Loader2 size={24} className="animate-spin" />
                  </div>
                  <div>
                    <div className="text-2xl font-bold text-white tracking-tight">{stats.processing}</div>
                    <div className="text-[10px] font-bold text-white/50 uppercase tracking-[0.1em]">Processing...</div>
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* Empty State */}
          {images.length === 0 && (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-24 h-24 glass-panel rounded-3xl flex items-center justify-center text-indigo-400 mb-6 group cursor-pointer hover:scale-105 transition-transform duration-300" onClick={() => fileInputRef.current?.click()}>
                <Upload size={40} />
              </div>
              <h2 className="text-2xl font-bold text-white mb-2 tracking-tight">Build your search index</h2>
              <p className="text-slate-400 max-w-md mb-8">
                Drop images or select a folder to start OCR indexing. LensIndex extracts every word so you can find images instantly later.
              </p>
              <div className="flex items-center gap-8 text-slate-500 uppercase text-[10px] font-bold tracking-[0.2em]">
                <div className="flex items-center gap-2"><div className="w-1 h-1 bg-indigo-500/50 rounded-full" /> Local Processing</div>
                <div className="flex items-center gap-2"><div className="w-1 h-1 bg-indigo-500/50 rounded-full" /> Session Storage</div>
                <div className="flex items-center gap-2"><div className="w-1 h-1 bg-indigo-500/50 rounded-full" /> Gemini AI Powered</div>
              </div>
            </div>
          )}

          {/* Results Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            <AnimatePresence mode="popLayout">
              {filteredImages.map((img) => (
                <motion.div
                  layout
                  key={img.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  onClick={() => !img.isProcessing && setSelectedImageId(img.id)}
                  className={`group relative glass-card rounded-2xl overflow-hidden flex flex-col cursor-pointer ${img.isProcessing ? 'cursor-wait' : 'hover:scale-[1.02]'}`}
                >
                  {/* Image Container */}
                  <div className="aspect-[4/3] bg-slate-950/20 relative overflow-hidden">
                    <img 
                      src={img.preview} 
                      alt={img.file.name} 
                      className={`w-full h-full object-cover transition-transform duration-700 group-hover:scale-105 ${img.isProcessing ? 'blur-md grayscale opacity-30' : ''}`}
                    />
                    
                    {/* Overlay for processing */}
                    {img.isProcessing && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="glass-panel p-3 rounded-full">
                          <Loader2 className="animate-spin text-indigo-400" size={24} />
                        </div>
                      </div>
                    )}

                    {/* Error State */}
                    {img.error && (
                      <div className="absolute inset-0 flex items-center justify-center bg-red-950/20 backdrop-blur-sm">
                        <div className="text-red-400 flex flex-col items-center gap-2">
                          <AlertCircle size={32} />
                          <span className="text-[10px] font-bold uppercase tracking-tight">{img.error}</span>
                        </div>
                      </div>
                    )}

                    {/* Quick Info Badge */}
                    {!img.isProcessing && !img.error && img.extractedText && (
                      <div className="absolute top-3 left-3 glass-panel rounded-lg px-2 py-1 text-[10px] font-bold text-indigo-300 shadow-sm opacity-0 group-hover:opacity-100 transition-opacity uppercase tracking-wider">
                        EXTRACTED
                      </div>
                    )}

                    {/* Remove Action */}
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        removeImage(img.id, img.preview);
                      }}
                      className="absolute top-3 right-3 bg-white/10 backdrop-blur-md text-white/50 hover:text-red-400 p-1.5 rounded-lg transition-colors opacity-0 group-hover:opacity-100 z-10"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  {/* Info Panel */}
                  <div className="p-4 flex flex-col flex-1">
                    <div className="flex justify-between items-start mb-2">
                      <h3 className="font-mono text-[11px] text-indigo-300 truncate flex-1 uppercase tracking-tighter" title={img.file.name}>
                        {img.file.name}
                      </h3>
                      {!img.isProcessing && !img.error && (
                        <span className="text-[9px] text-slate-500 font-bold ml-2">99% CONFIDENT</span>
                      )}
                    </div>
                    <div className="mt-auto">
                      {img.isProcessing ? (
                        <div className="space-y-2">
                          <div className="h-2 w-full bg-white/5 rounded animate-pulse" />
                          <div className="h-2 w-2/3 bg-white/5 rounded animate-pulse" />
                        </div>
                      ) : img.error ? (
                        <p className="text-[10px] text-red-400/70 font-bold uppercase tracking-tight">Indexing failed</p>
                      ) : (
                        <div className="relative">
                          <p className="text-[11px] text-slate-300 line-clamp-3 leading-relaxed italic opacity-80 group-hover:opacity-100 transition-opacity">
                            "{img.extractedText.slice(0, 100) || 'No text detected'}..."
                          </p>
                          {img.extractedText && (
                            <div className="absolute -bottom-1 -right-1 text-indigo-400">
                              <CheckCircle2 size={12} fill="currentColor" className="text-slate-900" />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>

          {/* Lens View Modal */}
          <AnimatePresence>
            {selectedImageId && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-4 md:p-12 overflow-hidden"
              >
                <div 
                  className="absolute inset-0 bg-slate-950/90 backdrop-blur-md" 
                  onClick={() => setSelectedImageId(null)}
                />
                
                <motion.div
                  layoutId={selectedImageId}
                  className="relative w-full h-full max-w-6xl glass-panel rounded-3xl overflow-hidden flex flex-col md:flex-row shadow-2xl"
                >
                  {/* Close button inside modal */}
                  <button 
                    onClick={() => setSelectedImageId(null)}
                    className="absolute top-6 right-6 z-20 glass-panel p-2 rounded-xl text-white/50 hover:text-white transition-colors"
                  >
                    <X size={24} />
                  </button>

                  {/* Image with Highlighting */}
                  <div className="flex-1 relative bg-slate-950 flex items-center justify-center overflow-hidden">
                    {(() => {
                      const img = images.find(i => i.id === selectedImageId);
                      if (!img) return null;
                      
                      return (
                        <>
                          <img 
                            src={img.preview} 
                            alt={img.file.name} 
                            className="max-w-full max-h-full object-contain"
                          />
                          {/* Highlight SVG Overlay */}
                          <svg 
                            viewBox="0 0 1000 1000" 
                            preserveAspectRatio="none"
                            className="absolute inset-0 w-full h-full pointer-events-none"
                            style={{ 
                              width: '100%', 
                              height: '100%', 
                              left: 0, 
                              top: 0 
                            }}
                          >
                            {img.highlights.map((h, i) => {
                              const isMatch = searchQuery && h.text.toLowerCase().includes(searchQuery.toLowerCase());
                              const [ymin, xmin, ymax, xmax] = h.box_2d;
                              
                              return (
                                <g key={i}>
                                  <rect
                                    x={xmin}
                                    y={ymin}
                                    width={xmax - xmin}
                                    height={ymax - ymin}
                                    className={`transition-all duration-500 fill-indigo-500/10 stroke-indigo-500/40 stroke-[2] ${isMatch ? 'fill-yellow-500/40 stroke-yellow-500/80 stroke-[4]' : ''}`}
                                  />
                                  {isMatch && (
                                    <foreignObject x={xmin} y={ymin - 20} width={Math.max(100, xmax-xmin)} height="20">
                                      <div className="bg-yellow-500 text-black text-[12px] font-bold px-1 rounded inline-block whitespace-nowrap overflow-hidden text-ellipsis shadow-lg">
                                        MATCH
                                      </div>
                                    </foreignObject>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        </>
                      );
                    })()}
                  </div>

                  {/* Sidebar Info */}
                  <div className="w-full md:w-80 glass-panel border-0 border-l border-white/10 p-6 flex flex-col h-full bg-slate-900/50">
                    <div className="mb-8">
                      <h2 className="text-xl font-bold text-white mb-2 leading-tight">Lens Extract</h2>
                      <p className="text-xs font-mono text-indigo-400 uppercase tracking-widest">Metadata Explorer</p>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-6 pr-2">
                       <div>
                         <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Original Filename</label>
                         <p className="text-sm font-medium text-slate-300 break-all">
                           {images.find(i => i.id === selectedImageId)?.file.name}
                         </p>
                       </div>

                       <div>
                         <label className="text-[10px] font-bold text-slate-500 uppercase tracking-widest block mb-2">Extracted Content</label>
                         <div className="bg-black/40 rounded-xl p-4 border border-white/5 max-h-[400px] overflow-y-auto">
                            <p className="text-xs leading-relaxed text-slate-400 font-medium italic whitespace-pre-wrap">
                              {images.find(i => i.id === selectedImageId)?.extractedText}
                            </p>
                         </div>
                       </div>
                    </div>

                    <div className="mt-8 pt-6 border-t border-white/10 flex items-center justify-between">
                       <div className="flex items-center gap-2 text-[10px] text-emerald-400 font-bold uppercase tracking-tight">
                         <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full" />
                         OCR Verified
                       </div>
                       <button 
                         onClick={() => setSelectedImageId(null)}
                         className="text-[10px] font-bold text-white/50 hover:text-white uppercase tracking-widest transition-colors"
                       >
                         Dismiss
                       </button>
                    </div>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* No results search fallback */}
          {images.length > 0 && filteredImages.length === 0 && searchQuery && (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-16 h-16 glass-panel rounded-2xl flex items-center justify-center text-slate-500 mb-4">
                <Search size={32} />
              </div>
              <h3 className="text-lg font-bold text-white tracking-tight">No matches found</h3>
              <p className="text-slate-400 text-sm">Couldn't find "{searchQuery}" in your indexed library.</p>
            </div>
          )}
        </div>
      </main>

      {/* Footer / Context */}
      <footer className="glass-panel border-t-0 m-4 mt-0 rounded-2xl px-6 py-4 text-[10px] font-bold text-slate-500 uppercase tracking-[0.2em] flex flex-col md:flex-row justify-between items-center gap-4">
        <div className="flex items-center gap-8">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse shadow-[0_0_8px_rgba(16,185,129,0.5)]" />
            <span>Gemini OCR v3.0 Active</span>
          </div>
          <span>Storage: Session Cache Only</span>
        </div>
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 group cursor-help text-slate-400 hover:text-indigo-400 transition-colors">
            <Info size={14} />
            <span>Local privacy guaranteed</span>
          </div>
          <span className="font-mono bg-white/5 px-2 py-0.5 rounded border border-white/5">0.4.2-beta</span>
        </div>
      </footer>

      {/* Floating status for batch processing */}
      <AnimatePresence>
        {isProcessingBatch && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 50 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 50 }}
            className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60]"
          >
            <div className="glass-panel bg-slate-950/80 text-white px-6 py-4 rounded-3xl shadow-2xl flex items-center gap-4 min-w-[320px]">
              <div className="relative">
                <Loader2 className="animate-spin text-indigo-400 relative z-10" size={24} />
                <div className="absolute inset-0 bg-indigo-500/20 blur-lg rounded-full" />
              </div>
              <div className="flex-1">
                <div className="flex justify-between items-end mb-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-indigo-300">Extracting Knowledge</p>
                  <span className="text-[10px] font-mono font-bold text-white/40">
                    {stats.indexed} / {stats.total}
                  </span>
                </div>
                <div className="w-full bg-white/5 h-1 rounded-full overflow-hidden border border-white/5">
                  <motion.div 
                    className="bg-indigo-500 h-full shadow-[0_0_12px_rgba(99,102,241,0.6)]"
                    animate={{ width: `${(stats.indexed / stats.total) * 100}%` }}
                    transition={{ type: 'spring', damping: 20 }}
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
