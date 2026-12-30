import type { LobbyInfo, OnlineInfo } from '../net/protocol';
import type { OnlineGame } from '../net/OnlineGame';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = ''
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(text: string, className: string, onClick: () => void): HTMLButtonElement {
  const b = el('button', className, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** The screens before an online game: looking for a table, and the lobby. */
export class OnlinePanel {
  public readonly root = el('div', 'wrap online is-hidden');
  private drawn = '';

  constructor(
    private readonly actions: Pick<OnlineGame, 'setOptions' | 'start'> & { leave: () => void }
  ) {}

  public update(online: OnlineInfo | undefined): void {
    const show = online !== undefined && online.stage !== 'game';
    this.root.classList.toggle('is-hidden', !show);
    // Redraw only on change: a click must not land on a button that was just replaced
    const key = show ? JSON.stringify(online) : '';
    if (key === this.drawn) return;
    this.drawn = key;
    if (!show) {
      this.root.replaceChildren();
      return;
    }
    const lobby = online.lobby;
    if (!lobby || online.reconnecting) {
      const text = online.reconnecting
        ? 'Reconnecting…'
        : online.stage === 'finding'
          ? 'Looking for a table…'
          : 'Opening the table…';
      const panel = el('div', 'panel online-wait');
      panel.append(el('h3', '', text), this.leaveButton('Cancel'));
      this.root.replaceChildren(panel);
      return;
    }
    this.root.replaceChildren(...(lobby.isPublic ? [this.publicLobby(lobby)] : this.friendsLobby(lobby)));
  }

  private leaveButton(text = 'Leave'): HTMLButtonElement {
    return button(text, 'btn sec', () => this.actions.leave());
  }

  private people(lobby: LobbyInfo, seats: number): HTMLElement {
    const strip = el('div', 'strip');
    for (const p of lobby.players) {
      const card = el('div', 'pl');
      const name = el('div', 'n');
      name.append(el('span', 'dot'), p.you ? `${p.name} (You)` : p.name);
      card.append(name, el('div', 's', p.away ? 'Reconnecting…' : p.host ? '★ Host' : 'Player'));
      strip.append(card);
    }
    for (let i = lobby.players.length; i < seats; i++) {
      const card = el('div', 'pl is-open');
      card.append(el('div', 'n', 'Open seat'), el('div', 's', 'A bot, unless someone joins'));
      strip.append(card);
    }
    return strip;
  }

  private publicLobby(lobby: LobbyInfo): HTMLElement {
    const panel = el('div', 'panel');
    const s = lobby.startsIn ?? 0;
    const row = el('div', 'row');
    row.append(this.leaveButton());
    panel.append(
      el('h3', '', `Starting in ${s} ${s === 1 ? 'second' : 'seconds'}`),
      this.people(lobby, 4),
      el('p', 'online-hint', 'Starts sooner if six people join.'),
      row
    );
    return panel;
  }

  private friendsLobby(lobby: LobbyInfo): HTMLElement[] {
    const isHost = lobby.players.some((p) => p.you && p.host);

    const invite = el('div', 'panel online-invite');
    const link = `${location.origin}${location.pathname}?table=${lobby.code}`;
    const copy = button('Copy Link', 'btn', () => {
      navigator.clipboard.writeText(link).then(
        () => (copy.textContent = 'Copied'),
        () => window.prompt('Copy this link:', link)
      );
    });
    copy.dataset.action = 'copy-link';
    const code = el('span', 'online-code', lobby.code);
    code.dataset.field = 'table-code';
    invite.append(el('span', 'lab', 'TABLE CODE'), code, copy);

    const players = el('div', 'panel');
    players.append(
      el('h3', '', `Players (${lobby.players.length} of ${lobby.size})`),
      this.people(lobby, lobby.size)
    );

    const settings = el('div', 'panel');
    settings.append(el('h3', '', 'Case Settings'));
    if (isHost) {
      const row = el('div', 'online-settings');
      row.append(
        this.choice('Seats', String(lobby.size), [3, 4, 5, 6].filter((n) => n >= lobby.players.length).map((n) => [String(n), String(n)]), (v) =>
          this.actions.setOptions({ size: Number(v) })
        ),
        this.choice('Mode', lobby.mode, [['team', 'Team'], ['ffa', 'Free-for-all']], (v) =>
          this.actions.setOptions({ mode: v === 'ffa' ? 'ffa' : 'team' })
        ),
        this.choice('Roles', String(lobby.rolesOn), [['true', 'On'], ['false', 'Off']], (v) =>
          this.actions.setOptions({ rolesOn: v === 'true' })
        ),
        this.choice('Rounds', String(lobby.maxRounds), [6, 8, 10, 12].map((n) => [String(n), String(n)]), (v) =>
          this.actions.setOptions({ maxRounds: Number(v) })
        )
      );
      settings.append(row);
    } else {
      settings.append(
        el(
          'p',
          'online-hint',
          `${lobby.mode === 'team' ? 'Team' : 'Free-for-all'}, roles ${lobby.rolesOn ? 'on' : 'off'}, ${lobby.maxRounds} rounds. Waiting for the host to start.`
        )
      );
    }
    const row = el('div', 'row');
    row.append(this.leaveButton());
    if (isHost) {
      const start = button('Start Game', 'btn online-start', () => this.actions.start());
      start.dataset.action = 'start-online';
      row.append(start);
    }
    settings.append(row);
    return [invite, players, settings];
  }

  private choice(
    label: string,
    value: string,
    options: string[][],
    onChange: (value: string) => void
  ): HTMLElement {
    const wrap = el('label', 'online-choice', label);
    const select = el('select');
    for (const [v, text] of options) select.append(new Option(text, v, false, v === value));
    select.addEventListener('change', () => onChange(select.value));
    wrap.append(select);
    return wrap;
  }
}
