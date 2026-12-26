// Type declarations for the Driftcha widget and backends.

/** Parameters of one challenge round. */
export interface Stage {
  id: string;
  /** Short label for the round indicator. */
  label: string;
  /** Used in prompts, e.g. "black-and-white". */
  description: string;
  /** `false` for black-and-white dots, `true` for random RGB. */
  color: boolean;
  /** Dot lifetime range in seconds. */
  life: readonly [number, number];
  /** Dot texture flow speed range in raw px/s, shared by digits and background. */
  speed: readonly [number, number];
  /** Maximum digit rotation in degrees, at full distortion. */
  tilt: number;
  /**
   * Geometric distortion strength, 0 (upright, unwarped; the default) to 1 (full).
   * Even full strength only trips weak OCR engines; strong OCR and vision-language
   * models read it fine, so it mostly makes the digits harder for people.
   */
  distortion?: number;
  /**
   * Share of pixels (0–1) replaced each frame by a fresh random dot that lives
   * for one frame and carries no motion. Weakens frame-to-frame matching for
   * machines and people alike. Default 0.
   */
  noise?: number;
  /**
   * Share of pixels (0–1) that show a random neighbour's dot each frame, so dots
   * wobble by a pixel instead of sliding rigidly. Default 0.
   */
  jitter?: number;
  /** Number of background plates (1–256). */
  plates: number;
  /** Number of non-digit distractor shapes. */
  decoys: number;
}

/** The part of a stage the browser sees in server mode. */
export interface StageInfo {
  id: string;
  label: string;
  description: string;
  color: boolean;
}

export interface PowConfig {
  /** Leading zero bits required per nonce. */
  bits: number;
  /** Nonces required per proof. */
  count: number;
  /** Extra bits per recent wrong answer (each bit doubles the work). Default 2. */
  bitsPerWrong: number;
  /** Extra bits per recent reload. Default 1. */
  bitsPerReload: number;
  /** Extra bits added for recent wrong answers / reloads, at most. Default 8. */
  maxPenaltyBits: number;
  /** How long (ms) a wrong answer or reload counts as a penalty. */
  penaltyWindow: number;
}

export interface FieldSize {
  width: number;
  height: number;
  scale: number;
}

export interface DriftchaMessages {
  title: string;
  subtitle: string;
  progressLabel: string;
  canvasLabel: string;
  inputLabel: string;
  zoomIn: string;
  zoomOut: string;
  pause: string;
  play: string;
  /** Shown instead of the prompt while the noise is paused. */
  paused: string;
  verify: string;
  reload: string;
  busy: string;
  passed: string;
  failed: string;
  loading: string;
  /** Placeholders: `{length}`, `{description}`. */
  prompt: string;
  pressVerify: string;
  /** Placeholder: `{length}`. */
  needDigits: string;
  typingRejected: string;
  wrong: string;
  /** Placeholders: `{done}`, `{description}`. */
  stagePassed: string;
  clickRejected: string;
  /** Shown when the server refuses an answer as too quick (`result: 'early'`). */
  tooFast: string;
  success: string;
  expired: string;
  timedOut: string;
  networkError: string;
  oneAtATime: string;
  noPaste: string;
  noAutocorrect: string;
  plainDigits: string;
  doneTitle: string;
  /** Placeholder: `{count}`. */
  doneBody: string;
  restart: string;
  /** The pass token ran out before the form was sent. */
  expiredTitle: string;
  expiredBody: string;
  /** Validation message of a `required` `<driftcha-widget>`. */
  required: string;
  /** Default label of the `alternative` option's link. */
  alternative: string;
  errorTitle: string;
  errorBody: string;
  /** Rate limited. Placeholder: `{seconds}`. */
  tooMany: string;
  /** Rate limited, without a known waiting time. */
  tryLater: string;
  retry: string;
  /** Translated stage `label` and `description` by stage id; the stage's own by default. */
  stages: Readonly<Record<string, Partial<Pick<StageInfo, 'label' | 'description'>>>>;
}

