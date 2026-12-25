// Just enough syntax colouring for the snippets on this page: comments and
// punctuation step back, strings and keywords step forward.

const RULES = {
  js: /(?<c>\/\/.*)|(?<s>'[^'\n]*'|"[^"\n]*")|(?<k>\b(?:const|let|for|if|new|await|import|from|true|false)\b)|(?<n>\b\d[\d_]*\b)|(?<p>[{}()[\];,.]+)/g,
  html: /(?<s>"[^"\n]*")|(?<k>(?<=<\/?)[\w-]+)|(?<p>[<>/=]+)/g,
  http: /(?<k>^(?:GET|POST)\b)|(?<s>"[^"\n]*")|(?<n>\b\d+\b)|(?<p>[{}()[\];,]+)/gm
};

export function highlight(code) {
  const rule = RULES[code.dataset.lang];
  if (!rule) return;
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) {
    if (!walker.currentNode.parentElement.closest('.c')) texts.push(walker.currentNode);
  }
  for (const text of texts) {
    const parts = [];
    let at = 0;
    for (const match of text.data.matchAll(rule)) {
      const [kind] = Object.entries(match.groups).find(([, value]) => value !== undefined);
      const span = document.createElement('span');
      span.className = kind;
      span.textContent = match[0];
      parts.push(text.data.slice(at, match.index), span);
      at = match.index + match[0].length;
    }
    if (parts.length) text.replaceWith(...parts, text.data.slice(at));
  }
}

/** Replaces the contents of a snippet. */
export function setCode(code, text) {
  code.textContent = text;
  highlight(code);
}
