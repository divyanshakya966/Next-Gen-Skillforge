import type { SkillCategory, SkillEvidence } from '../../lib/types';
import {
  isHttpUrl,
  MAX_EVIDENCE_PER_SKILL,
  MAX_EXCERPT_CHARS,
  MAX_LABEL_CHARS,
  MAX_TAG_CHARS,
  MAX_TAGS,
  MAX_URL_CHARS,
} from '../validate';
import type { ScrapedSource, SourceItem } from './scrape';
import { findSkillMention, type DetectedSkill } from './skills';

// Every analysis is stored up to eleven times (current plus history), so
// records and their fields are bounded (limits in ../validate).
export const MAX_EVIDENCE_PER_SOURCE = 2;

const clip = (value: string, max = MAX_LABEL_CHARS) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

const clipList = (values: string[]) => values.slice(0, MAX_TAGS).map((v) => clip(v, MAX_TAG_CHARS));

function excerptAround(text: string, at: number): string {
  const room = MAX_EXCERPT_CHARS - 2;
  const start = Math.max(0, Math.min(at - room / 3, text.length - room));
  const body = text.slice(start, start + room).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${start + room < text.length ? '…' : ''}`;
}

function toEvidence(source: string, item: SourceItem, at: number): SkillEvidence {
  const { text, kind, title, url, observedAt, tags, repo } = item;
  return {
    source: clip(source),
    kind,
    excerpt: excerptAround(text, at),
    ...(title && { title: clip(title) }),
    ...(isHttpUrl(url) && url.length <= MAX_URL_CHARS && { url }),
    ...(observedAt && { observedAt: clip(observedAt) }),
    ...(tags?.length && { tags: clipList(tags) }),
    ...(repo && {
      repo: {
        ...repo,
        name: clip(repo.name),
        language: clip(repo.language ?? ''),
        description: clip(repo.description ?? ''),
        topics: clipList(repo.topics),
      },
    }),
  };
}

function itemsOf(source: ScrapedSource): SourceItem[] {
  if (source.items) return source.items;
  // The resume title is its file name, which says nothing about a skill.
  const title = source.source === 'resume' ? undefined : source.title;
  return [{ kind: 'claim', text: source.text, title, url: source.url }];
}

function evidenceFor(name: string, category: SkillCategory, sources: ScrapedSource[]): SkillEvidence[] {
  const perSource = [...sources]
    // Sources arrive in fetch-completion order; sorting keeps output deterministic.
    .sort((a, b) => a.source.localeCompare(b.source))
    .map((source) =>
      itemsOf(source)
        .map((item) => ({ item, at: findSkillMention(item.text, name, category) }))
        .filter(({ at }) => at >= 0)
        // Own work first; otherwise keep the adapter's order (newest first).
        .sort((a, b) => Number(a.item.kind !== 'artifact') - Number(b.item.kind !== 'artifact'))
        .slice(0, MAX_EVIDENCE_PER_SOURCE)
        .map(({ item, at }) => toEvidence(source.source, item, at)),
    );

  // One per source before any second one, so the total cap keeps the sources diverse.
  return Array.from({ length: MAX_EVIDENCE_PER_SOURCE }, (_, round) => perSource.flatMap((list) => list[round] ?? []))
    .flat()
    .slice(0, MAX_EVIDENCE_PER_SKILL);
}

/**
 * Evidence comes only from the fetched sources, never from model output. A
 * skill outside the keyword dictionary therefore gets an empty list.
 */
export function withEvidence(
  skills: DetectedSkill[],
  category: SkillCategory,
  sources: ScrapedSource[],
): DetectedSkill[] {
  return skills.map((skill) => ({ ...skill, evidence: evidenceFor(skill.name, category, sources) }));
}
