import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/**
 * A native web component (Lesson 2.2, Segment 4):
 *  - a reactive property (`name`) that re-renders on change
 *  - a custom event (`greet`) dispatched up to the parent
 *  - Shadow DOM-scoped styles
 *
 * What you see in devtools is exactly what runs — no virtual DOM,
 * no framework runtime.
 */
@customElement('my-element')
export class MyElement extends LitElement {
  static styles = css`
    :host {
      display: block;
      padding: 16px;
      border: 1px solid #e5e7eb;
      border-radius: 8px;
    }
    p {
      margin: 0 0 12px;
    }
    button {
      font: inherit;
      padding: 8px 16px;
      border: 0;
      border-radius: 6px;
      background: #2563eb;
      color: #fff;
      cursor: pointer;
    }
    button:hover {
      background: #1d4ed8;
    }
  `;

  /** Reactive: setting it re-renders the template. */
  @property()
  name = 'World';

  render() {
    return html`
      <p>Hello, ${this.name}!</p>
      <button @click=${this._greet}>Greet</button>
    `;
  }

  private _greet() {
    // `composed: true` lets the event cross the Shadow DOM boundary.
    this.dispatchEvent(
      new CustomEvent('greet', {
        detail: { name: this.name },
        bubbles: true,
        composed: true,
      })
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'my-element': MyElement;
  }
}
