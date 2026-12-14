import React from 'react';
import type { BottomNavAnimStyle } from '../types';

export interface BottomNavStyleMeta {
  id: BottomNavAnimStyle;
  title: string;
  badge: string;
  desc: string;
  previewTint: string;
}

export const BOTTOM_NAV_ANIM_OPTIONS: BottomNavStyleMeta[] = [
  {
    id: 'PILL_GLOW',
    title: '1. Sliding Glow Pill',
    badge: 'Signature',
    desc: 'Frosted glowing capsule slides smoothly + diagonal white-neon light sweep on switch.',
    previewTint: '#38bdf8',
  },
  {
    id: 'TOP_SPOTLIGHT',
    title: '2. Top Neon Laser + Spotlight',
    badge: 'Minimal & Crisp',
    desc: 'Razor-sharp neon laser bar on top edge + volumetric spotlight beam pouring down.',
    previewTint: '#60a5fa',
  },
  {
    id: 'FLOATING_POP',
    title: '3. Floating 3D Pop + Aura',
    badge: '3D Spring Lift',
    desc: 'Active icon levitates with spring overshoot, halo orb glow & pulsing neon ring burst.',
    previewTint: '#a855f7',
  },
  {
    id: 'LIQUID_GLASS_BUBBLE',
    title: '4. Liquid Glass Droplet',
    badge: 'iOS 26 Flagship',
    desc: 'Refractive crystal glass bubble with specular top rim + fluid elastic morph on switch.',
    previewTint: '#22d3ee',
  },
  {
    id: 'CYBER_PULSE_ORBIT',
    title: '5. Cyber Orbit Ring + HUD',
    badge: 'Futuristic Neon',
    desc: 'Rotating conic-gradient plasma ring around icon + cyberpunk corner brackets + flash.',
    previewTint: '#06b6d4',
  },
  {
    id: 'AURORA_WAVE_BAR',
    title: '6. Aurora Borealis Ribbon',
    badge: 'Iridescent Glow',
    desc: 'Flowing multi-hue aurora borealis wave glow + silky prismatic light sweep across tab.',
    previewTint: '#34d399',
  },
  {
    id: 'DIAMOND_CROWN_BEAM',
    title: '7. Royal Diamond Crown Beam',
    badge: 'VIP Luxury',
    desc: 'Faceted glowing diamond crest at top + luxury crystalline prism rays + star glint.',
    previewTint: '#fbbf24',
  },
  {
    id: 'MAGNETIC_DOCK_TILT',
    title: '8. Magnetic Dock + Sonar',
    badge: 'Kinetic Pop',
    desc: 'Magnetic dock levitation + dual concentric sonar shockwave lighting rings on tap.',
    previewTint: '#f472b6',
  },
  {
    id: 'CYBER_UNDERGLOW_FLAME',
    title: '9. Supercar Underglow',
    badge: 'High Energy',
    desc: 'Intense bottom-chassis neon light strip + upward volumetric bloom + rising spark glow.',
    previewTint: '#fb7185',
  },
  {
    id: 'MORPH_NOTCH_CURVE',
    title: '10. Convex Halo Cradle',
    badge: '3D Sculpted',
    desc: 'Sculpted floating 3D cradle with warm top rim-light + expanding horizon light flare.',
    previewTint: '#818cf8',
  },
];

export function getNavIconAnimClass(style: BottomNavAnimStyle | string | undefined): string {
  switch (style) {
    case 'FLOATING_POP':
    case 'MAGNETIC_DOCK_TILT':
      return 'nav-icon-float';
    case 'LIQUID_GLASS_BUBBLE':
    case 'MORPH_NOTCH_CURVE':
      return 'nav-icon-elastic';
    case 'CYBER_PULSE_ORBIT':
    case 'DIAMOND_CROWN_BEAM':
      return 'nav-icon-tilt-pop';
    default:
      return 'nav-icon-spring';
  }
}

interface EffectLayerProps {
  styleMode: BottomNavAnimStyle | string | undefined;
  activeIndex: number;
  totalTabs: number;
  lightColor: string;
  switchSeq: number;
}

