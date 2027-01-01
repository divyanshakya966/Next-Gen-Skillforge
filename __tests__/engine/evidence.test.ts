import { describe, it, expect, vi, afterEach } from 'vitest';
import { runAnalysis } from '../../src/engine';
import { MAX_EVIDENCE_PER_SOURCE, withEvidence } from '../../src/engine/evidence';
import type { ScrapedSource } from '../../src/engine/scrape';
import { detectSkills, findSkillMention, skillId } from '../../src/engine/skills';
import {
  isSkillDataArray,
  isUserProfile,
  MAX_EVIDENCE_PER_SKILL,
  MAX_EXCERPT_CHARS,
  MAX_LABEL_CHARS,
  MAX_TAG_CHARS,
  MAX_TAGS,
  MAX_URL_CHARS,
  sanitizeAnalysis,
} from '../../src/validate';
import type { Env } from '../../src/session';
import type { SkillData, UserProfile } from '../../lib/types';

const env = { SESSION_SECRET: 'x' } as Env;

const repo = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  description: 'A React dashboard',
  language: 'TypeScript',
  topics: ['docker'],
  fork: false,
  html_url: `https://github.com/octo/${name}`,
  pushed_at: '2026-05-01T00:00:00Z',
  stargazers_count: 3,
  forks_count: 1,
  ...extra,
});

/** Answers every adapter request locally; nothing leaves the process. */
function stubFetch(repos: unknown[] = [repo('app')]) {
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    if (input === 'https://api.github.com/users/octo') {
      return Response.json({ name: 'Octo', bio: 'I mentor Python developers' });
    }
    if (input.startsWith('https://api.github.com/users/octo/repos')) return Response.json(repos);
    if (input.startsWith('https://dev.to/api/articles')) {
      return Response.json([{
        title: 'Shipping with Docker',
        tag_list: ['devops'],
        description: 'Notes',
        url: 'https://dev.to/octo/docker',
        published_at: '2026-04-02T00:00:00Z',
      }]);
    }
    if (input === 'https://octo.example/') {
      return new Response('<title>Octo portfolio</title><body>I write GraphQL services.</body>');
    }
    throw new Error(`unexpected request: ${input}`);
  }));
}

afterEach(() => vi.unstubAllGlobals());

const analyse = async () => {
  const { profile } = await runAnalysis(env, {
    links: {
      github: 'https://github.com/octo',
      devto: 'https://dev.to/octo',
      portfolio: 'https://octo.example/',
    },
    resumeText: 'Led a team building Kubernetes tooling in Python for two years.',
    resumeFileName: 'cv.txt',
  });
  return profile;
};

const find = (profile: UserProfile, id: string): SkillData =>
  [...profile.technicalSkills, ...profile.softSkills].find((s) => s.id === id)!;

describe('adapter evidence capture', () => {
  it('keeps repo context from GitHub', async () => {
    stubFetch();
    const react = find(await analyse(), 'react');

    expect(react.category).toBe('technical');
    expect(react.evidence).toEqual([{
      source: 'github',
      kind: 'artifact',
      excerpt: 'app. A React dashboard. TypeScript. docker',
      title: 'app',
      url: 'https://github.com/octo/app',
      observedAt: '2026-05-01T00:00:00Z',
      repo: {
        name: 'app',
        description: 'A React dashboard',
        language: 'TypeScript',
        topics: ['docker'],
        fork: false,
        stars: 3,
        forks: 1,
      },
    }]);
  });

  it('records articles, pages and resume lines with their own kind', async () => {
    stubFetch();
    const profile = await analyse();

    expect(find(profile, 'docker').evidence).toContainEqual(expect.objectContaining({
      source: 'devto',
      kind: 'writing',
      title: 'Shipping with Docker',
      tags: ['devops'],
      url: 'https://dev.to/octo/docker',
      observedAt: '2026-04-02T00:00:00Z',
    }));
    expect(find(profile, 'graphql').evidence).toEqual([expect.objectContaining({
      source: 'portfolio',
      kind: 'claim',
      title: 'Octo portfolio',
      url: 'https://octo.example/',
    })]);
    expect(find(profile, 'kubernetes').evidence).toEqual([{
      source: 'resume',
      kind: 'claim',
      excerpt: 'Led a team building Kubernetes tooling in Python for two years.',
    }]);
    expect(find(profile, 'leadership').category).toBe('soft');
  });

  it('does not turn the adapter\'s own filler text into evidence', async () => {
    stubFetch();
    // "Git" is only matched by the "GitHub skills languages" label the adapter adds.
    expect(find(await analyse(), 'git').evidence).toEqual([]);
  });

  it('marks forks as activity and lists own repos first', async () => {
    stubFetch([repo('forked', { fork: true }), repo('mine')]);
    const evidence = find(await analyse(), 'react').evidence!;

    expect(evidence.map((e) => [e.title, e.kind])).toEqual([['mine', 'artifact'], ['forked', 'activity']]);
  });

  it('drops links that are not http(s)', async () => {
    stubFetch([repo('app', { html_url: 'javascript:alert(1)' })]);
    expect(find(await analyse(), 'react').evidence![0].url).toBeUndefined();
  });

  it('produces a profile that passes validation', async () => {
    stubFetch();
    expect(isUserProfile(await analyse())).toBe(true);
  });
});

