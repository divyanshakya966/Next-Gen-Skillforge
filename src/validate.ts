import type { SocialLinks } from './types';

// Bounds on skill evidence, shared by generation (engine/evidence.ts) and validation.
export const MAX_EVIDENCE_PER_SKILL = 4;
export const MAX_EXCERPT_CHARS = 160;
export const MAX_LABEL_CHARS = 80;
export const MAX_URL_CHARS = 300;
export const MAX_TAGS = 5;
export const MAX_TAG_CHARS = 30;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}

export function isSocialLinks(value: unknown): value is SocialLinks {
  if (!isObject(value)) return false;
  return (
    isString(value.github)
    && isString(value.linkedin)
    && isString(value.resume)
    && isString(value.twitter)
    && isString(value.portfolio)
    && isString(value.devto)
  );
}

export function isHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\/\S+$/i.test(value);
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || isString(value);
}

function isBoundedString(value: unknown, max = MAX_LABEL_CHARS): value is string {
  return isString(value) && value.length <= max;
}

function isOptionalBoundedString(value: unknown): boolean {
  return value === undefined || isBoundedString(value);
}

function isBoundedTagList(value: unknown): boolean {
  return Array.isArray(value)
    && value.length <= MAX_TAGS
    && value.every((tag) => isBoundedString(tag, MAX_TAG_CHARS));
}

function isRepoEvidence(value: unknown): boolean {
  return isObject(value)
    && isBoundedString(value.name)
    && isOptionalBoundedString(value.description)
    && isOptionalBoundedString(value.language)
    && isBoundedTagList(value.topics)
    && typeof value.fork === 'boolean'
    && typeof value.stars === 'number'
    && typeof value.forks === 'number';
}

// Clients can post profiles back, so evidence links are checked here too.
function isSkillEvidence(value: unknown): boolean {
  return isObject(value)
    && isBoundedString(value.source)
    && ['artifact', 'activity', 'writing', 'claim'].includes(value.kind as string)
    && isBoundedString(value.excerpt, MAX_EXCERPT_CHARS)
    && isOptionalBoundedString(value.title)
    && (value.url === undefined || (isHttpUrl(value.url) && value.url.length <= MAX_URL_CHARS))
    && isOptionalBoundedString(value.observedAt)
    && (value.tags === undefined || isBoundedTagList(value.tags))
    && (value.repo === undefined || isRepoEvidence(value.repo));
}

export function isSkillDataArray(value: unknown): boolean {
  return Array.isArray(value)
    && value.every((item) => isObject(item)
      && isString(item.skill)
      && typeof item.value === 'number'
      && typeof item.fullMark === 'number'
      && isOptionalString(item.id)
      && (item.category === undefined || item.category === 'technical' || item.category === 'soft')
      && (item.evidence === undefined
        || (Array.isArray(item.evidence)
          && item.evidence.length <= MAX_EVIDENCE_PER_SKILL
          && item.evidence.every(isSkillEvidence))));
}

export function isJobRecommendationArray(value: unknown): boolean {
  return Array.isArray(value)
    && value.every((item) => isObject(item)
      && typeof item.id === 'number'
      && isString(item.title)
      && isString(item.company)
      && typeof item.matchPercentage === 'number'
      && isString(item.salary)
      && isString(item.location)
      && isString(item.type)
      && isStringArray(item.skills)
      && isString(item.description)
      && isString(item.applyUrl)
      && (typeof item.fitReason === 'undefined' || isString(item.fitReason)));
}

export function isAISummary(value: unknown): boolean {
  if (!isObject(value)) return false;
  return (
    isString(value.overview)
    && isStringArray(value.strengths)
    && isStringArray(value.gaps)
    && typeof value.industryRelevanceScore === 'number'
    && typeof value.atsScore === 'number'
    && isStringArray(value.atsFeedback)
    && isString(value.industryInsights)
    && isStringArray(value.topSkills)
  );
}

export function isLearningPathArray(value: unknown): boolean {
  return Array.isArray(value)
    && value.every((item) => isObject(item)
      && typeof item.id === 'number'
      && isString(item.topic)
      && (item.priority === 'high' || item.priority === 'medium' || item.priority === 'low')
      && isString(item.timeEstimate)
      && isString(item.explanation)
      && Array.isArray(item.resources)
      && item.resources.every((resource) => isObject(resource)
        && (resource.type === 'course' || resource.type === 'book' || resource.type === 'video' || resource.type === 'documentation')
        && isString(resource.title)
        && (typeof resource.provider === 'undefined' || isString(resource.provider))
        && isString(resource.url)
        && typeof resource.free === 'boolean'));
}

export interface ValidUserProfile {
  links: SocialLinks;
  technicalSkills: unknown;
  softSkills: unknown;
  jobRecommendations: unknown;
  aiSummary: unknown;
  learningPath: unknown;
}

export function isUserProfile(value: unknown): value is ValidUserProfile {
  if (!isObject(value)) return false;
  return (
    isSocialLinks(value.links)
    && isSkillDataArray(value.technicalSkills)
    && isSkillDataArray(value.softSkills)
    && isJobRecommendationArray(value.jobRecommendations)
    && isAISummary(value.aiSummary)
    && isLearningPathArray(value.learningPath)
  );
}

export function linkSignature(links?: Partial<SocialLinks> | null): string {
  const normalized = normalizeLinks(links);
  return JSON.stringify(normalized);
}

export function normalizeLinks(links?: Partial<SocialLinks> | null): {
  github: string;
  linkedin: string;
  resume: string;
  twitter: string;
  portfolio: string;
  devto: string;
} {
  return {
    github: links?.github ?? '',
    linkedin: links?.linkedin ?? '',
    resume: links?.resume ?? '',
    twitter: links?.twitter ?? '',
    portfolio: links?.portfolio ?? '',
    devto: links?.devto ?? '',
  };
}

export function sanitizeAnalysis(input: unknown): { signature: string; profile: unknown } | null {
  if (!isObject(input)) return null;
  const signature = typeof input.signature === 'string' ? input.signature : '';
  const profile = input.profile;
  if (!signature || !isUserProfile(profile)) return null;
  return { signature, profile };
}