export const BottomNavEffectLayer: React.FC<EffectLayerProps> = ({
  styleMode,
  activeIndex,
  totalTabs,
  lightColor,
  switchSeq,
}) => {
  if (activeIndex < 0 || totalTabs <= 0) return null;
  const mode: BottomNavAnimStyle = (styleMode as BottomNavAnimStyle) || 'PILL_GLOW';
  const showSwitchAnim = switchSeq > 0;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 z-0 flex items-center justify-center"
      style={{
        left: `${(activeIndex / totalTabs) * 100}%`,
        width: `${100 / totalTabs}%`,
        transition: 'left 360ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      {/* 1. Sliding Glow Pill + Light Sweep */}
      {mode === 'PILL_GLOW' && (
        <div
          className="relative mx-1 w-[calc(100%-8px)] h-[52px] rounded-2xl overflow-hidden"
          style={{
            background: `linear-gradient(135deg, ${lightColor}38, ${lightColor}16)`,
            border: `1.5px solid ${lightColor}95`,
            boxShadow: `0 0 18px ${lightColor}55, inset 0 1px 0 rgba(255,255,255,0.28)`,
          }}
        >
          {showSwitchAnim && (
            <div
              key={`pill-sweep-${switchSeq}`}
              className="nav-switch-light-sweep absolute inset-y-0 w-1/2 pointer-events-none"
              style={{
                background: `linear-gradient(90deg, transparent, rgba(255,255,255,0.75), ${lightColor}aa, transparent)`,
              }}
            />
          )}
        </div>
      )}

      {/* 2. Top Neon Laser + Spotlight */}
      {mode === 'TOP_SPOTLIGHT' && (
        <div className="relative w-full h-full flex flex-col items-center">
          <div
            key={`laser-${switchSeq}`}
            className={`${showSwitchAnim ? 'nav-laser-flash' : ''} w-[64%] h-[3.5px] rounded-b-full`}
            style={{
              background: lightColor,
              boxShadow: `0 2px 14px 3px ${lightColor}, 0 0 22px ${lightColor}`,
            }}
          />
          <div
            className="w-[84%] flex-1 rounded-b-xl pointer-events-none"
            style={{
              background: `linear-gradient(180deg, ${lightColor}4a 0%, ${lightColor}16 58%, transparent 100%)`,
            }}
          />
          {showSwitchAnim && (
            <div
              key={`spot-burst-${switchSeq}`}
              className="nav-switch-burst absolute top-2 w-11 h-11 rounded-full pointer-events-none"
              style={{
                background: `radial-gradient(circle, ${lightColor}90 0%, transparent 72%)`,
              }}
            />
          )}
        </div>
      )}

      {/* 3. Floating 3D Pop-Up + Aura Ring */}
      {mode === 'FLOATING_POP' && (
        <div className="relative w-full h-full flex items-center justify-center">
          <div
            className="w-12 h-12 rounded-full blur-[7px] opacity-65 -translate-y-1.5"
            style={{
              background: `radial-gradient(circle, ${lightColor} 0%, transparent 72%)`,
            }}
          />
          {showSwitchAnim && (
            <div
              key={`float-burst-${switchSeq}`}
              className="nav-switch-burst absolute -translate-y-1.5 w-11 h-11 rounded-full pointer-events-none"
              style={{
                border: `2px solid ${lightColor}`,
                boxShadow: `0 0 16px ${lightColor}`,
              }}
            />
          )}
          <div
            className="absolute bottom-1 w-5 h-[3px] rounded-full"
            style={{
              background: lightColor,
              boxShadow: `0 0 10px ${lightColor}`,
            }}
          />
        </div>
      )}

      {/* 4. Apple iOS 26 Liquid Glass Droplet */}
      {mode === 'LIQUID_GLASS_BUBBLE' && (
        <div
          key={`liquid-${switchSeq}`}
          className={`${showSwitchAnim ? 'nav-liquid-morph' : ''} relative mx-1 w-[calc(100%-8px)] h-[54px] rounded-[22px] overflow-hidden backdrop-blur-md`}
          style={{
            background: `linear-gradient(165deg, rgba(255,255,255,0.28) 0%, ${lightColor}30 48%, ${lightColor}14 100%)`,
            border: `1.5px solid rgba(255,255,255,0.42)`,
            boxShadow: `0 8px 20px -4px ${lightColor}66, inset 0 1.5px 1px rgba(255,255,255,0.65), inset 0 -4px 10px ${lightColor}33`,
          }}
        >
          <div
            className="absolute inset-x-3 top-[2px] h-[2px] rounded-full opacity-80"
            style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.92), transparent)' }}
          />
          {showSwitchAnim && (
            <div
              key={`liq-sweep-${switchSeq}`}
              className="nav-switch-light-sweep absolute inset-y-0 w-2/3 pointer-events-none"
              style={{
                background: `linear-gradient(105deg, transparent, rgba(255,255,255,0.8), ${lightColor}88, transparent)`,
              }}
            />
          )}
        </div>
      )}

      {/* 5. Cyberpunk Rotating Neon Orbit Ring + HUD Brackets */}
      {mode === 'CYBER_PULSE_ORBIT' && (
        <div className="relative w-full h-full flex items-center justify-center">
          {/* Corner HUD Brackets */}
          <div
            className="relative w-[calc(100%-12px)] h-[52px] flex items-center justify-center"
            style={{ filter: `drop-shadow(0 0 8px ${lightColor}88)` }}
          >
            <span className="absolute top-0 left-0 w-2.5 h-2.5 border-t-2 border-l-2 rounded-tl-md" style={{ borderColor: lightColor }} />
            <span className="absolute top-0 right-0 w-2.5 h-2.5 border-t-2 border-r-2 rounded-tr-md" style={{ borderColor: lightColor }} />
            <span className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b-2 border-l-2 rounded-bl-md" style={{ borderColor: lightColor }} />
            <span className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b-2 border-r-2 rounded-br-md" style={{ borderColor: lightColor }} />

            {/* Rotating conic plasma halo around icon */}
            <div
              className="nav-orbit-spin w-10 h-10 -translate-y-1.5 rounded-full p-[2px] opacity-90"
              style={{
                background: `conic-gradient(from 0deg, transparent 0deg, ${lightColor} 90deg, #ffffff 130deg, ${lightColor} 180deg, transparent 300deg)`,
                WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
                mask: 'radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px))',
              }}
            />
          </div>
          {showSwitchAnim && (
            <div
              key={`cyber-flash-${switchSeq}`}
              className="nav-switch-burst absolute w-12 h-12 rounded-full pointer-events-none"
              style={{
                background: `radial-gradient(circle, ${lightColor}99 0%, transparent 70%)`,
              }}
            />
          )}
        </div>
      )}

      {/* 6. Aurora Borealis Iridescent Ribbon */}
      {mode === 'AURORA_WAVE_BAR' && (
        <div
          className="relative mx-1 w-[calc(100%-8px)] h-[54px] rounded-2xl overflow-hidden"
          style={{
            background: `linear-gradient(125deg, ${lightColor}38, #a855f738, #06b6d438, ${lightColor}28)`,
            border: `1px solid ${lightColor}70`,
            boxShadow: `0 0 20px ${lightColor}44`,
          }}
        >
          <div
            className="nav-aurora-shift absolute inset-0 opacity-75"
            style={{
              background: `linear-gradient(90deg, ${lightColor}44, #34d39955, #a855f755, #38bdf855, ${lightColor}44)`,
            }}
          />
          <div
            className="nav-aurora-shift absolute inset-x-1.5 bottom-0 h-[3px] rounded-full"
            style={{
              background: `linear-gradient(90deg, #34d399, ${lightColor}, #c084fc, #38bdf8)`,
              boxShadow: `0 0 12px ${lightColor}`,
            }}
          />
          {showSwitchAnim && (
            <div
              key={`aurora-sweep-${switchSeq}`}
              className="nav-switch-light-sweep absolute inset-y-0 w-2/3 pointer-events-none"
              style={{
                background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.72), transparent)',
              }}
            />
          )}
        </div>
      )}

      {/* 7. Luxury Royal Diamond Crown Beam */}
      {mode === 'DIAMOND_CROWN_BEAM' && (
        <div className="relative w-full h-full flex flex-col items-center">
          {/* Faceted Diamond Crown Jewel */}
          <div
            key={`diamond-${switchSeq}`}
            className={`${showSwitchAnim ? 'nav-prism-flare' : ''} mt-0.5 w-3 h-3 rotate-45 rounded-[2px]`}
            style={{
              background: `linear-gradient(135deg, #ffffff 0%, ${lightColor} 65%, #f59e0b 100%)`,
              boxShadow: `0 0 14px 3px ${lightColor}, 0 0 24px ${lightColor}88`,
            }}
          />
          {/* Crystalline prism cone */}
          <div
            className="w-[76%] flex-1 pointer-events-none"
            style={{
              clipPath: 'polygon(50% 0%, 100% 100%, 0% 100%)',
              background: `linear-gradient(180deg, ${lightColor}55 0%, ${lightColor}14 68%, transparent 100%)`,
            }}
          />
          {/* Bottom gold hairline */}
          <div
            className="absolute bottom-0.5 w-8 h-[2px] rounded-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${lightColor}, #ffffff, ${lightColor}, transparent)`,
              boxShadow: `0 0 8px ${lightColor}`,
            }}
          />
          {showSwitchAnim && (
            <div
              key={`diamond-burst-${switchSeq}`}
              className="nav-switch-burst absolute top-2 w-12 h-12 rounded-full pointer-events-none"
              style={{
                background: `radial-gradient(circle, rgba(255,255,255,0.85) 0%, ${lightColor}66 40%, transparent 72%)`,
              }}
            />
          )}
        </div>
      )}

      {/* 8. Magnetic Dock + Dual Sonar Shockwave */}
      {mode === 'MAGNETIC_DOCK_TILT' && (
        <div className="relative w-full h-full flex items-center justify-center">
          <div
            className="w-11 h-11 -translate-y-1.5 rounded-2xl"
            style={{
              background: `linear-gradient(145deg, ${lightColor}40, ${lightColor}14)`,
              border: `1.5px solid ${lightColor}99`,
              boxShadow: `0 6px 16px ${lightColor}55`,
            }}
          />
          {showSwitchAnim && (
            <>
              <div
                key={`sonar-1-${switchSeq}`}
                className="nav-sonar-ring absolute -translate-y-1.5 w-10 h-10 rounded-full pointer-events-none"
                style={{
                  border: `2px solid ${lightColor}`,
                  boxShadow: `0 0 12px ${lightColor}`,
                }}
              />
              <div
                key={`sonar-2-${switchSeq}`}
                className="nav-sonar-ring-delay absolute -translate-y-1.5 w-10 h-10 rounded-full pointer-events-none"
                style={{
                  border: `1.5px solid rgba(255,255,255,0.85)`,
                }}
              />
            </>
          )}
        </div>
      )}

      {/* 9. Supercar Neon Underglow + Rising Spark */}
      {mode === 'CYBER_UNDERGLOW_FLAME' && (
        <div className="relative w-full h-full flex flex-col items-center justify-end overflow-hidden">
          {/* Upward chassis neon bloom */}
          <div
            className="w-[88%] h-[78%] rounded-t-2xl pointer-events-none"
            style={{
              background: `linear-gradient(0deg, ${lightColor}58 0%, ${lightColor}22 48%, transparent 100%)`,
            }}
          />
          {/* High-intensity neon underglow bar */}
          <div
            key={`underglow-${switchSeq}`}
            className={`${showSwitchAnim ? 'nav-laser-flash' : ''} w-[72%] h-[4px] rounded-t-full`}
            style={{
              background: `linear-gradient(90deg, ${lightColor}, #ffffff, ${lightColor})`,
              boxShadow: `0 -2px 16px 4px ${lightColor}, 0 0 26px ${lightColor}`,
            }}
          />
          {showSwitchAnim && (
            <div
              key={`spark-${switchSeq}`}
              className="nav-spark-rise absolute bottom-2 w-8 h-8 rounded-full pointer-events-none"
              style={{
                background: `radial-gradient(circle, #ffffff 0%, ${lightColor}cc 45%, transparent 72%)`,
              }}
            />
          )}
        </div>
      )}

      {/* 10. Dynamic Convex Halo Cradle + Horizon Flare */}
      {mode === 'MORPH_NOTCH_CURVE' && (
        <div className="relative w-full h-full flex items-center justify-center">
          <div
            className="relative mx-1 w-[calc(100%-10px)] h-[52px] rounded-t-[26px] rounded-b-xl overflow-hidden"
            style={{
              background: `radial-gradient(120% 90% at 50% 0%, ${lightColor}42 0%, ${lightColor}14 60%, transparent 100%)`,
              borderTop: `2px solid ${lightColor}`,
              boxShadow: `0 -4px 16px ${lightColor}66, inset 0 6px 12px ${lightColor}26`,
            }}
          >
            {showSwitchAnim && (
              <div
                key={`notch-flare-${switchSeq}`}
                className="nav-prism-flare absolute inset-x-2 top-0 h-[3px] rounded-full"
                style={{
                  background: `linear-gradient(90deg, transparent, #ffffff, ${lightColor}, #ffffff, transparent)`,
                  boxShadow: `0 0 14px 2px ${lightColor}`,
                }}
              />
            )}
          </div>
          {showSwitchAnim && (
            <div
              key={`notch-burst-${switchSeq}`}
              className="nav-switch-burst absolute top-1 w-12 h-12 rounded-full pointer-events-none"
              style={{
                background: `radial-gradient(circle, ${lightColor}80 0%, transparent 70%)`,
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};