/** Supplies raw noise frames (0xAABBGGRR pixels) to the renderer. */
export interface FrameSource {
  readonly width: number;
  readonly height: number;
  readonly ready: boolean;
  frame(t: number, dt: number): Uint32Array | null;
  dispose(): void;
  /**
   * Called when the widget starts or stops drawing (scrolled out of view, hidden
   * tab, solved). A streamed source uses it to stop downloading while unseen.
   */
  setActive?(active: boolean): void;
  onReady?: (() => void) | null;
  onEnd?: (() => void) | null;
  onError?: ((error: unknown) => void) | null;
}

export interface Challenge {
  id: string;
  stageIndex: number;
  stages: StageInfo[];
  /**
   * Indexes of the rounds already read. With it the widget lets people pick any other
   * round; without it, rounds are played in order.
   */
  passed?: number[];
  length: number;
  source: FrameSource;
}

export type BackendAction = 'verify' | 'reload';

/**
 * `rejected`: bad proof of work. `early` (server only): the answer came in before the
 * minimum solve time and was not checked; the challenge stays live.
 */
export type OutcomeResult = 'wrong' | 'next' | 'solved' | 'reloaded' | 'expired' | 'rejected' | 'early';

export interface Outcome {
  result: OutcomeResult;
  challenge?: Challenge | null;
  /** Pass token, only with `result: 'solved'` in server mode. */
  token?: string | null;
  /** How long the token is valid, in ms. */
  expiresIn?: number | null;
  /** What a passed benchmark session earns instead of a token. */
  message?: string | null;
  /** The code in `message`, for `GET /api/receipt/:code`. */
  receipt?: string | null;
}

export interface PowParams {
  prefix: string;
  bits: number;
  count: number;
}

/** Where challenges come from. See `createLocalBackend` and `createServerBackend`. */
export interface Backend {
  readonly kind?: string;
  start(): Promise<Challenge>;
  powParams(action: BackendAction): PowParams | null;
  act(action: 'verify', payload: { answer: string; nonces: number[] }): Promise<Outcome>;
  /** `stage` moves to another round that is not passed yet. */
  act(action: 'reload', payload: { nonces: number[]; stage?: number }): Promise<Outcome>;
  dispose?(): void;
}

export interface LocalBackendOptions {
  stages?: readonly Stage[];
  /** Digits per code. Default 4. */
  length?: number;
  pow?: Partial<PowConfig>;
}

/**
 * Everything runs in the page. The answer lives in page memory. Throws a `RangeError`
 * for settings that cannot work (no stages, `length` outside 1-12, `pow.bits` out of range, …).
 */
export function createLocalBackend(options?: LocalBackendOptions): Backend;

/** Settings of a benchmark session, whole numbers. Ranges: `src/benchmark.js`. */
export interface BenchmarkSettings {
  mode: 'mono' | 'color';
  digits: number;
  speed: number;
  life: number;
  noise: number;
  distortion: number;
  decoys: number;
}

export interface ServerBackendOptions {
  /** API base URL. Default `'/api'`. */
  endpoint?: string;
  /**
   * What the check is for (`'login'`, `'comment'`, …): 1-64 letters, digits or `_.:/-`.
   * It is signed into the pass token, so your backend can refuse a token made for
   * something else.
   */
  action?: string;
  /**
   * How long (ms) the frame stream stays open once the widget is scrolled out of view
   * or its tab is hidden. It reopens when the widget is seen again. Default 3000.
   */
  suspendAfter?: number;
  /**
   * Ask for a single benchmark round with these settings instead of the server's own
   * rounds. A pass gives a message, never a token. The server needs a `receiptStore`.
   */
  benchmark?: Partial<BenchmarkSettings>;
}

/** Talks to a Driftcha server; the answer never reaches the page. */
export function createServerBackend(options?: ServerBackendOptions): Backend;

export interface SuccessResult {
  challengeId: string;
  /** Server pass token to send to your backend; `null` with the local backend. */
  token: string | null;
}

