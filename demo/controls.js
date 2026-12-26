// Tabs, choices and copy buttons.

/**
 * A row of buttons where one is picked: role="radio" in a radiogroup, or
 * role="tab" in a tablist. Arrow keys move and pick. `onPick` gets the button,
 * also for the one that is picked at the start.
 */
export function choices(root, onPick) {
  const items = [...root.querySelectorAll('[role="radio"], [role="tab"]')];
  const state = items[0].getAttribute('role') === 'tab' ? 'aria-selected' : 'aria-checked';

  function pick(item) {
    for (const other of items) {
      other.setAttribute(state, String(other === item));
      other.tabIndex = other === item ? 0 : -1;
    }
    onPick(item);
  }

  root.addEventListener('click', event => {
    const item = event.target.closest('button');
    if (items.includes(item) && !item.disabled) pick(item);
  });
  root.addEventListener('keydown', event => {
    const usable = items.filter(item => !item.disabled);
    const at = usable.indexOf(document.activeElement);
    const to = {
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      Home: 0,
      End: usable.length - 1
    }[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    const item = usable[(to + usable.length) % usable.length];
    item.focus();
    pick(item);
  });

  onPick(items.find(item => item.getAttribute(state) === 'true'));
  return pick;
}

/** Tabs that show one of the panels labelled by them. Returns `show(tabId)`. */
export function panels(root) {
  const list = [...root.querySelectorAll('[role="tabpanel"]')];
  const pick = choices(root.querySelector('[role="tablist"]'), tab => {
    for (const panel of list) panel.hidden = panel.getAttribute('aria-labelledby') !== tab.id;
  });
  return id => pick(document.getElementById(id));
}

const timers = new WeakMap();

/** Copies `text` and says so on the button and in the live region next to it. */
export async function copyText(button, text) {
  let message = 'copied';
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    message = 'copy failed';
  }
  button.dataset.label ??= button.textContent;
  const status = button.nextElementSibling;
  clearTimeout(timers.get(button));
  button.textContent = message;
  status.textContent = message;
  timers.set(
    button,
    setTimeout(() => {
      button.textContent = button.dataset.label;
      status.textContent = '';
    }, 2000)
  );
}

const copy = (button, target) => copyText(button, target.textContent.trim());

export function mountCopyButtons() {
  if ('CommandEvent' in window) {
    // `command` events don't bubble, hence the capture listener.
    document.addEventListener(
      'command',
      event => {
        if (event.command === '--copy') copy(event.source, event.target);
      },
      true
    );
    return;
  }
  document.addEventListener('click', event => {
    const button = event.target.closest('button[command="--copy"]');
    if (button) copy(button, document.getElementById(button.getAttribute('commandfor')));
  });
}

/** Lets the keyboard reach code and tables that scroll sideways, only while they do. */
export function mountScrollers(elements) {
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) {
      if (target.scrollWidth > target.clientWidth) target.tabIndex = 0;
      else target.removeAttribute('tabindex');
    }
  });
  for (const element of elements) observer.observe(element);
}
