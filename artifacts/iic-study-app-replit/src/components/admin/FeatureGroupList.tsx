import React, { useState } from 'react';
import { FeatureGroup, ALL_FEATURES } from '../../utils/featureRegistry';
import { getFeatureIcon } from '../../utils/featureIconMap';
import { SystemSettings } from '../../types';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface Props {
  onNavigate: (tab: string) => void;
  activeTab: string;
  counts?: Record<string, number>;
  hasPermission: (perm: string) => boolean;
  userRole: string;
  settings?: SystemSettings;
}

interface GroupTone {
  iconBg: string;
  iconText: string;
  countText: string;
}

// Static Tailwind class maps so production CSS never purges dynamic color utilities
const GROUP_TONES: Record<string, GroupTone> = {
  blue: {
    iconBg: 'bg-blue-50 dark:bg-blue-950/60',
    iconText: 'text-blue-600 dark:text-blue-400',
    countText: 'text-blue-700 dark:text-blue-300',
  },
  indigo: {
    iconBg: 'bg-indigo-50 dark:bg-indigo-950/60',
    iconText: 'text-indigo-600 dark:text-indigo-400',
    countText: 'text-indigo-700 dark:text-indigo-300',
  },
  pink: {
    iconBg: 'bg-rose-50 dark:bg-rose-950/60',
    iconText: 'text-rose-600 dark:text-rose-400',
    countText: 'text-rose-700 dark:text-rose-300',
  },
  purple: {
    iconBg: 'bg-violet-50 dark:bg-violet-950/60',
    iconText: 'text-violet-600 dark:text-violet-400',
    countText: 'text-violet-700 dark:text-violet-300',
  },
  orange: {
    iconBg: 'bg-amber-50 dark:bg-amber-950/60',
    iconText: 'text-amber-600 dark:text-amber-400',
    countText: 'text-amber-700 dark:text-amber-300',
  },
  emerald: {
    iconBg: 'bg-emerald-50 dark:bg-emerald-950/60',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    countText: 'text-emerald-700 dark:text-emerald-300',
  },
  teal: {
    iconBg: 'bg-teal-50 dark:bg-teal-950/60',
    iconText: 'text-teal-600 dark:text-teal-400',
    countText: 'text-teal-700 dark:text-teal-300',
  },
  red: {
    iconBg: 'bg-red-50 dark:bg-red-950/60',
    iconText: 'text-red-600 dark:text-red-400',
    countText: 'text-red-700 dark:text-red-300',
  },
  slate: {
    iconBg: 'bg-slate-100 dark:bg-slate-800',
    iconText: 'text-slate-600 dark:text-slate-300',
    countText: 'text-slate-700 dark:text-slate-200',
  },
};

function getTone(color?: string): GroupTone {
  if (!color) return GROUP_TONES.slate;
  if (color === 'green') return GROUP_TONES.emerald;
  if (color === 'yellow' || color === 'amber') return GROUP_TONES.orange;
  if (color === 'violet') return GROUP_TONES.purple;
  if (color === 'rose') return GROUP_TONES.pink;
  return GROUP_TONES[color] || GROUP_TONES.slate;
}

const GROUPS: { key: FeatureGroup; label: string; subtitle: string; icon: string; color: string }[] = [
  { key: 'CORE', label: 'Core Management', subtitle: 'Users, staff, plans & store controls', icon: 'Box', color: 'blue' },
  { key: 'REQUESTS', label: 'User Requests', subtitle: 'Demands, chats & access recovery', icon: 'Inbox', color: 'indigo' },
  { key: 'REVISION', label: 'Revision Hub', subtitle: 'Revision workflows & study loops', icon: 'BrainCircuit', color: 'pink' },
  { key: 'CONTENT', label: 'Content & Analysis', subtitle: 'Syllabus, lessons, reports & analytics', icon: 'BarChart3', color: 'purple' },
  { key: 'GAME', label: 'Gamification', subtitle: 'Rewards, challenges & engagement', icon: 'Gamepad2', color: 'orange' },
  { key: 'ADVANCED', label: 'Advanced Settings', subtitle: 'System tools, security & maintenance', icon: 'Settings', color: 'slate' },
];

