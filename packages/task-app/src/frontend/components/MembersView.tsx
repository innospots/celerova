'use client';

import { Button, Message, Segmented, Statistic, Text } from '@pactor-app/ui/components';
import { DataTable, type DataTableColumn, type DataTableRow, type DataTableTagTone } from '@pactor-pro/components';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type { FieldsFetcher } from '../field-dictionary-utils';

const defaultFetcher: FieldsFetcher = (url, init) => fetch(url, init);

interface MemberRow {
  id: string;
  name: string;
  kind: string;
  role?: string;
}

const ROLE_LABELS: Record<string, string> = {
  owner: '负责人',
  admin: '管理员',
  member: '成员',
  agent: '执行 Bot',
  viewer: '只读成员',
};

const MEMBER_COLUMNS: DataTableColumn[] = [
  { key: 'member', label: '成员', type: 'title', width: 240, fixed: 'left', editable: false },
  { key: 'kind', label: '类型', type: 'tag', width: 110, options: ['人员', 'Bot'], editable: false },
  { key: 'role', label: '角色', type: 'text', width: 150, editable: false },
  { key: 'memberId', label: '成员 ID', type: 'text', width: 200, editable: false },
];

const MEMBER_TONES: Record<string, DataTableTagTone> = { 人员: 'blue', Bot: 'violet' };

export function MembersView(props: { fetcher?: FieldsFetcher; onNavigate?: (to: string) => void }) {
  const fetcher = props.fetcher ?? defaultFetcher;
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [kindFilter, setKindFilter] = useState<'all' | 'user' | 'bot'>('all');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetcher('/api/v1/members');
      const body = (await res.json().catch(() => ({}))) as { members?: MemberRow[]; reason?: string; error?: string };
      if (!res.ok) throw new Error(String(body.reason ?? body.error ?? `HTTP ${res.status}`));
      setMembers(Array.isArray(body.members) ? body.members : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [fetcher]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const user = members.filter((m) => m.kind === 'user').length;
    const bot = members.filter((m) => m.kind === 'bot').length;
    return { total: members.length, user, bot };
  }, [members]);

  const rows = useMemo<DataTableRow[]>(() => {
    return members
      .filter((m) => (kindFilter === 'all' ? true : m.kind === kindFilter))
      .map((m) => ({
        id: m.id,
        member: { title: m.name, subtitle: m.kind === 'bot' ? 'Bot 执行体' : '人类成员' },
        kind: m.kind === 'bot' ? 'Bot' : '人员',
        role: ROLE_LABELS[m.role ?? 'member'] ?? m.role ?? '成员',
        memberId: m.id,
      }));
  }, [kindFilter, members]);

  const goSettings = () => {
    if (props.onNavigate) props.onNavigate('/tasks/settings');
    else window.location.assign('/tasks/settings');
  };

  return (
    <div data-testid="members-view" style={{ display: 'grid', gap: 14, width: '100%', minWidth: 0 }}>
      {error ? <Message content={error} variant="error" /> : null}

      <header data-testid="members-header" className="ledger-page-head app-sticky-head">
        <h1 className="ledger-page-title">成员</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button text="刷新" icon="refresh" size="small" variant="text" className="btn-quiet" onClick={() => void load()} disabled={loading} />
          <Button text="打开设置" icon="settings" size="small" variant="text" className="btn-quiet" onClick={goSettings} />
        </div>
      </header>

      <section data-testid="members-filters" className="ledger-soft-panel app-filter-block" aria-label="成员筛选" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <Segmented
            options={[
              { label: '全部', value: 'all' },
              { label: '人员', value: 'user' },
              { label: 'Bot', value: 'bot' },
            ]}
            value={kindFilter}
            onChange={(v) => setKindFilter(String(v) as 'all' | 'user' | 'bot')}
          />
          <Text size="small" type="secondary">{`当前分类 ${rows.length} 人`}</Text>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div data-testid="members-stat-total" className="ledger-stat-tile" style={{ minWidth: 76, padding: '4px 10px' }}>
            <Statistic title="成员总数" value={stats.total} />
          </div>
          <div data-testid="members-stat-user" className="ledger-stat-tile" style={{ minWidth: 76, padding: '4px 10px' }}>
            <Statistic title="人员" value={stats.user} />
          </div>
          <div data-testid="members-stat-bot" className="ledger-stat-tile" style={{ minWidth: 76, padding: '4px 10px' }}>
            <Statistic title="Bot" value={stats.bot} />
          </div>
        </div>
      </section>

      <div data-testid="members-table" style={{ minWidth: 0 }}>
        <DataTable
          title={loading ? '成员名册（加载中…）' : '成员名册'}
          columns={MEMBER_COLUMNS}
          rows={rows}
          tagTones={MEMBER_TONES}
          editable={false}
          paginate={false}
          emptyState={{ title: '没有匹配的成员', description: '尝试调整类型筛选或搜索关键词。' }}
        />
      </div>
      <Text size="small" type="secondary">提示：点击设置页可维护任务类型字段、标签与状态方案；Bot 执行配置也在设置页完成。</Text>
    </div>
  );
}
