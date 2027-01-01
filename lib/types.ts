export interface SocialLinks {
  github: string;
  linkedin: string;
  resume: string;
  twitter: string;
  portfolio: string;
  devto: string;
}

export type ThemeMode = 'light' | 'dark';

export interface DashboardPreferences {
  theme?: ThemeMode;
  links?: Partial<SocialLinks>;
}

export type SkillCategory = 'technical' | 'soft';

/**
 * artifact: something the person built (own repo). activity: interaction with
 * someone else's work (fork). writing: a published article. claim: a
 * self-description (resume, bio, profile page).
 */
export type EvidenceKind = 'artifact' | 'activity' | 'writing' | 'claim';

export interface RepoEvidence {
  name: string;
  description?: string;
  language?: string;
  topics: string[];
  fork: boolean;
  stars: number;
  forks: number;
}

export interface SkillEvidence {
  source: string;
  kind: EvidenceKind;
  /** Short quote around the match, never the whole source text. */
  excerpt: string;
  title?: string;
  /** Always http(s), and always taken from the source itself. */
  url?: string;
  observedAt?: string;
  tags?: string[];
  repo?: RepoEvidence;
}

export interface SkillData {
  skill: string;
  value: number;
  fullMark: number;
  /** The fields below are absent on profiles saved before evidence capture. */
  id?: string;
  category?: SkillCategory;
  /** Empty means the skill was detected but nothing quotable was found for it. */
  evidence?: SkillEvidence[];
}

export interface JobRecommendation {
  id: number;
  title: string;
  company: string;
  matchPercentage: number;
  salary: string;
  location: string;
  type: string;
  skills: string[];
  description: string;
  applyUrl: string;
  fitReason?: string;
}

export interface AISummary {
  overview: string;
  strengths: string[];
  gaps: string[];
  industryRelevanceScore: number;
  atsScore: number;
  atsFeedback: string[];
  industryInsights: string;
  topSkills: string[];
}

export interface LearningResource {
  type: 'course' | 'book' | 'video' | 'documentation';
  title: string;
  provider?: string;
  url: string;
  free: boolean;
}

export interface LearningPathItem {
  id: number;
  topic: string;
  priority: 'high' | 'medium' | 'low';
  timeEstimate: string;
  explanation: string;
  resources: LearningResource[];
}

export interface UserProfile {
  links: SocialLinks;
  technicalSkills: SkillData[];
  softSkills: SkillData[];
  jobRecommendations: JobRecommendation[];
  aiSummary: AISummary;
  learningPath: LearningPathItem[];
}
