'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useToast } from '@/components/ui/toast';
import { apiGet, apiDelete, apiPost } from '@/lib/api-client';
import type { UserProfile } from '@/lib/types';
import { Card, CardHeader, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { ProgressWithLabel } from '@/components/ui/progress';
import { SkeletonCard } from '@/components/ui/skeleton';
import {
  TrendingUp,
  FileText,
  BarChart3,
  Users,
  RefreshCw,
  AlertCircle,
  Upload,
  Download,
  ArrowRight,
  Sparkles,
  BookOpen,
  History,
  Check,
} from 'lucide-react';
import { describeComparison, type ProfileComparison } from '@/lib/compare';
import { ComparisonTable } from '@/components/history/comparison-table';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

interface HistoryItem {
  index: number;
  createdAt: string | null;
  overview: string;
  atsScore: number | null;
  industryRelevanceScore: number | null;
  jobMatches: number;
  current: boolean;
}

function formatHistoryDate(value: string | null): string {
  if (!value) return 'Unknown date';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

function formatRelativeTime(value: string | null, now: number = Date.now()): string {
  if (!value) return 'Unknown date';
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return 'Unknown date';
  const seconds = Math.round((time - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of RELATIVE_UNITS) {
    if (Math.abs(seconds) >= size) return rtf.format(Math.trunc(seconds / size), unit);
  }
  return rtf.format(0, 'second');
}

export default function DashboardPage() {
  const { toast } = useToast();
  const router = useRouter();
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState(false);
  const [restoringIndex, setRestoringIndex] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [comparison, setComparison] = useState<ProfileComparison | null>(null);
  const [comparing, setComparing] = useState(false);
  const [compareError, setCompareError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [savedProfile, setSavedProfile] = useState<UserProfile | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>('light');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fetchSeqRef = useRef(0);
  const compareSeqRef = useRef(0);
  const historyHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const savedProfileRef = useRef<UserProfile | null>(null);
  const clearButtonContainerRef = useRef<HTMLDivElement | null>(null);
  const confirmGroupRef = useRef<HTMLDivElement | null>(null);
  const refreshButtonContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldRestoreFocusRef = useRef(false);
  const shouldFocusRefreshRef = useRef(false);

  useEffect(() => {
    savedProfileRef.current = savedProfile;
  }, [savedProfile]);

  useEffect(() => {
    const readTheme = () => {
      setUiTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
    };
    readTheme();
    const observer = new MutationObserver(readTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (confirmingDelete) {
      confirmGroupRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    } else if (shouldRestoreFocusRef.current) {
      clearButtonContainerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      shouldRestoreFocusRef.current = false;
    } else if (shouldFocusRefreshRef.current) {
      refreshButtonContainerRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      shouldFocusRefreshRef.current = false;
    }
  }, [confirmingDelete]);

  const fetchSession = useCallback(async (): Promise<boolean> => {
    const seq = ++fetchSeqRef.current;
    const analysisResp = await apiGet('/api/session/analysis');
    if (seq !== fetchSeqRef.current) return false;

    const analysis = (analysisResp as {
      analysis?: { profile?: UserProfile } | null;
      stale?: boolean;
    })?.analysis;

    const nextProfile = analysis?.profile ?? null;
    const prevProfile = savedProfileRef.current;

    if (!nextProfile || (prevProfile && JSON.stringify(prevProfile) !== JSON.stringify(nextProfile))) {
      setConfirmingDelete(false);
    }

    savedProfileRef.current = nextProfile;
    setSavedProfile(nextProfile);
    return true;
  }, []);

  const resetComparison = useCallback(() => {
    compareSeqRef.current += 1;
    setSelected([]);
    setComparison(null);
    setCompareError(null);
    setComparing(false);
  }, []);

  const fetchHistory = useCallback(async () => {
    // Indexes can shift between loads, so an old selection may point elsewhere.
    resetComparison();
    setHistoryLoading(true);
    setHistoryError(false);
    try {
      const data = (await apiGet('/api/session/history')) as { history?: HistoryItem[] };
      setHistory(data.history ?? []);
    } catch {
      setHistoryError(true);
    } finally {
      setHistoryLoading(false);
    }
  }, [resetComparison]);

  const runComparison = async (picked: number[]) => {
    const seq = ++compareSeqRef.current;
    setComparison(null);
    setCompareError(null);
    setComparing(picked.length === 2);
    if (picked.length !== 2) return;
    // History is newest first, so the higher index is the earlier snapshot.
    const [latest, baseline] = [...picked].sort((a, b) => a - b);
    const savedAt = (index: number) =>
      history.find((item) => item.index === index)?.createdAt ?? '';
    const query = new URLSearchParams({
      baseline: String(baseline),
      latest: String(latest),
      baselineAt: savedAt(baseline),
      latestAt: savedAt(latest),
    });
    try {
      const data = (await apiGet(
        `/api/session/history/compare?${query}`,
      )) as { comparison: ProfileComparison };
      if (seq === compareSeqRef.current) setComparison(data.comparison);
    } catch (error) {
      if (seq === compareSeqRef.current && (error as { status?: number }).status === 409) {
        toast({ title: 'History changed', description: (error as Error).message });
        historyHeadingRef.current?.focus();
        fetchHistory();
      } else if (seq === compareSeqRef.current) {
        setCompareError(error instanceof Error ? error.message : 'Unable to compare.');
      }
    } finally {
      if (seq === compareSeqRef.current) setComparing(false);
    }
  };

  const toggleCompare = (index: number) => {
    const picked = selected.includes(index)
      ? selected.filter((i) => i !== index)
      : [...selected, index].slice(-2);
    setSelected(picked);
    runComparison(picked);
  };

  useEffect(() => {
    fetchSession()
      .catch(() => {})
      .finally(() => setLoading(false));
    fetchHistory();
  }, [fetchSession, fetchHistory]);

  const handleRestore = async (index: number) => {
    if (restoringIndex !== null) return;
    setRestoringIndex(index);
    try {
      await apiPost('/api/session/history/restore', { index });
      router.push('/analysis');
    } catch (error) {
      setRestoringIndex(null);
      toast({
        title: 'Restore failed',
        description: error instanceof Error ? error.message : 'Unable to load that analysis.',
        variant: 'destructive',
      });
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const applied = await fetchSession();
      if (!applied) return;
      toast({
        title: 'Session refreshed',
        description: 'Your latest data has been loaded.',
        variant: 'success',
      });
    } catch {
      toast({
        title: 'Refresh failed',
        description: 'Unable to load session data.',
        variant: 'destructive',
      });
    } finally {
      setRefreshing(false);
    }
  };

  const handleCancelDelete = () => {
    if (deleting) return;
    shouldRestoreFocusRef.current = true;
    setConfirmingDelete(false);
  };

  const handleConfirmDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await apiDelete('/api/session/analysis');
      fetchSeqRef.current += 1;
      savedProfileRef.current = null;
      setSavedProfile(null);
      setHistory((prev) => prev.map((h) => (h.current ? { ...h, current: false } : h)));
      shouldFocusRefreshRef.current = true;
      setDeleting(false);
      setConfirmingDelete(false);
      shouldRestoreFocusRef.current = false;
      toast({
        title: 'Analysis cleared',
        variant: 'success',
      });
    } catch {
      setDeleting(false);
      toast({
        title: 'Clear failed',
        variant: 'destructive',
      });
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
        <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  const profile = savedProfile;
  const hasAnalysis = !!profile;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Dashboard</h1>
          <p className="text-sm text-muted-foreground">
            Manage your profile, analysis, and career roadmap.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div ref={refreshButtonContainerRef} className="inline-flex">
            <Button
              onClick={handleRefresh}
              disabled={refreshing || deleting}
              size="sm"
              className="flex items-center gap-2"
            >
              <RefreshCw className={refreshing ? 'animate-spin h-4 w-4' : 'h-4 w-4'} />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </Button>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 mb-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">
                Industry Relevance
              </p>
              <p className="text-3xl font-bold">
                {profile?.aiSummary.industryRelevanceScore ?? 0}%
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
              <TrendingUp className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <ProgressWithLabel
              value={profile?.aiSummary.industryRelevanceScore ?? 0}
              label="Industry demand match"
              showValue={false}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">
                ATS Score
              </p>
              <p className="text-3xl font-bold">
                {profile?.aiSummary.atsScore ?? (profile ? 0 : '—')}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-accent/10 flex items-center justify-center text-accent">
              <FileText className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <ProgressWithLabel
              value={profile?.aiSummary.atsScore ?? 0}
              label={profile ? 'Resume ATS readiness' : 'Upload a resume'}
              showValue={false}
              color="accent"
            />
            {!profile && (
              <p className="mt-2 text-xs text-muted-foreground">
                Upload a resume to generate ATS scoring.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">
                Technical Skills
              </p>
              <p className="text-3xl font-bold">
                {profile?.technicalSkills.length ?? 0}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-secondary flex items-center justify-center text-secondary-foreground">
              <BarChart3 className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Skills detected from your profile
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wider">
                Soft Skills
              </p>
              <p className="text-3xl font-bold">
                {profile?.softSkills.length ?? 0}
              </p>
            </div>
            <div className="h-10 w-10 rounded-lg bg-accent/10 flex items-center justify-center text-accent">
              <Users className="h-5 w-5" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Communication & interpersonal skills
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 sm:grid-cols-3 mb-8">
        <Card className="sm:col-span-2">
          <CardHeader className="pb-4">
            <h2 className="text-lg font-bold">Quick Actions</h2>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="grid gap-4 sm:grid-cols-3">
              <Link
                href="/profile"
                className="flex items-center justify-between rounded-lg border border-input bg-background px-4 py-3 text-sm font-medium text-foreground hover:bg-secondary transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Upload className="h-4 w-4" />
                  Setup Profile
                </span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/analysis"
                className="flex items-center justify-between rounded-lg border border-input bg-background px-4 py-3 text-sm font-medium text-foreground hover:bg-secondary transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  View Analysis
                </span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/report"
                className="flex items-center justify-between rounded-lg border border-input bg-background px-4 py-3 text-sm font-medium text-foreground hover:bg-secondary transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Download className="h-4 w-4" />
                  Download Report
                </span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-4">
            <h2 className="text-lg font-bold">Session</h2>
          </CardHeader>
          <CardContent className="pt-0 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Theme</span>
              <Badge variant="default" className="text-xs px-2 py-1">
                {uiTheme === 'dark' ? 'Dark' : 'Light'}
              </Badge>
            </div>
            {hasAnalysis && (
              !confirmingDelete ? (
                <div ref={clearButtonContainerRef}>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setConfirmingDelete(true)}
                    className="w-full"
                  >
                    <AlertCircle className="h-4 w-4 mr-2" />
                    Clear Analysis
                  </Button>
                </div>
              ) : (
                <div
                  ref={confirmGroupRef}
                  role="group"
                  aria-labelledby="clear-analysis-confirm-label"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      handleCancelDelete();
                    }
                  }}
                  className="rounded-lg border border-destructive/20 bg-destructive/5 p-3 space-y-3"
                >
                  <p id="clear-analysis-confirm-label" className="text-xs text-muted-foreground font-medium">
                    Are you sure? This will delete your saved analysis.
                  </p>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={handleConfirmDelete}
                      isLoading={deleting}
                      disabled={deleting}
                      className="flex-1"
                    >
                      Yes, Clear
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCancelDelete}
                      disabled={deleting}
                      className="flex-1"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )
            )}
          </CardContent>
        </Card>
      </div>

      {hasAnalysis && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader className="pb-4">
              <h2 className="text-lg font-bold">AI Summary</h2>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-sm text-muted-foreground mb-4 line-clamp-3">
                {profile.aiSummary.overview || 'No summary available.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {profile.aiSummary.topSkills.slice(0, 5).map((skill) => (
                  <Badge key={skill} variant="default" className="text-xs">
                    {skill}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-4">
              <h2 className="text-lg font-bold">Job Matches</h2>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-3xl font-bold mb-2">{profile.jobRecommendations.length}</p>
              <p className="text-sm text-muted-foreground mb-4">
                Opportunities matched to your profile.
              </p>
              <Link
                href="/analysis"
                className="text-sm font-medium text-primary underline"
              >
                View all recommendations →
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-4">
              <h2 className="text-lg font-bold">Learning Path</h2>
            </CardHeader>
            <CardContent className="pt-0">
              <p className="text-3xl font-bold mb-2">{profile.learningPath.length}</p>
              <p className="text-sm text-muted-foreground mb-4">
                Steps to close your skill gaps.
              </p>
              <Link
                href="/learning"
                className="text-sm font-medium text-primary underline"
              >
                View learning path →
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      <Card className="mt-6 mb-8">
        <CardHeader className="pb-4">
          <h2
            id="history-heading"
            ref={historyHeadingRef}
            tabIndex={-1}
            className="text-lg font-bold flex items-center gap-2"
          >
            <History className="h-5 w-5" />
            History
          </h2>
          <p id="history-description" className="text-sm text-muted-foreground">
            Only your 10 most recent analyses are kept.{' '}
            {history.length === 1
              ? 'Comparing needs two snapshots, so run another analysis first.'
              : 'Select Compare on two of them to see what changed.'}
          </p>
        </CardHeader>
        <CardContent className="pt-0">
          {historyLoading ? (
            <p className="text-sm text-muted-foreground">Loading history...</p>
          ) : historyError ? (
            <div className="flex items-center justify-between gap-4" role="alert">
              <p className="text-sm text-muted-foreground">Unable to load your history.</p>
              <Button size="sm" variant="outline" onClick={fetchHistory}>
                Retry
              </Button>
            </div>
          ) : history.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No past analyses yet. Your analyses will show up here.
            </p>
          ) : (
            <ol className="divide-y divide-border">
              {history.map((item) => (
                <li
                  key={item.index}
                  className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium flex items-center gap-2">
                      <span title={formatHistoryDate(item.createdAt)}>
                        {formatRelativeTime(item.createdAt)}
                      </span>
                      {item.current && (
                        <Badge variant="default" className="text-xs px-2 py-0.5">
                          Current
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {item.overview || 'No summary available.'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Relevance {item.industryRelevanceScore ?? '—'}% · ATS {item.atsScore ?? '—'} ·{' '}
                      {item.jobMatches} job matches
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRestore(item.index)}
                      disabled={restoringIndex !== null}
                      isLoading={restoringIndex === item.index}
                      aria-label={`View analysis from ${formatRelativeTime(item.createdAt)}`}
                    >
                      View
                    </Button>
                    <Button
                      size="sm"
                      variant={selected.includes(item.index) ? 'secondary' : 'outline'}
                      onClick={() => toggleCompare(item.index)}
                      disabled={history.length < 2}
                      aria-pressed={selected.includes(item.index)}
                      aria-describedby="history-description"
                      aria-label={`Compare analysis from ${formatHistoryDate(item.createdAt)}`}
                    >
                      {selected.includes(item.index) && (
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                      )}
                      Compare
                    </Button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          {history.length > 1 && (
            <div className="mt-4 border-t border-border pt-4">
              <div role="status" className="text-sm">
                {compareError ? (
                  <p>{compareError}</p>
                ) : comparing ? (
                  <p className="text-muted-foreground">Comparing...</p>
                ) : comparison ? (
                  <>
                    <p className="font-medium">
                      From {formatHistoryDate(comparison.baseline.createdAt)} to{' '}
                      {formatHistoryDate(comparison.latest.createdAt)}
                    </p>
                    <p>{describeComparison(comparison)}</p>
                  </>
                ) : (
                  <p className="text-muted-foreground">
                    {selected.length === 1
                      ? '1 of 2 selected. Select one more to compare.'
                      : 'No snapshots selected.'}
                  </p>
                )}
              </div>
              {compareError && (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-2 mr-2"
                  onClick={() => runComparison(selected)}
                >
                  Retry comparison
                </Button>
              )}
              {selected.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="mt-2"
                  onClick={() => {
                    resetComparison();
                    historyHeadingRef.current?.focus();
                  }}
                >
                  Clear selection
                </Button>
              )}
              {comparison && <ComparisonTable comparison={comparison} />}
            </div>
          )}
        </CardContent>
      </Card>

      {!hasAnalysis && (
        <div className="rounded-xl border border-dashed border-border bg-background p-12 text-center">
          <div className="inline-flex items-center justify-center h-16 w-16 rounded-full bg-secondary/50 mb-4">
            <BookOpen className="h-8 w-8 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-bold text-foreground mb-2">No analysis yet</h3>
          <p className="text-muted-foreground max-w-sm mx-auto mb-6">
            Connect your profiles or upload a resume to get AI-powered skill analysis,
            job recommendations, and a personalized learning path.
          </p>
          <Link
            href="/profile"
            className="inline-flex h-10 items-center rounded-md bg-primary text-sm font-medium text-primary-foreground shadow-sm shadow-primary/20 hover:bg-primary-hover transition-colors px-4"
          >
            Set up profile <ArrowRight className="ml-2 h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}