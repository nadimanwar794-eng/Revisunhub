import React, { useState } from 'react';
import { Home, Calendar, MessageSquare, BookOpen, User, Sparkles, Save, Check } from 'lucide-react';
import type { BottomNavAnimStyle } from '../../types';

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
];

const STYLE_OPTIONS: {
  id: BottomNavAnimStyle;
  title: string;
  badge: string;
  desc: string;
}[] = [
  {
    id: 'PILL_GLOW',
    title: '1. Sliding Glow Pill + Bounce',
    badge: 'Recommended',
    desc: 'Active tab par glowing translucent capsule slide hota hai + switch par diagonal light sweep.',
  },
  {
    id: 'TOP_SPOTLIGHT',
    title: '2. Top Neon Laser + Spotlight',
    badge: 'Minimal & Crisp',
    desc: 'Top edge par neon laser bar slide hoti hai + upar se neeche spotlight light beam girti hai.',
  },
  {
    id: 'FLOATING_POP',
    title: '3. Floating Pop-Up + Aura Ring',
    badge: '3D Spring Lift',
    desc: 'Active icon spring bounce se upar uthta hai + switch karne par radial neon aura burst hoti hai.',
  },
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
            <h4 className="text-sm font-black text-white">Bottom Navigation Active Animation</h4>
            <p className="text-[11px] text-slate-300">
              3 styles me se koi ek active karein — tab switch karne par lighting effect chalega
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-black uppercase tracking-wider">
          {STYLE_OPTIONS.find((o) => o.id === activeStyle)?.title.split(':')[0] || 'Active'}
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
          <div className="relative flex items-stretch h-[64px] w-full">
            {/* Sliding Indicator + Lighting Track */}
            <div
              className="pointer-events-none absolute inset-y-0 z-0 flex items-center justify-center"
              style={{
                left: `${(previewIdx / PREVIEW_TABS.length) * 100}%`,
                width: `${100 / PREVIEW_TABS.length}%`,
                transition: 'left 360ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {activeStyle === 'PILL_GLOW' && (
                <div
                  className="relative mx-1 w-[calc(100%-8px)] h-[52px] rounded-2xl overflow-hidden"
                  style={{
                    background: `linear-gradient(135deg, ${effectiveLight}38, ${effectiveLight}16)`,
                    border: `1.5px solid ${effectiveLight}95`,
                    boxShadow: `0 0 18px ${effectiveLight}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
                  }}
                >
                  <div
                    key={`pill-sweep-${switchSeq}`}
                    className="nav-switch-light-sweep absolute inset-y-0 w-1/2 pointer-events-none"
                    style={{
                      background: `linear-gradient(90deg, transparent, rgba(255,255,255,0.7), ${effectiveLight}aa, transparent)`,
                    }}
                  />
                </div>
              )}

              {activeStyle === 'TOP_SPOTLIGHT' && (
                <div className="relative w-full h-full flex flex-col items-center">
                  <div
                    key={`laser-${switchSeq}`}
                    className="nav-laser-flash w-[64%] h-[3.5px] rounded-b-full"
                    style={{
                      background: effectiveLight,
                      boxShadow: `0 2px 14px 3px ${effectiveLight}, 0 0 22px ${effectiveLight}`,
                    }}
                  />
                  <div
                    className="w-[82%] flex-1 rounded-b-xl pointer-events-none"
                    style={{
                      background: `linear-gradient(180deg, ${effectiveLight}48 0%, ${effectiveLight}14 58%, transparent 100%)`,
                    }}
                  />
                  <div
                    key={`spot-burst-${switchSeq}`}
                    className="nav-switch-burst absolute top-2 w-11 h-11 rounded-full pointer-events-none"
                    style={{
                      background: `radial-gradient(circle, ${effectiveLight}90 0%, transparent 72%)`,
                    }}
                  />
                </div>
              )}

              {activeStyle === 'FLOATING_POP' && (
                <div className="relative w-full h-full flex items-center justify-center">
                  <div
                    className="w-12 h-12 rounded-full blur-[7px] opacity-65 -translate-y-1.5"
                    style={{
                      background: `radial-gradient(circle, ${effectiveLight} 0%, transparent 72%)`,
                    }}
                  />
                  <div
                    key={`float-burst-${switchSeq}`}
                    className="nav-switch-burst absolute -translate-y-1.5 w-11 h-11 rounded-full pointer-events-none"
                    style={{
                      border: `2px solid ${effectiveLight}`,
                      boxShadow: `0 0 16px ${effectiveLight}`,
                    }}
                  />
                  <div
                    className="absolute bottom-1 w-5 h-[3px] rounded-full"
                    style={{
                      background: effectiveLight,
                      boxShadow: `0 0 10px ${effectiveLight}`,
                    }}
                  />
                </div>
              )}
            </div>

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
                      isAct
                        ? activeStyle === 'FLOATING_POP'
                          ? 'nav-icon-float'
                          : 'nav-icon-spring'
                        : 'opacity-65'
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

      {/* 3 Selectable Style Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {STYLE_OPTIONS.map((opt) => {
          const selected = activeStyle === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => handleSelectStyle(opt.id)}
              className={`text-left p-3 rounded-xl border transition-all flex flex-col justify-between gap-2 cursor-pointer ${
                selected
                  ? 'bg-cyan-500/15 border-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.22)]'
                  : 'bg-white/5 border-white/10 hover:border-white/25 hover:bg-white/10'
              }`}
            >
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
