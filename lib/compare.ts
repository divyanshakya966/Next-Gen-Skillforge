export interface SnapshotMeta {
  createdAt: string | null;
}

export interface ScoreChange {
  label: string;
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface NamedValue {
  name: string;
  value: number | null;
}

export interface ValueChange {
  name: string;
  before: number | null;
  after: number | null;
  delta: number | null;
}

export interface RatedChanges {
  added: NamedValue[];
  removed: NamedValue[];
  changed: ValueChange[];
}

export interface NameChanges {
  added: string[];
  removed: string[];
}

export interface TopicChanges extends NameChanges {
  /** Dropped from the plan and now listed as a skill. */
  addressed: string[];
}

/** A null section means at least one snapshot did not record it. */
export interface ProfileComparison {
  baseline: SnapshotMeta;
  latest: SnapshotMeta;
  scores: ScoreChange[];
  technicalSkills: RatedChanges | null;
  softSkills: RatedChanges | null;
  topSkills: NameChanges | null;
  jobs: RatedChanges | null;
  learningTopics: TopicChanges | null;
}

// History can hold profiles saved by older versions, so every field is read
// defensively instead of trusting the current UserProfile type.
type Loose = Record<string, unknown>;

const asObject = (value: unknown): Loose =>
  typeof value === 'object' && value !== null ? (value as Loose) : {};

const asNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asText = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/** Case-insensitive lookup keyed by name; the first occurrence wins. */
function byName(
  list: unknown,
  read: (item: unknown) => NamedValue,
): Map<string, NamedValue> | null {
  if (!Array.isArray(list)) return null;
  const map = new Map<string, NamedValue>();
  for (const item of list) {
    const entry = read(item);
    const key = entry.name.toLowerCase();
    if (key && !map.has(key)) map.set(key, entry);
  }
  return map;
}

const readSkill = (item: unknown): NamedValue => {
  const skill = asObject(item);
  return { name: asText(skill.skill), value: asNumber(skill.value) };
};

const readJob = (item: unknown): NamedValue => {
  const job = asObject(item);
  const title = asText(job.title);
  const company = asText(job.company);
  return {
    name: title && company ? `${title} at ${company}` : title,
    value: asNumber(job.matchPercentage),
  };
};

const readName = (item: unknown): NamedValue => ({ name: asText(item), value: null });

const readTopic = (item: unknown): NamedValue => readName(asObject(item).topic);

function diffRated(
  before: Map<string, NamedValue> | null,
  after: Map<string, NamedValue> | null,
): RatedChanges | null {
  if (!before || !after) return null;
  const changes: RatedChanges = { added: [], removed: [], changed: [] };
  for (const [key, next] of after) {
    const prev = before.get(key);
    if (!prev) {
      changes.added.push(next);
    } else if (prev.value === null || next.value === null || prev.value !== next.value) {
      changes.changed.push({
        name: next.name,
        before: prev.value,
        after: next.value,
        delta: prev.value !== null && next.value !== null ? next.value - prev.value : null,
      });
    }
  }
  for (const [key, prev] of before) {
    if (!after.has(key)) changes.removed.push(prev);
  }
  return changes;
}

function score(label: string, before: unknown, after: unknown): ScoreChange {
  const a = asNumber(before);
  const b = asNumber(after);
  return { label, before: a, after: b, delta: a !== null && b !== null ? b - a : null };
}

const count = (value: unknown): number | null => (Array.isArray(value) ? value.length : null);

export function isComparable(profile: unknown): boolean {
  const p = asObject(profile);
  return (
    Object.keys(asObject(p.aiSummary)).length > 0
    || [p.technicalSkills, p.softSkills, p.jobRecommendations, p.learningPath].some(Array.isArray)
  );
}

export function compareProfiles(
  baseline: unknown,
  latest: unknown,
  meta: { baseline?: SnapshotMeta; latest?: SnapshotMeta } = {},
): ProfileComparison {
  const a = asObject(baseline);
  const b = asObject(latest);
  const aSummary = asObject(a.aiSummary);
  const bSummary = asObject(b.aiSummary);

  const topSkills = diffRated(
    byName(aSummary.topSkills, readName),
    byName(bSummary.topSkills, readName),
  );

  const topics = diffRated(
    byName(a.learningPath, readTopic),
    byName(b.learningPath, readTopic),
  );
  const latestSkills = new Set([
    ...(byName(b.technicalSkills, readSkill)?.keys() ?? []),
    ...(byName(b.softSkills, readSkill)?.keys() ?? []),
  ]);
  const dropped = topics?.removed.map((t) => t.name) ?? [];

  return {
    baseline: meta.baseline ?? { createdAt: null },
    latest: meta.latest ?? { createdAt: null },
    scores: [
      score('Industry relevance', aSummary.industryRelevanceScore, bSummary.industryRelevanceScore),
      score('ATS score', aSummary.atsScore, bSummary.atsScore),
      score('Job matches', count(a.jobRecommendations), count(b.jobRecommendations)),
    ],
    technicalSkills: diffRated(
      byName(a.technicalSkills, readSkill),
      byName(b.technicalSkills, readSkill),
    ),
    softSkills: diffRated(byName(a.softSkills, readSkill), byName(b.softSkills, readSkill)),
    topSkills: topSkills && {
      added: topSkills.added.map((s) => s.name),
      removed: topSkills.removed.map((s) => s.name),
    },
    jobs: diffRated(
      byName(a.jobRecommendations, readJob),
      byName(b.jobRecommendations, readJob),
    ),
    learningTopics: topics && {
      added: topics.added.map((t) => t.name),
      removed: dropped.filter((name) => !latestSkills.has(name.toLowerCase())),
      addressed: dropped.filter((name) => latestSkills.has(name.toLowerCase())),
    },
  };
}

export function formatDelta(delta: number | null): string {
  if (delta === null) return 'Not recorded';
  if (delta === 0) return 'No change';
  return delta > 0 ? `+${delta}` : `${delta}`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Wording stays neutral: it states direction, never "better" or "worse". */
export function describeComparison(comparison: ProfileComparison): string {
  const sentences = comparison.scores
    .filter((s) => s.delta !== null)
    .map(({ label, before, after, delta }) =>
      delta === 0
        ? `${label} stayed at ${after}.`
        : `${label} went ${delta! > 0 ? 'up' : 'down'} from ${before} to ${after}.`,
    );

  const skills = [comparison.technicalSkills, comparison.softSkills].filter(
    (s): s is RatedChanges => s !== null,
  );
  if (skills.length > 0) {
    const added = skills.reduce((n, s) => n + s.added.length, 0);
    const removed = skills.reduce((n, s) => n + s.removed.length, 0);
    sentences.push(`${plural(added, 'skill')} added, ${removed} removed.`);
  }

  const topics = comparison.learningTopics;
  if (topics) {
    sentences.push(
      `${plural(topics.added.length, 'learning topic')} added, `
        + `${topics.removed.length} removed, ${topics.addressed.length} newly addressed.`,
    );
  }

  return sentences.join(' ') || 'These snapshots have no data in common to compare.';
}
