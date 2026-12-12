import { LitElement, css, html } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import type { DocumentItem, WorkspaceItem } from './types.js';

const STARTER_WORKSPACES: WorkspaceItem[] = [
  { id: 'ops-runbooks', name: 'Ops Runbooks', description: 'Incident playbooks and deployment checklists' },
  { id: 'compliance', name: 'Compliance Policies', description: 'Security controls and vendor review notes' },
  { id: 'product-specs', name: 'Product Specs', description: 'Architecture decisions and release notes' },
];

const STARTER_DOCS: DocumentItem[] = [
  {
    id: 'doc-1',
    workspaceId: 'ops-runbooks',
    title: 'Edge Rollback Checklist',
    docType: 'runbook',
    excerpt: 'Verify Workers Builds deployment ID, inspect live /api/health, and roll back via Cloudflare Dashboard.',
    updatedAt: 'Today',
  },
  {
    id: 'doc-2',
    workspaceId: 'ops-runbooks',
    title: 'D1 Backup & Migration Policy',
    docType: 'note',
    excerpt: 'Always test migrations with wrangler d1 migrations apply --local before running --remote.',
    updatedAt: 'Yesterday',
  },
  {
    id: 'doc-3',
    workspaceId: 'compliance',
    title: 'Zero-Training Data Guarantee',
    docType: 'policy',
    excerpt: 'Customer documents remain isolated per user_id in Cloudflare D1 and are never used to train public models.',
    updatedAt: '2d ago',
  },
  {
    id: 'doc-4',
    workspaceId: 'product-specs',
    title: 'Single-Worker Routing Contract',
    docType: 'spec',
    excerpt: 'Static marketing pages serve from ./dist while /app/*, /auth/*, and /api/* execute Worker handlers first.',
    updatedAt: '3d ago',
  },
];

@customElement('app-shell')
export class AppShell extends LitElement {
  static styles = css`
    :host {
      display: flex;
      min-height: 100vh;
      font-family: var(--font-sans);
      color: var(--color-text-main);
      background: var(--color-bg-subtle);
    }
    .sidebar {
      width: 260px;
      flex-shrink: 0;
      background: var(--color-nav-bg);
      color: var(--color-nav-text);
      display: flex;
      flex-direction: column;
      padding: 20px 16px;
      gap: 24px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--color-nav-text);
      text-decoration: none;
      font-weight: 700;
      font-size: 16px;
    }
    .brand img { width: 28px; height: 28px; }
    .section-label {
      font-size: 11px;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--color-nav-muted);
      margin: 0 0 8px 8px;
    }
    .ws-list { display: flex; flex-direction: column; gap: 4px; }
    .ws-btn {
      width: 100%;
      text-align: left;
      border: none;
      background: transparent;
      color: var(--color-nav-muted);
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      font: inherit;
      font-size: 14px;
      cursor: pointer;
    }
    .ws-btn:hover { background: hsla(210, 40%, 98%, 0.08); color: var(--color-nav-text); }
    .ws-btn.active {
      background: var(--color-primary);
      color: var(--color-nav-text);
      font-weight: 600;
    }
    .user-footer {
      margin-top: auto;
      padding-top: 14px;
      border-top: 1px solid hsla(215, 20%, 75%, 0.18);
      font-size: 13px;
      color: var(--color-nav-muted);
    }
    .main { flex: 1; display: flex; flex-direction: column; min-width: 0; }
    .topbar {
      height: 56px;
      background: var(--color-bg-base);
      border-bottom: 1px solid var(--color-border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 24px;
    }
    .topbar-left { display: flex; align-items: center; gap: 12px; }
    .menu-btn {
      display: none;
      border: 1px solid var(--color-border);
      background: var(--color-bg-base);
      border-radius: var(--radius-sm);
      padding: 6px 10px;
      cursor: pointer;
    }
    .ws-title { margin: 0; font-size: 17px; font-weight: 700; }
    .badge {
      font-family: var(--font-mono);
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 999px;
      background: var(--color-accent-tint);
      color: var(--color-accent);
      font-weight: 600;
    }
    .content { padding: 24px; display: grid; gap: 16px; max-width: 960px; }
    .ws-desc { margin: 0; color: var(--color-text-muted); font-size: 14px; }
    .doc-card {
      background: var(--color-bg-base);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      padding: 18px 20px;
      box-shadow: var(--shadow-card);
    }
    .doc-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
    .doc-title { margin: 0; font-size: 16px; font-weight: 600; }
    .doc-meta { font-family: var(--font-mono); font-size: 12px; color: var(--color-text-muted); }
    .doc-excerpt { margin: 8px 0 0; color: var(--color-text-muted); font-size: 14px; line-height: 1.5; }
    .backdrop { display: none; }
    @media (max-width: 767px) {
      .menu-btn { display: inline-flex; align-items: center; }
      .sidebar {
        position: fixed;
        inset: 0 auto 0 0;
        z-index: 30;
        transform: translateX(-100%);
        transition: transform 0.2s ease;
      }
      .sidebar.open { transform: translateX(0); }
      .backdrop.open {
        display: block;
        position: fixed;
        inset: 0;
        z-index: 20;
        background: hsla(222, 47%, 11%, 0.5);
      }
    }
  `;

