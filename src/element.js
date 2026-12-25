import { Driftcha } from './driftcha.js';
import { createLocalBackend } from './backends/local.js';
import { createServerBackend } from './backends/server.js';
import { LOCALES, matchLocale } from './locales.js';

const DEFAULT_NAME = 'driftcha-token';

/** Attributes that need a new widget when they change. */
const REMOUNT = ['endpoint', 'action', 'local', 'lang', 'alternative-href', 'alternative-label'];

// Importing this module on a server (SSR) must not fail for want of HTMLElement.
const Base = globalThis.HTMLElement ?? class {};

/**
 * `<driftcha-widget>`: the widget as a form control. It submits the pass token under its
 * `name`, blocks the form while `required` and unsolved, and starts over when the form is
 * reset. Importing this module registers it.
 *
 *   <form method="post">
 *     <driftcha-widget endpoint="/api" action="sign-up" required></driftcha-widget>
 *   </form>
 *
 * It renders into itself rather than into a shadow root, so driftcha.css and the page's
 * own --dc-* overrides apply as they do for createDriftcha().
 */
export class DriftchaElement extends Base {
  static formAssociated = true;
  static observedAttributes = [...REMOUNT, 'theme', 'required'];

  #internals;
  #messages = {};
  #widget = null;
  #texts = LOCALES.en;
  #remounting = false;
  #disabled = false;

  constructor() {
    super();
    this.#internals = this.attachInternals();
    this.#internals.role = 'group';
    // Fires right before the browser reports the control: point it at whatever can take
    // the focus now (the code field is disabled while a challenge loads).
    this.addEventListener('invalid', () => this.#validate());
  }

  // ---------------------------------------------------------------- lifecycle

  connectedCallback() {
    // Set before the element was defined, it is a plain property hiding our setter.
    if (Object.prototype.hasOwnProperty.call(this, 'messages')) {
      const { messages } = this;
      delete this.messages;
      this.messages = messages;
    }
    if (!this.#widget) this.#mount(this.hasAttribute('autofocus'));
  }

  disconnectedCallback() {
    // Moving the element disconnects and reconnects it at once; that must not cost
    // the visitor their progress.
    queueMicrotask(() => {
      if (!this.isConnected) this.#unmount();
    });
  }

  connectedMoveCallback() {} // moveBefore(): nothing to do

  attributeChangedCallback(name, before, after) {
    if (before === after || !this.#widget) return;
    if (name === 'required') this.#validate();
    else if (name === 'theme') this.#applyTheme();
    else this.#remount();
  }

  formResetCallback() {
    // The token is most likely spent. An unsolved challenge is still good.
    if (this.solved) this.restart({ focus: false });
  }

  formDisabledCallback(disabled) {
    this.#disabled = disabled;
    if (this.#widget) this.#widget.root.inert = disabled;
  }

  // ---------------------------------------------------------------- API

  /** The underlying Driftcha instance; null while not in a document. */
  get widget() {
    return this.#widget;
  }

  /** The pass token while it is valid, else ''. */
  get value() {
    return this.#widget?.token ?? '';
  }

  get solved() {
    return !!this.#widget?.solved;
  }

  /** The form field name of the token. */
  get name() {
    return this.getAttribute('name') || DEFAULT_NAME;
  }

  set name(name) {
    this.setAttribute('name', name);
  }

  get required() {
    return this.hasAttribute('required');
  }

  set required(on) {
    this.toggleAttribute('required', !!on);
  }

  /** UI strings that override those of the element's language. */
  get messages() {
    return this.#messages;
  }

  set messages(messages) {
    this.#messages = { ...messages };
    if (this.#widget) this.#remount();
  }

  get form() {
    return this.#internals.form;
  }

  get type() {
    return this.localName;
  }

  get validity() {
    return this.#internals.validity;
  }

  get validationMessage() {
    return this.#internals.validationMessage;
  }

  get willValidate() {
    return this.#internals.willValidate;
  }

  checkValidity() {
    return this.#internals.checkValidity();
  }

  reportValidity() {
    return this.#internals.reportValidity();
  }

  restart(options) {
    this.#widget?.restart(options);
  }

  // ---------------------------------------------------------------- internals

  #mount(focus = false) {
    const lang = matchLocale(this.closest('[lang]')?.lang);
    this.#texts = { ...LOCALES[lang], ...this.#messages };
    this.#internals.ariaLabel = this.#texts.title;

    const href = this.getAttribute('alternative-href');
    this.#widget = new Driftcha(this, {
      backend: this.hasAttribute('local')
        ? createLocalBackend()
        : createServerBackend({
            endpoint: this.getAttribute('endpoint') ?? '/api',
            action: this.getAttribute('action') ?? undefined
          }),
      lang,
      messages: this.#texts,
      autofocus: focus,
      restartable: false, // it would throw away a token the form still needs
      alternative: href ? { href, label: this.getAttribute('alternative-label') ?? undefined } : undefined,
      onSuccess: detail => {
        this.#update();
        this.#emit('success', detail);
        this.#emitChange();
      },
      onExpire: detail => {
        this.#update();
        this.#emit('expire', detail);
        this.#emitChange();
      },
      onFail: detail => this.#emit('fail', detail),
      onStageChange: detail => {
        this.#update(); // a first round means that an earlier pass is void
        this.#emit('stagechange', detail);
      }
    });
    this.#widget.root.inert = this.#disabled;
    this.#applyTheme();
    this.#update();
  }

  #unmount() {
    this.#widget?.destroy();
    this.#widget = null;
    this.#update();
  }

  /** Once for any number of attributes changed together. */
  #remount() {
    if (this.#remounting) return;
    this.#remounting = true;
    queueMicrotask(() => {
      this.#remounting = false;
      if (!this.#widget) return;
      this.#unmount();
      this.#mount();
    });
  }

  #applyTheme() {
    const theme = this.getAttribute('theme');
    const { dataset } = this.#widget.root;
    if (theme === 'light' || theme === 'dark') dataset.theme = theme;
    else delete dataset.theme;
  }

  /** Brings the submitted value and the validity in line with the widget. */
  #update() {
    let data = null;
    if (this.value) {
      data = new FormData();
      data.set(this.name, this.value);
    }
    this.#internals.setFormValue(data);
    this.#validate();
  }

  #validate() {
    if (!this.required || this.solved) return this.#internals.setValidity({});
    const widget = this.#widget;
    const anchor = [widget?.input, widget?.overlay.hidden === false ? widget.overlayButton : null].find(
      el => el && !el.disabled
    );
    this.#internals.setValidity({ valueMissing: true }, this.#texts.required, anchor ?? widget?.root);
  }

  #emit(name, detail) {
    this.dispatchEvent(new CustomEvent(`driftcha-${name}`, { detail, bubbles: true }));
  }

  /** What form code listens for on any control. */
  #emitChange() {
    this.dispatchEvent(new Event('change', { bubbles: true }));
  }
}

if (globalThis.customElements && !customElements.get('driftcha-widget')) {
  customElements.define('driftcha-widget', DriftchaElement);
}