export const FeatureGroupList: React.FC<Props> = ({
  onNavigate,
  activeTab,
  counts,
  hasPermission,
  userRole,
  settings,
}) => {
  const findGroupForTab = (tab: string): FeatureGroup => {
    const feature = ALL_FEATURES.find((f) => f.adminTab === tab);
    return feature ? feature.group : 'CORE';
  };

  const [expandedGroup, setExpandedGroup] = useState<FeatureGroup | null>(findGroupForTab(activeTab));

  const handleGroupClick = (group: FeatureGroup) => {
    setExpandedGroup((prev) => (prev === group ? null : group));
  };

  const renderIcon = (name: string, size = 18, className?: string) => {
    const Icon = getFeatureIcon(name);
    return <Icon size={size} className={className} />;
  };

  return (
    <div className="space-y-3">
      {GROUPS.map((group) => {
        const isExpanded = expandedGroup === group.key;
        const groupFeatures = ALL_FEATURES.filter((f) => {
          if (f.group !== group.key || !f.adminVisible || !f.adminTab) return false;
          if (f.requiresSuperAdmin && userRole !== 'ADMIN') return false;
          if (userRole === 'SUB_ADMIN' && settings?.defaultAdminPermissions) {
            if (!settings.defaultAdminPermissions.includes(f.id)) return false;
          }
          if (f.requiredPermission) {
            return hasPermission(f.requiredPermission) || userRole === 'ADMIN';
          }
          return true;
        });

        if (groupFeatures.length === 0) return null;

        const GroupIcon = getFeatureIcon(group.icon);
        const groupTone = getTone(group.color);
        const groupBadgeTotal = groupFeatures.reduce((sum, f) => {
          const c = counts?.[f.id];
          return sum + (typeof c === 'number' && c > 0 ? c : 0);
        }, 0);

        return (
          <div
            key={group.key}
            className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden transition-colors"
          >
            <button
              type="button"
              onClick={() => handleGroupClick(group.key)}
              aria-expanded={isExpanded}
              className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${groupTone.iconBg} ${groupTone.iconText}`}>
                  {GroupIcon && <GroupIcon size={18} />}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                      {group.label}
                    </h4>
                    <span className="text-xs font-medium text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                      {groupFeatures.length}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {group.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {!isExpanded && groupBadgeTotal > 0 && (
                  <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-md tabular-nums">
                    {groupBadgeTotal}
                  </span>
                )}
                <span className="text-slate-400 dark:text-slate-500">
                  {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </span>
              </div>
            </button>

            {isExpanded && (
              <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                  {groupFeatures.map((feature) => {
                    const isActive = activeTab === feature.adminTab;
                    const count = counts?.[feature.id];
                    const tone = getTone(feature.color);

                    return (
                      <button
                        key={feature.id}
                        type="button"
                        onClick={() => onNavigate(feature.adminTab!)}
                        className={`relative px-3 py-3 rounded-xl border text-left transition-all duration-150 flex items-center gap-2.5 min-w-0 cursor-pointer ${
                          isActive
                            ? 'bg-slate-900 text-white border-slate-900 dark:bg-indigo-600 dark:border-indigo-500'
                            : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/60 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            isActive ? 'bg-white/15 text-white' : `${tone.iconBg} ${tone.iconText}`
                          }`}
                        >
                          {renderIcon(feature.icon || 'Circle', 17)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold leading-snug truncate">
                            {feature.label}
                          </span>
                          {count !== undefined && count > 0 && (
                            <span
                              className={`block text-[11px] font-medium tabular-nums mt-0.5 ${
                                isActive ? 'text-slate-300' : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {count} pending
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