describe('AI path', () => {
  it('finds evidence and stable ids for aliased names', async () => {
    const names = ['React.js', 'Node.js', 'PostgreSQL', 'Mongo', 'C#'];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (input !== 'https://api.openai.com/v1/chat/completions') throw new Error(`unexpected request: ${input}`);
      const content = JSON.stringify({
        technicalSkills: names.map((name) => ({ name, score: 80 })),
        softSkills: [],
      });
      return Response.json({ choices: [{ message: { content } }] });
    }));

    const { profile, engine } = await runAnalysis({ ...env, OPENAI_API_KEY: 'test' }, {
      links: {},
      resumeText: 'Built a React app on Node with Postgres, MongoDB and a C# service.',
    });

    expect(engine).toBe('ai');
    expect(profile.technicalSkills.map((s) => [s.skill, s.id, s.evidence!.length])).toEqual([
      ['React.js', 'react', 1],
      ['Node.js', 'node-js', 1],
      ['PostgreSQL', 'sql', 1],
      ['Mongo', 'mongodb', 1],
      ['C#', 'c-sharp-net', 1],
    ]);
  });
});

describe('evidence bounds', () => {
  const long = `${'filler '.repeat(400)}React ${'filler '.repeat(400)}`;
  const sources: ScrapedSource[] = ['a', 'b', 'c', 'd'].map((source) => ({
    source,
    url: `https://${source}.example/`,
    title: 't'.repeat(500),
    text: '',
    items: Array.from({ length: 20 }, () => ({ kind: 'claim' as const, text: long })),
  }));
  const [react] = withEvidence(detectSkills('React').technical, 'technical', sources);

  it('caps records overall and per source, keeping every source', () => {
    const used = react.evidence!.map((e) => e.source);
    expect(used).toHaveLength(MAX_EVIDENCE_PER_SKILL);
    expect(new Set(used).size).toBe(4);
    for (const source of used) {
      expect(used.filter((s) => s === source).length).toBeLessThanOrEqual(MAX_EVIDENCE_PER_SOURCE);
    }
  });

  it('quotes a short window around the match', () => {
    const { excerpt } = react.evidence![0];
    expect(excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT_CHARS);
    expect(excerpt).toContain('React');
  });

  it('does not depend on the order sources finished fetching', () => {
    const [reversed] = withEvidence(detectSkills('React').technical, 'technical', [...sources].reverse());
    expect(reversed).toEqual(react);
  });

  it('clips every adapter field to what validation accepts', () => {
    const huge = 'x'.repeat(1000);
    const item = {
      kind: 'artifact' as const,
      text: 'React',
      title: huge,
      url: `https://x.example/${huge}`,
      observedAt: huge,
      tags: Array(20).fill(huge),
      repo: {
        name: huge, description: huge, language: huge,
        topics: Array(20).fill(huge), fork: false, stars: 1, forks: 1,
      },
    };
    const [skill] = withEvidence(detectSkills('React').technical, 'technical', [
      { source: 'github', url: '', title: '', text: '', items: [item] },
    ]);

    expect(skill.evidence![0].repo!.language).toHaveLength(MAX_LABEL_CHARS);
    expect(skill.evidence![0].observedAt).toHaveLength(MAX_LABEL_CHARS);
    expect(isSkillDataArray([{ skill: 'React', value: 1, fullMark: 100, evidence: skill.evidence }])).toBe(true);
  });
});

describe('history size', () => {
  it('still fits ten analyses where every skill has full evidence', () => {
    const word = 'x'.repeat(40);
    const item = {
      kind: 'artifact' as const,
      text: `React ${'word '.repeat(100)}`,
      title: word.repeat(5),
      url: `https://github.com/${word.repeat(5)}`,
      observedAt: '2026-05-01T00:00:00Z',
      repo: {
        name: word.repeat(5), description: word.repeat(5), language: 'TypeScript',
        topics: Array.from({ length: 20 }, () => word), fork: false, stars: 1, forks: 1,
      },
    };
    const sources = ['a', 'b', 'c'].map((source) => ({ source, url: '', title: '', text: '', items: [item, item] }));
    // A profile holds at most 12 technical and 6 soft skills.
    const skills = withEvidence(Array(18).fill(detectSkills('React').technical[0]), 'technical', sources);
    const history = Array(10).fill(skills);

    expect(new TextEncoder().encode(JSON.stringify(history)).byteLength).toBeLessThan(900_000);
  });
});

