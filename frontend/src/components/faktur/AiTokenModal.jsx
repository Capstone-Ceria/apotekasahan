import React, { useState } from 'react';
import { KeyRound, Eye, EyeOff, X } from 'lucide-react';

export function AiTokenModal({
  isOpen,
  onClose,
  aiConfig,
  onChangeConfig,
  onSubmit,
}) {
  const [showApiKey, setShowApiKey] = useState(false);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-2xl max-w-md w-full p-5 shadow-xl border border-slate-200 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">Token AI Pembaca Dokumen</h3>
              <p className="text-[11px] text-slate-500">Opsional, hanya tersimpan sampai tab ditutup atau logout</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Penyedia Layanan AI
            </label>
            <select
              value={aiConfig.provider}
              onChange={(e) =>
                onChangeConfig({
                  ...aiConfig,
                  provider: e.target.value,
                  model: e.target.value === 'openai' ? 'gpt-4o-mini' : 'gemini-2.5-flash',
                })
              }
              className="w-full text-xs h-10 px-3 rounded-xl border border-slate-200 bg-white font-semibold"
            >
              <option value="gemini">Google Gemini (Disarankan untuk Vision)</option>
              <option value="openai">OpenAI GPT (gpt-4o / gpt-4o-mini)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Model
            </label>
            <input
              type="text"
              value={aiConfig.model}
              onChange={(e) => onChangeConfig({ ...aiConfig, model: e.target.value })}
              placeholder="gemini-2.5-flash"
              className="w-full text-xs h-10 px-3 rounded-xl border border-slate-200 font-mono"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              API Key / Token AI
            </label>
            <div className="relative">
              <input
                type={showApiKey ? 'text' : 'password'}
                value={aiConfig.apiKey}
                onChange={(e) => onChangeConfig({ ...aiConfig, apiKey: e.target.value })}
                placeholder="Tempel API key Gemini atau OpenAI di sini..."
                className="w-full text-xs h-10 pl-3 pr-10 rounded-xl border border-slate-200 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              Kosongkan token jika hanya ingin memakai parser CSV/Excel/Word lokal.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-outline h-10 px-4"
            >
              Batal
            </button>
            <button type="submit" className="btn-primary h-10 px-4">
              Simpan Token
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
