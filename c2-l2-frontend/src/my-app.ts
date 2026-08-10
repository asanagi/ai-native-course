import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import './my-element.js';

/**
 * The app shell. Renders the page and listens for the custom event
 * dispatched by <my-element> — the "reactive property + event" pair
 * from Lesson 2.2, Segment 4.
 */
@customElement('my-app')
export class MyApp extends LitElement {
  // Shadow DOM-scoped styles: no global CSS, no collisions (Segment 4).
  static styles = css`
    :host {
      display: block;
      max-width: 640px;
      margin: 0 auto;
      padding: 24px;
      font-family: system-ui, sans-serif;
      color: #111827;
    }
    h1 {
      font-size: 1.5rem;
    }
    code {
      background: #f3f4f6;
      padding: 2px 6px;
      border-radius: 4px;
    }
    .event-log {
      color: #6b7280;
      font-size: 0.875rem;
      min-height: 1.25rem;
    }
  `;

  @state()
  private _lastGreeting = '';

  render() {
    return html`
      <h1>AI-Native App Shell</h1>
      <p>
        Lesson 2.2 — Lit + PWA. Edit <code>src/my-element.ts</code> and save:
        the dev server hot-reloads the change.
      </p>

      <my-element name="AI-native dev" @greet=${this._onGreet}></my-element>

      <p class="event-log">${this._lastGreeting}</p>
    `;
  }

  private _onGreet(e: CustomEvent<{ name: string }>) {
    this._lastGreeting = `my-element greeted "${e.detail.name}"`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'my-app': MyApp;
  }
}
