import { track } from 'isle';
import { Empty, Stat } from './parts.tsrx';

type Message = { id: string; from: string; subject: string; unread: boolean };

export function Inbox({ initial }: { initial: Message[] }) @{
  let messages = track(initial);
  let onlyUnread = track(false);
  const unread = track(() => messages.value.filter(m => m.unread).length);
  const markRead = (id: string) => {
    messages.value = messages.value.map(m => m.id === id ? { ...m, unread: false } : m);
  };

  <section class="inbox">
    <div class="toolbar" data-veriss="noshift: toolbar">
      <button type="button" aria-pressed={onlyUnread.value ? 'true' : 'false'} onClick={() => onlyUnread.value = !onlyUnread.value}>Unread only</button>
      <Stat label="Unread" value={unread.value} />
    </div>
    <ul role="list" class="list">
      @for (const m of onlyUnread.value ? messages.value.filter(m => m.unread) : messages.value; index i; key m.id) {
        <li class="item" data-unread={m.unread ? 'true' : 'false'}>
          <span class="subject">{m.from}: {m.subject}</span>
          <button type="button" disabled={!m.unread} onClick={() => markRead(m.id)}>Read</button>
        </li>
      } @empty {
        <li class="item"><Empty /></li>
      }
    </ul>
    <style>
      .toolbar { display: grid; grid-template-columns: minmax(0, 1fr) 160px; gap: 8px; align-items: center; }
      .list {
        display: grid;
        gap: 4px;
        padding: 0;
        list-style: none;
        & .item { display: grid; grid-template-columns: minmax(0, 1fr) 96px; gap: 8px; align-items: center; min-height: 44px; }
      }
      button { min-height: 44px; }
    </style>
  </section>
}
