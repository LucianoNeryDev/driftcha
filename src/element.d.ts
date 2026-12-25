import type { Driftcha, DriftchaMessages, FailInfo, StageChangeInfo, SuccessResult } from './index.js';

/**
 * `<driftcha-widget>`, a form control. Importing `driftcha/element` registers it.
 *
 * Attributes: `endpoint` (default `/api`), `action`, `name` (default `driftcha-token`),
 * `required`, `local` (browser-only mode), `lang`, `theme`, `autofocus`,
 * `alternative-href`, `alternative-label`.
 */
export class DriftchaElement extends HTMLElement {
  /** The underlying widget; `null` while the element is not in a document. */
  readonly widget: Driftcha | null;
  /** The pass token while it is valid, else `''`. */
  readonly value: string;
  readonly solved: boolean;
  /** Form field name of the token. */
  name: string;
  required: boolean;
  /** UI strings that override those of the element's language. */
  get messages(): Partial<DriftchaMessages>;
  set messages(messages: Partial<DriftchaMessages>);
  readonly form: HTMLFormElement | null;
  readonly type: string;
  readonly validity: ValidityState;
  readonly validationMessage: string;
  readonly willValidate: boolean;
  checkValidity(): boolean;
  reportValidity(): boolean;
  /** Starts over with a fresh session. Focuses the code field unless `focus` is `false`. */
  restart(options?: { focus?: boolean }): void;
}

declare global {
  interface HTMLElementTagNameMap {
    'driftcha-widget': DriftchaElement;
  }
  interface HTMLElementEventMap {
    'driftcha-success': CustomEvent<SuccessResult>;
    'driftcha-expire': CustomEvent<{ challengeId: string }>;
    'driftcha-fail': CustomEvent<FailInfo>;
    'driftcha-stagechange': CustomEvent<StageChangeInfo>;
  }
}