  @state() private activeWorkspaceId = STARTER_WORKSPACES[0].id;
  @state() private drawerOpen = false;

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.drawerOpen) {
      this.drawerOpen = false;
    }
  };

  private onPopState = () => {
    this.syncFromPath();
  };

  connectedCallback() {
    super.connectedCallback();
    this.syncFromPath();
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('popstate', this.onPopState);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('popstate', this.onPopState);
  }

  private syncFromPath() {
    const match = window.location.pathname.match(/^\/app\/workspaces\/([^/]+)/);
    if (match && STARTER_WORKSPACES.some((w) => w.id === match[1])) {
      this.activeWorkspaceId = match[1];
    }
  }

  private selectWorkspace(id: string) {
    this.activeWorkspaceId = id;
    this.drawerOpen = false;
    window.history.pushState({}, '', `/app/workspaces/${id}`);
  }

  render() {
    const active = STARTER_WORKSPACES.find((w) => w.id === this.activeWorkspaceId) ?? STARTER_WORKSPACES[0];
    const docs = STARTER_DOCS.filter((d) => d.workspaceId === active.id);

    return html`
      <div class="backdrop ${this.drawerOpen ? 'open' : ''}" @click=${() => (this.drawerOpen = false)}></div>
      <aside class="sidebar ${this.drawerOpen ? 'open' : ''}" id="app-sidebar">
        <a class="brand" href="/">
          <img src="/brand/brandmark.svg" alt="DocAssistant logo" />
          <span>DocAssistant</span>
        </a>
        <div>
          <p class="section-label">Workspaces</p>
          <div class="ws-list">
            ${STARTER_WORKSPACES.map(
              (ws) => html`
                <button
                  class="ws-btn ${ws.id === active.id ? 'active' : ''}"
                  @click=${() => this.selectWorkspace(ws.id)}
                >
                  ${ws.name}
                </button>
              `,
            )}
          </div>
        </div>
        <div class="user-footer">Preview Shell · Auth in Lesson 2.2</div>
      </aside>
      <div class="main">
        <header class="topbar">
          <div class="topbar-left">
            <button
              class="menu-btn"
              aria-expanded=${String(this.drawerOpen)}
              aria-controls="app-sidebar"
              @click=${() => (this.drawerOpen = !this.drawerOpen)}
            >
              Menu
            </button>
            <h1 class="ws-title">${active.name}</h1>
          </div>
          <span class="badge">${docs.length} docs</span>
        </header>
        <main class="content">
          <p class="ws-desc">${active.description}</p>
          ${docs.map(
            (doc) => html`
              <article class="doc-card">
                <div class="doc-head">
                  <h2 class="doc-title">${doc.title}</h2>
                  <span class="doc-meta">${doc.docType} · ${doc.updatedAt}</span>
                </div>
                <p class="doc-excerpt">${doc.excerpt}</p>
              </article>
            `,
          )}
        </main>
      </div>
    `;
  }
}
