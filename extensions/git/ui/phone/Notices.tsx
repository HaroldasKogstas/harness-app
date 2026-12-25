import type { GitUi } from '../Page.tsx';
import { commitDate } from '../CommitList.tsx';
import { waitTexts } from '../dialog/texts.ts';

export function Notices({ api, onClose }: { api: GitUi; onClose(): void }) {
  const data = api.useData('githubNotices');
  return (
    <api.Sheet label="GitHub notifications" title="GitHub notifications" onClose={onClose}>
      {data === undefined || (!data.on && data.off === null) ? (
        <api.Wait text={waitTexts.github} className="px-4 py-3" />
      ) : !data.on || data.rows.length === 0 ? (
        <p className="px-4 py-3 text-md text-faint">{data.on ? 'No notifications.' : data.off}</p>
      ) : (
        data.rows.map((row) => (
          <api.SheetRow
            key={row.id}
            icon={<span aria-label={row.unread ? 'Unread' : undefined} role={row.unread ? 'img' : undefined} className={`size-2 rounded-full ${row.unread ? 'bg-acc' : ''}`} />}
            label={row.title}
            detail={`${row.repo} · ${row.kind} · ${commitDate(row.time)}`}
            off={row.url === null}
            onSelect={() => {
              if (row.url !== null) window.open(row.url, '_blank');
              onClose();
            }}
          />
        ))
      )}
    </api.Sheet>
  );
}