describe('skillId', () => {
  it('stays stable for dictionary skills', () => {
    const ids = ['JavaScript', 'Next.js', 'C#/.NET', 'C++', 'CI/CD', 'Data Structures & Algorithms', 'Cypress/Playwright'];
    expect(ids.map(skillId)).toEqual([
      'javascript', 'next-js', 'c-sharp-net', 'c-plus-plus', 'ci-cd', 'data-structures-algorithms', 'cypress-playwright',
    ]);
  });

  it('maps the spellings the AI path produces to the same id', () => {
    expect(['CICD', 'C.NET', 'Vue.js', 'node.js'].map(skillId)).toEqual(['ci-cd', 'c-sharp-net', 'vue', 'node-js']);
  });

  it.each([
    ['React.js', 'React'],
    ['Node', 'Node.js'],
    ['PostgreSQL', 'SQL'],
    ['Mongo', 'MongoDB'],
    ['C#', 'C#/.NET'],
  ])('gives the alias %s the id of %s', (alias, canonical) => {
    expect(skillId(alias)).toBe(skillId(canonical));
    expect(findSkillMention(`A ${alias} app`, alias, 'technical')).toBe(2);
  });

  it('prefers a dictionary name over another skill\'s alias', () => {
    expect(skillId('Pandas')).toBe('pandas');
  });

  it('does not confuse C with C# or C++', () => {
    expect(['C', 'C#', 'C++'].map(skillId)).toEqual(['c', 'c-sharp-net', 'c-plus-plus']);
  });
});

describe('stored profiles', () => {
  const record = { source: 'github', kind: 'artifact', excerpt: 'x' };
  const bareRepo = { name: 'app', topics: [], fork: false, stars: 0, forks: 0 };
  const profile = (skill: Record<string, unknown>) => ({
    links: { github: '', linkedin: '', resume: '', twitter: '', portfolio: '', devto: '' },
    technicalSkills: [{ skill: 'React', value: 94, fullMark: 100, ...skill }],
    softSkills: [],
    jobRecommendations: [],
    aiSummary: {
      overview: '', strengths: [], gaps: [], industryRelevanceScore: 1,
      atsScore: 1, atsFeedback: [], industryInsights: '', topSkills: [],
    },
    learningPath: [],
  });

  it('accepts evidence at the limits', () => {
    expect(isUserProfile(profile({
      evidence: Array(MAX_EVIDENCE_PER_SKILL).fill({
        ...record, excerpt: 'x'.repeat(MAX_EXCERPT_CHARS), repo: bareRepo,
      }),
    }))).toBe(true);
  });

  it('still accepts a profile saved before evidence existed', () => {
    const legacy = profile({});
    expect(sanitizeAnalysis({ signature: 's', profile: legacy })?.profile).toEqual(legacy);
  });

  it.each<[string, Record<string, unknown>]>([
    ['a script link', { evidence: [{ source: 'github', kind: 'artifact', excerpt: 'x', url: 'javascript:alert(1)' }] }],
    ['an unknown kind', { evidence: [{ source: 'github', kind: 'proof', excerpt: 'x' }] }],
    ['evidence that is not a list', { evidence: 'x' }],
    ['a bad category', { category: 'other' }],
    ['too many records', { evidence: Array(MAX_EVIDENCE_PER_SKILL + 1).fill(record) }],
    ...Object.entries({
      'a long source': { source: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'a long excerpt': { excerpt: 'x'.repeat(MAX_EXCERPT_CHARS + 1) },
      'a long title': { title: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'a long URL': { url: `https://x.example/${'x'.repeat(MAX_URL_CHARS)}` },
      'a long date': { observedAt: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'too many tags': { tags: Array(MAX_TAGS + 1).fill('x') },
      'a long tag': { tags: ['x'.repeat(MAX_TAG_CHARS + 1)] },
    }).map(([label, field]): [string, Record<string, unknown>] => [label, { evidence: [{ ...record, ...field }] }]),
    ...Object.entries({
      'a long repo name': { name: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'a long repo description': { description: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'a long repo language': { language: 'x'.repeat(MAX_LABEL_CHARS + 1) },
      'too many topics': { topics: Array(MAX_TAGS + 1).fill('x') },
      'a long topic': { topics: ['x'.repeat(MAX_TAG_CHARS + 1)] },
    }).map(([label, field]): [string, Record<string, unknown>] => [label, { evidence: [{ ...record, repo: { ...bareRepo, ...field } }] }]),
  ])('rejects %s', (_, skill) => {
    expect(isUserProfile(profile(skill))).toBe(false);
  });
});