export interface FailInfo {
  /** Zero-based round index. */
  stage: number;
  reason: 'wrong' | 'typing';
}

export interface StageChangeInfo {
  index: number;
  stage: StageInfo;
}

/** Another way through, for people who can't read the noise. You provide it. */
export interface Alternative {
  /** Where the link goes. Without it, the control is a button. */
  href?: string;
  /** Default: `messages.alternative`. */
  label?: string;
  onSelect?: (event: MouseEvent) => void;
}

export interface DriftchaOptions {
  /** Default: `createLocalBackend({ stages, length, pow })`. */
  backend?: Backend;
  /** Shorthand for the default local backend. */
  stages?: readonly Stage[];
  /** Shorthand for the default local backend. */
  length?: number;
  /** Shorthand for the default local backend. */
  pow?: Partial<PowConfig>;
  messages?: Partial<DriftchaMessages>;
  /** Force a color scheme; follows the system by default. */
  theme?: 'light' | 'dark';
  /** Language of `messages`; becomes the widget's `lang` attribute. */
  lang?: string;
  /** Focus the code field on mount. Default `false`. */
  autofocus?: boolean;
  /**
   * Start with the noise moving. Default: yes, unless the system asks for reduced
   * motion; then the widget starts paused, with a Play button.
   */
  autoplay?: boolean;
  /**
   * Adds a hidden form field with this name that carries the pass token while it is
   * valid. Empty in browser-only mode, which has no token.
   */
  fieldName?: string;
  /** Offer "Run again" on the success screen. Default `true`. */
  restartable?: boolean;
  alternative?: Alternative;
  /** An exception thrown by a callback is logged to the console and otherwise ignored. */
  onSuccess?: (result: SuccessResult) => void;
  /** The pass token ran out before it was used. `token` is `null` again. */
  onExpire?: (info: { challengeId: string }) => void;
  onFail?: (info: FailInfo) => void;
  onStageChange?: (info: StageChangeInfo) => void;
}

export class Driftcha {
  /** @param target element or CSS selector to mount into */
  constructor(target: Element | string, options?: DriftchaOptions);
  /** The widget's root element (`.driftcha`). */
  readonly root: HTMLDivElement;
  readonly backend: Backend;
  /** Zero-based index of the current round. */
  readonly stageIndex: number;
  readonly solved: boolean;
  /** Pass token after success in server mode. */
  readonly token: string | null;
  /** Whether the enlarged view is open. */
  readonly zoomed: boolean;
  /** Whether the noise is frozen. */
  readonly paused: boolean;
  /**
   * Starts over from the first round with a fresh session. Focuses the code field
   * unless `focus` is `false`.
   */
  restart(options?: { focus?: boolean }): void;
  /** Freezes the noise; the digits can't be read until `play()`. */
  pause(): void;
  play(): void;
  /** Opens the enlarged view. */
  zoom(): void;
  /** Closes the enlarged view. */
  unzoom(): void;
  toggleZoom(): void;
  /** Stops everything and removes the widget from the page. */
  destroy(): void;
}

/** Mounts a widget. Same as `new Driftcha(target, options)`. */
export function createDriftcha(target: Element | string, options?: DriftchaOptions): Driftcha;

export const DEFAULT_STAGES: readonly Stage[];
export const FIELD: Readonly<FieldSize>;
export const POW: Readonly<PowConfig>;
export const DEFAULT_MESSAGES: Readonly<DriftchaMessages>;

/**
 * Finds `count` nonces for `prefix` (in a Web Worker when available). Aborting
 * `signal` gives the search up and rejects with the signal's reason.
 */
export function solvePow(
  prefix: string,
  bits: number,
  count: number,
  onProgress?: (progress: number) => void,
  signal?: AbortSignal
): Promise<number[]>;

/** Checks a proof of work. Has no DOM dependencies; works on Node.js. */
export function checkPow(prefix: string, bits: number, count: number, nonces: unknown): boolean;
