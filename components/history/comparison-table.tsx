import {
  formatDelta,
  type NameChanges,
  type ProfileComparison,
  type RatedChanges,
} from '@/lib/compare';

interface Row {
  name: string;
  before: string | number;
  after: string | number;
  change: string;
}

const NONE = '—';

function ratedRows(changes: RatedChanges | null): Row[] | null {
  if (!changes) return null;
  return [
    ...changes.added.map((s) => ({
      name: s.name, before: NONE, after: s.value ?? 'Listed', change: 'Added',
    })),
    ...changes.removed.map((s) => ({
      name: s.name, before: s.value ?? 'Listed', after: NONE, change: 'Removed',
    })),
    ...changes.changed.map((s) => ({
      name: s.name,
      before: s.before ?? 'Not recorded',
      after: s.after ?? 'Not recorded',
      change: formatDelta(s.delta),
    })),
  ];
}

function nameRows(changes: (NameChanges & { addressed?: string[] }) | null): Row[] | null {
  if (!changes) return null;
  return [
    ...changes.added.map((name) => ({ name, before: NONE, after: 'Listed', change: 'Added' })),
    ...changes.removed.map((name) => ({ name, before: 'Listed', after: NONE, change: 'Removed' })),
    ...(changes.addressed ?? []).map((name) => ({
      name, before: 'Listed', after: NONE, change: 'Addressed',
    })),
  ];
}

export function ComparisonTable({ comparison }: { comparison: ProfileComparison }) {
  const sections: [string, Row[] | null][] = [
    ['Scores', comparison.scores.map((s) => ({
      name: s.label,
      before: s.before ?? NONE,
      after: s.after ?? NONE,
      change: formatDelta(s.delta),
    }))],
    ['Technical skills', ratedRows(comparison.technicalSkills)],
    ['Soft skills', ratedRows(comparison.softSkills)],
    ['Top skills', nameRows(comparison.topSkills)],
    ['Job matches (match %)', ratedRows(comparison.jobs)],
    ['Learning topics', nameRows(comparison.learningTopics)],
  ];

  return (
    <table className="w-full table-fixed border-collapse text-left text-xs sm:text-sm">
      <caption className="sr-only">Changes between the earlier and later analysis</caption>
      <thead>
        <tr className="border-b border-border text-muted-foreground">
          <th scope="col" className="w-2/5 py-2 pr-2 font-medium">Item</th>
          <th scope="col" className="w-[18%] py-2 pr-2 font-medium">Earlier</th>
          <th scope="col" className="w-[18%] py-2 pr-2 font-medium">Later</th>
          <th scope="col" className="py-2 font-medium">Change</th>
        </tr>
      </thead>
      {sections.map(([title, rows]) => (
        <tbody key={title}>
            <tr className="border-b border-border">
              <th scope="rowgroup" colSpan={4} className="pb-1 pt-4 font-bold">
                {title}
              </th>
            </tr>
            {!rows?.length ? (
              <tr className="border-b border-border">
                <td colSpan={4} className="py-2 text-muted-foreground">
                  {rows ? 'No changes.' : 'Not recorded in one of these snapshots.'}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={`${row.change}-${row.name}`} className="border-b border-border align-top">
                  <th scope="row" className="break-words py-2 pr-2 font-normal">{row.name}</th>
                  <td className="break-words py-2 pr-2">{row.before}</td>
                  <td className="break-words py-2 pr-2">{row.after}</td>
                  <td className="break-words py-2 font-medium">{row.change}</td>
                </tr>
              ))
            )}
        </tbody>
      ))}
    </table>
  );
}
