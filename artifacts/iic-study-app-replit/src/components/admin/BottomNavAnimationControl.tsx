import React, { useState } from 'react';
import { Home, Calendar, MessageSquare, BookOpen, User, Sparkles, Save, Check } from 'lucide-react';
import type { BottomNavAnimStyle } from '../../types';
import {
  BOTTOM_NAV_ANIM_OPTIONS,
  BottomNavEffectLayer,
  getNavIconAnimClass,
} from '../BottomNavEffectLayer';

interface Props {
  activeStyle: BottomNavAnimStyle;
  lightColor: string;
  onChangeStyle: (style: BottomNavAnimStyle) => void;
  onChangeLightColor: (color: string) => void;
  onSave: () => void;
  isSaving?: boolean;
}

const PREVIEW_TABS = [
  { id: 'HOME', label: 'Home', Icon: Home, color: '#38bdf8' },
  { id: 'ROUTINE', label: 'Routine', Icon: Calendar, color: '#10b981' },
  { id: 'COMMUNITY', label: 'Community', Icon: MessageSquare, color: '#f43f5e' },
  { id: 'MCQ', label: 'MCQ', Icon: BookOpen, color: '#f59e0b' },
  { id: 'PROFILE', label: 'Profile', Icon: User, color: '#818cf8' },
];

const LIGHT_COLOR_PRESETS = [
  { label: 'Auto', value: '' },
  { label: 'Cyan', value: '#38bdf8' },
  { label: 'Blue', value: '#60a5fa' },
  { label: 'Violet', value: '#a855f7' },
  { label: 'Emerald', value: '#34d399' },
  { label: 'Gold', value: '#fbbf24' },
  { label: 'Pink', value: '#f472b6' },
  { label: 'Crimson', value: '#fb7185' },
];

