import { AttentionRole, type Project, ProjectStatus } from '../domain/types';
import { getSecondaryProjects } from '../domain/rules';

export type ProjectAccentKind = 'orange' | 'purple' | 'lime' | 'cyan' | 'neutral';

export interface ProjectAccentTheme {
  kind: ProjectAccentKind;
  hex: string;
  /** Ambient radial glow surface class for dark cards */
  glowCardClass: string;
  /** Stronger radial glow surface class for featured Secondary slots */
  strongGlowCardClass: string;
  /** Hero/banner card surface class (solid Orange gradient for Main; glowing dark for others) */
  heroCardClass: string;
  /** Whether the hero card uses dark ink on a saturated accent fill */
  isHeroLightInk: boolean;
  /** Primary progress bar fill class */
  progressFillClass: string;
  /** Progress bar track class inside the hero card */
  heroTrackClass: string;
  /** Progress bar fill class inside the hero card */
  heroProgressFillClass: string;
  /** Accent text class on dark surfaces */
  textClass: string;
  /** Subtle tinted pill/badge text + border + bg class on dark surfaces */
  badgeClass: string;
  /** Small colored status dot class */
  dotClass: string;
  /** Border accent class for dark surfaces */
  borderClass: string;
  /** Interactive link/button text class */
  linkClass: string;
}

const THEMES: Record<ProjectAccentKind, ProjectAccentTheme> = {
  orange: {
    kind: 'orange',
    hex: '#FF4B1F',
    glowCardClass: 'neon-glow-orange',
    strongGlowCardClass: 'neon-glow-orange-strong',
    heroCardClass: 'neon-main-gradient text-[#111114]',
    isHeroLightInk: false,
    progressFillClass: 'bg-[#FF4B1F]',
    heroTrackClass: 'bg-[#111114]/20',
    heroProgressFillClass: 'bg-[#111114]',
    textClass: 'text-[#FF4B1F]',
    badgeClass: 'border-[#FF4B1F]/35 bg-[#FF4B1F]/12 text-[#FF6B42]',
    dotClass: 'bg-[#FF4B1F]',
    borderClass: 'border-[#FF4B1F]/40',
    linkClass: 'text-[#FF6B42] hover:text-[#FF855E]',
  },
  purple: {
    kind: 'purple',
    hex: '#8957F5',
    glowCardClass: 'neon-glow-violet',
    strongGlowCardClass: 'neon-glow-violet-strong',
    heroCardClass: 'neon-glow-violet-strong text-[#F5F4F1]',
    isHeroLightInk: true,
    progressFillClass: 'bg-[#8957F5]',
    heroTrackClass: 'bg-[#34343C]/90',
    heroProgressFillClass: 'bg-[#8957F5]',
    textClass: 'text-[#B79CFF]',
    badgeClass: 'border-[#8957F5]/35 bg-[#8957F5]/14 text-[#C3ADFF]',
    dotClass: 'bg-[#8957F5]',
    borderClass: 'border-[#8957F5]/40',
    linkClass: 'text-[#B79CFF] hover:text-[#D2C2FF]',
  },
  lime: {
    kind: 'lime',
    hex: '#C1F000',
    glowCardClass: 'neon-glow-lime',
    strongGlowCardClass: 'neon-glow-lime-strong',
    heroCardClass: 'neon-glow-lime-strong text-[#F5F4F1]',
    isHeroLightInk: true,
    progressFillClass: 'bg-[#C1F000]',
    heroTrackClass: 'bg-[#34343C]/90',
    heroProgressFillClass: 'bg-[#C1F000]',
    textClass: 'text-[#C1F000]',
    badgeClass: 'border-[#C1F000]/30 bg-[#C1F000]/12 text-[#C1F000]',
    dotClass: 'bg-[#C1F000]',
    borderClass: 'border-[#C1F000]/35',
    linkClass: 'text-[#C1F000] hover:text-[#D4FF33]',
  },
  cyan: {
    kind: 'cyan',
    hex: '#42C5EB',
    glowCardClass: 'neon-glow-cyan',
    strongGlowCardClass: 'neon-glow-cyan-strong',
    heroCardClass: 'neon-glow-cyan-strong text-[#F5F4F1]',
    isHeroLightInk: true,
    progressFillClass: 'bg-[#42C5EB]',
    heroTrackClass: 'bg-[#34343C]/90',
    heroProgressFillClass: 'bg-[#42C5EB]',
    textClass: 'text-[#42C5EB]',
    badgeClass: 'border-[#42C5EB]/30 bg-[#42C5EB]/12 text-[#42C5EB]',
    dotClass: 'bg-[#42C5EB]',
    borderClass: 'border-[#42C5EB]/35',
    linkClass: 'text-[#42C5EB] hover:text-[#73D6F2]',
  },
  neutral: {
    kind: 'neutral',
    hex: '#A5A3AA',
    glowCardClass: 'neon-surface',
    strongGlowCardClass: 'neon-surface-elevated',
    heroCardClass: 'neon-surface text-[#F5F4F1]',
    isHeroLightInk: true,
    progressFillClass: 'bg-[#A5A3AA]',
    heroTrackClass: 'bg-[#34343C]',
    heroProgressFillClass: 'bg-[#A5A3AA]',
    textClass: 'text-[#A5A3AA]',
    badgeClass: 'border-white/[0.1] bg-[#24242B] text-[#A5A3AA]',
    dotClass: 'bg-[#A5A3AA]',
    borderClass: 'border-white/[0.08]',
    linkClass: 'text-[#42C5EB] hover:text-[#73D6F2]',
  },
};

/**
 * Determine a Secondary project's visual slot (0 = Purple, 1 = Lime) consistently
 * from its explicit slot or its position in getSecondaryProjects().
 */
export function getSecondarySlotIndex(project: Project, allProjects?: Project[]): 0 | 1 {
  if (allProjects && allProjects.length > 0) {
    const ordered = getSecondaryProjects(allProjects);
    const idx = ordered.findIndex((p) => p.id === project.id);
    if (idx === 0) return 0;
    if (idx === 1) return 1;
  }
  return project.attention_slot === 2 ? 1 : 0;
}

/**
 * Single source of truth for a project's Neon accent identity across every screen.
 * Keeps Main = Orange, Secondary 1 = Purple, Secondary 2 = Lime, Active = Cyan,
 * Completed = Lime (achievement), and Planned/Paused/Archived = calm Neutral.
 */
export function getProjectAccentKind(
  project: Project,
  allProjects?: Project[]
): ProjectAccentKind {
  if (project.status === ProjectStatus.Completed) return 'lime';
  if (project.status === ProjectStatus.Archived || project.status === ProjectStatus.Paused) {
    return 'neutral';
  }
  if (project.attention_role === AttentionRole.Main) return 'orange';
  if (project.attention_role === AttentionRole.Secondary) {
    return getSecondarySlotIndex(project, allProjects) === 0 ? 'purple' : 'lime';
  }
  if (project.status === ProjectStatus.Active) return 'cyan';
  return 'neutral';
}

export function getProjectAccentTheme(
  project: Project,
  allProjects?: Project[]
): ProjectAccentTheme {
  return THEMES[getProjectAccentKind(project, allProjects)];
}

export function getAccentThemeByKind(kind: ProjectAccentKind): ProjectAccentTheme {
  return THEMES[kind];
}
