import { describe, it, expect } from 'vitest';
import {
  compareProfiles,
  describeComparison,
  formatDelta,
  isComparable,
} from '../../lib/compare';

const skill = (name: string, value: number) => ({ skill: name, value, fullMark: 100 });

const before = {
  technicalSkills: [skill('React', 60), skill('jQuery', 40)],
  softSkills: [skill('Communication', 70)],
  jobRecommendations: [{ title: 'Frontend Developer', company: 'Acme', matchPercentage: 80 }],
  aiSummary: { industryRelevanceScore: 70, atsScore: 65, topSkills: ['React', 'jQuery'] },
  learningPath: [{ topic: 'Docker' }, { topic: 'Web Security' }],
};

const after = {
  technicalSkills: [skill('react', 75), skill('Docker', 50)],
  softSkills: [skill('Communication', 70)],
  jobRecommendations: [
    { title: 'Frontend Developer', company: 'Acme', matchPercentage: 72 },
    { title: 'DevOps Engineer', company: 'Globex', matchPercentage: 60 },
  ],
  aiSummary: { industryRelevanceScore: 75, atsScore: 58, topSkills: ['React', 'Docker'] },
  learningPath: [{ topic: 'System Design' }],
};

describe('compareProfiles', () => {
  const result = compareProfiles(before, after);

  it('computes positive and negative score deltas', () => {
    expect(result.scores.map((s) => s.delta)).toEqual([5, -7, 1]);
  });

  it('finds added, removed and changed skills ignoring case', () => {
    expect(result.technicalSkills).toEqual({
      added: [{ name: 'Docker', value: 50 }],
      removed: [{ name: 'jQuery', value: 40 }],
      changed: [{ name: 'react', before: 60, after: 75, delta: 15 }],
    });
    expect(result.softSkills).toEqual({ added: [], removed: [], changed: [] });
    expect(result.topSkills).toEqual({ added: ['Docker'], removed: ['jQuery'] });
  });

  it('tracks role changes', () => {
    expect(result.jobs?.added).toEqual([{ name: 'DevOps Engineer at Globex', value: 60 }]);
    expect(result.jobs?.changed[0]).toMatchObject({ before: 80, after: 72, delta: -8 });
  });

  it('separates addressed topics from removed ones', () => {
    expect(result.learningTopics).toEqual({
      added: ['System Design'],
      removed: ['Web Security'],
      addressed: ['Docker'],
    });
  });

  it.each([[{}], [null], ['junk'], [{ aiSummary: null, technicalSkills: 'x' }]])(
    'does not crash on legacy or empty profile %j',
    (legacy) => {
      const diff = compareProfiles(legacy, after);
      expect(diff.scores.every((s) => s.delta === null)).toBe(true);
      expect(diff.technicalSkills).toBeNull();
      expect(diff.learningTopics).toBeNull();
      expect(describeComparison(diff)).toContain('no data in common');
    },
  );

  it('skips malformed list items', () => {
    const diff = compareProfiles(
      { technicalSkills: [null, {}, { skill: 'Go' }] },
      { technicalSkills: [skill('Go', 50)] },
    );
    expect(diff.technicalSkills).toEqual({
      added: [],
      removed: [],
      changed: [{ name: 'Go', before: null, after: 50, delta: null }],
    });
  });

  it('keeps a job with a missing match percentage as unknown', () => {
    const diff = compareProfiles(
      { jobRecommendations: [{ title: 'Developer', matchPercentage: 80 }] },
      { jobRecommendations: [{ title: 'Developer' }] },
    );
    expect(diff.jobs?.changed).toEqual([
      { name: 'Developer', before: 80, after: null, delta: null },
    ]);
  });
});

describe('wording', () => {
  it('states direction neutrally', () => {
    const text = describeComparison(compareProfiles(before, after));
    expect(text).toContain('ATS score went down from 65 to 58.');
    expect(text).toContain('Industry relevance went up from 70 to 75.');
    expect(text).not.toMatch(/improv|better|worse/i);
  });

  it('signs deltas in text', () => {
    expect([5, -5, 0, null].map(formatDelta)).toEqual(['+5', '-5', 'No change', 'Not recorded']);
  });

  it('recognises profiles with something to compare', () => {
    expect(isComparable({ learningPath: [] })).toBe(true);
    expect(isComparable({})).toBe(false);
    expect(isComparable(undefined)).toBe(false);
  });
});