export const BottomNavAnimationControl: React.FC<Props> = ({
  activeStyle,
  lightColor,
  onChangeStyle,
  onChangeLightColor,
  onSave,
  isSaving = false,
}) => {
  const [previewIdx, setPreviewIdx] = useState(0);
  const [switchSeq, setSwitchSeq] = useState(1);

  const currentTab = PREVIEW_TABS[previewIdx] || PREVIEW_TABS[0];
  const effectiveLight = (lightColor || '').trim() || currentTab.color;

  const handleSelectStyle = (style: BottomNavAnimStyle) => {
    onChangeStyle(style);
    setSwitchSeq((s) => s + 1);
  };

  return (
    <div className="mb-6 rounded-2xl border border-cyan-200 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 p-4 sm:p-5 text-white shadow-lg space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 text-slate-950 flex items-center justify-center shadow-md shrink-0">
            <Sparkles size={20} />
          </div>
          <div>
            <h4 className="text-sm font-black text-white">Bottom Navigation Active Animation (10 World-Class Styles)</h4>
            <p className="text-[11px] text-slate-300">
              10 ultra-premium styles me se koi ek active karein — tab switch karne par custom lighting effect chalega
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-black uppercase tracking-wider">
          {BOTTOM_NAV_ANIM_OPTIONS.find((o) => o.id === activeStyle)?.title || 'Active'}
        </span>
      </div>

      {/* Live Interactive Bottom Nav Preview (tap buttons to see lighting switch!) */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-bold text-cyan-300 uppercase tracking-wider px-1">
          <span>Live Preview (Buttons par tap karke lighting dekhein)</span>
          <span className="text-slate-400 normal-case font-semibold">Tap any tab →</span>
        </div>
        <div
          className="relative rounded-2xl overflow-hidden border border-white/10 shadow-inner"
          style={{ background: '#0e1428' }}
        >
          <div className="relative flex items-stretch h-[66px] w-full">
            <BottomNavEffectLayer
              styleMode={activeStyle}
              activeIndex={previewIdx}
              totalTabs={PREVIEW_TABS.length}
              lightColor={effectiveLight}
              switchSeq={switchSeq}
            />

            {PREVIEW_TABS.map((tab, idx) => {
              const isAct = idx === previewIdx;
              const { Icon } = tab;
              const btnColor = (lightColor || '').trim() || tab.color;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setPreviewIdx(idx);
                    setSwitchSeq((s) => s + 1);
                  }}
                  className="relative z-10 flex-1 flex flex-col items-center justify-center gap-1 pt-1.5 pb-1 bg-transparent border-0 outline-none cursor-pointer active:scale-95 transition-transform"
                >
                  <div
                    key={isAct ? `icon-${tab.id}-${switchSeq}` : `idle-${tab.id}`}
                    className={`relative flex items-center justify-center transition-all duration-300 ${
                      isAct ? getNavIconAnimClass(activeStyle) : 'opacity-65'
                    }`}
                  >
                    {isAct && (
                      <span
                        key={`halo-${switchSeq}`}
                        className="nav-switch-burst absolute inset-0 -m-2 rounded-full pointer-events-none"
                        style={{
                          background: `radial-gradient(circle, ${btnColor}88 0%, transparent 70%)`,
                        }}
                      />
                    )}
                    <Icon
                      size={21}
                      strokeWidth={isAct ? 2.5 : 2}
                      style={{
                        color: isAct ? btnColor : 'rgba(255,255,255,0.65)',
                        filter: isAct ? `drop-shadow(0 0 8px ${btnColor}aa)` : 'none',
                      }}
                    />
                  </div>
                  <span
                    className={`text-[10.5px] leading-none tracking-wide transition-all duration-300 ${
                      isAct ? 'font-bold opacity-100' : 'font-medium opacity-65'
                    }`}
                    style={{
                      color: isAct ? '#ffffff' : 'rgba(255,255,255,0.65)',
                      textShadow: isAct ? `0 0 10px ${btnColor}88` : 'none',
                    }}
                  >
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* 10 Selectable Ultra-Premium Style Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
        {BOTTOM_NAV_ANIM_OPTIONS.map((opt) => {
          const selected = activeStyle === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectStyle(opt.id)}
              className={`text-left p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 cursor-pointer relative overflow-hidden ${
                selected
                  ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_18px_rgba(34,211,238,0.25)]'
                  : 'bg-white/5 border-white/10 hover:border-white/25 hover:bg-white/10'
              }`}
            >
              <div
                className="absolute top-0 inset-x-0 h-[2px] opacity-80"
                style={{
                  background: `linear-gradient(90deg, transparent, ${opt.previewTint}, transparent)`,
                }}
              />
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-black text-white leading-snug">{opt.title}</span>
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                    selected
                      ? 'bg-cyan-400 border-cyan-300 text-slate-950'
                      : 'bg-white/5 border-white/25 text-transparent'
                  }`}
                >
                  <Check size={12} strokeWidth={3} />
                </span>
              </div>
              <p className="text-[10px] text-slate-300 leading-relaxed">{opt.desc}</p>
              <span
                className={`self-start text-[9px] font-black uppercase px-2 py-0.5 rounded-md ${
                  selected
                    ? 'bg-cyan-400/25 text-cyan-200 border border-cyan-400/40'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {selected ? 'Active' : opt.badge}
              </span>
            </button>
          );
        })}
      </div>

      {/* Switch Lighting Color Picker + Save */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/10">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-300 mr-1">
            Switch Light:
          </span>
          {LIGHT_COLOR_PRESETS.map((preset) => {
            const isSel = (lightColor || '') === preset.value;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  onChangeLightColor(preset.value);
                  setSwitchSeq((s) => s + 1);
                }}
                className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all flex items-center gap-1 cursor-pointer ${
                  isSel
                    ? 'bg-white text-slate-900 border-white shadow-sm'
                    : 'bg-white/5 text-slate-200 border-white/15 hover:bg-white/15'
                }`}
              >
                {preset.value && (
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ background: preset.value, boxShadow: `0 0 6px ${preset.value}` }}
                  />
                )}
                {preset.label}
              </button>
            );
          })}
          <input
            type="color"
            value={(lightColor || '').trim() || '#38bdf8'}
            onChange={(e) => {
              onChangeLightColor(e.target.value);
              setSwitchSeq((s) => s + 1);
            }}
            className="w-7 h-7 rounded-lg cursor-pointer border border-white/20 bg-transparent"
            title="Custom Switch Lighting Color"
          />
        </div>

        <button
          type="button"
          onClick={onSave}
          disabled={isSaving}
          className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 text-xs font-black hover:opacity-95 transition-opacity shadow-md flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
        >
          <Save size={14} />
          {isSaving ? 'Saving...' : 'Save Nav Animation'}
        </button>
      </div>
    </div>
  );
};
