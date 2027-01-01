// بناء عناصر الصفحة والأيقونات المرسومة بالمتجهات.

type Props = Record<string, unknown>;
export type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') e.innerHTML = v as string;
    else if (k in e && k !== 'list' && typeof v !== 'string') (e as unknown as Props)[k] = v;
    else e.setAttribute(k === 'cls' ? 'class' : k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

const svg = (body: string, box = '0 0 24 24') => `<svg viewBox="${box}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** ترس بثماني أسنان. */
function gear(): string {
  const out: string[] = [];
  for (let i = 0; i < 8; i++)
    for (const [d, r] of [[-0.27, 6.9], [-0.17, 9.6], [0.17, 9.6], [0.27, 6.9]]) {
      const a = (i / 8) * Math.PI * 2 + d;
      out.push(`${(12 + Math.sin(a) * r).toFixed(2)} ${(12 - Math.cos(a) * r).toFixed(2)}`);
    }
  return `M${out.join('L')}Z`;
}

export const ICON = {
  watch: svg('<circle cx="12" cy="14" r="7.6"/><path d="M9.6 2.6h4.8M12 2.8v3.4M18.2 7.6l1.5-1.5"/><path d="M12 14V9.4a4.6 4.6 0 0 1 3.6 7.4z" fill="currentColor" stroke="none"/>'),
  basket: svg('<path d="M3.2 9.6l1.7 8.1c.35 1.5 3.4 2.7 7.1 2.7s6.75-1.2 7.1-2.7l1.7-8.1c-1.9 1.2-5.2 2-8.8 2s-6.9-.8-8.8-2z" fill="currentColor" stroke="none"/><path d="M6.6 12.6l.9 5.9M10.2 13.4l.3 6.2M13.8 13.4l-.3 6.2M17.4 12.6l-.9 5.9M4.7 15.6c2 1 4.5 1.5 7.3 1.5s5.3-.5 7.3-1.5" stroke="#1b1f15" stroke-width="1.05"/><ellipse cx="12" cy="8" rx="9.4" ry="3.3" stroke-width="2.3" fill="#1b1f15"/>'),
  pause: svg('<path d="M8.4 5.5v13M15.6 5.5v13" stroke-width="3.6"/>'),
  play: svg('<path d="M7 4.6l12 7.4-12 7.4z" fill="currentColor"/>'),
  gear: svg(`<path d="${gear()}"/><circle cx="12" cy="12" r="3.1"/>`),
  book: svg('<path d="M12 6.2C10 4.6 7 4.2 3.6 4.6v13.6c3.4-.4 6.4 0 8.4 1.6 2-1.6 5-2 8.4-1.6V4.6c-3.4-.4-6.4 0-8.4 1.6zM12 6.2v13.6"/>'),
  pencil: svg('<path d="M4.5 19.5l.9-4.3L16.2 4.4a2 2 0 0 1 2.8 0l.6.6a2 2 0 0 1 0 2.8L8.8 18.6zM14.4 6.2l3.4 3.4"/>'),
  plus: svg('<path d="M12 4.5v15M4.5 12h15" stroke-width="3"/>'),
  paste: svg('<rect x="5" y="4.6" width="14" height="16" rx="2"/><path d="M9 3h6v3.4H9zM8.6 11h6.8M8.6 15h6.8"/>'),
  sheet: svg('<rect x="3.6" y="4" width="16.8" height="16" rx="2"/><path d="M3.6 9.4h16.8M3.6 14.6h16.8M9.4 4v16"/>'),
  download: svg('<path d="M12 4v10.5M7.4 10.4L12 15l4.6-4.6M4.5 19.5h15"/>'),
  trash: svg('<path d="M4.5 6.8h15M9.4 6.6V4.4h5.2v2.2M6.6 7l.8 12.6h9.2L17.4 7M10.2 10.6v5.4M13.8 10.6v5.4"/>'),
  check: svg('<path d="M4.5 12.8l5 5L19.5 6.8" stroke-width="3"/>'),
  cross: svg('<path d="M6 6l12 12M18 6L6 18" stroke-width="3"/>'),
  again: svg('<path d="M19.6 12a7.6 7.6 0 1 1-2.3-5.5M19.8 3.4v4.2h-4.2"/>'),
  next: svg('<path d="M14.5 5l-7 7 7 7" stroke-width="2.6"/>'),
  stop: svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'),
  phone: svg('<rect x="6.6" y="2.4" width="10.8" height="19.2" rx="2.4"/><path d="M10.6 18.8h2.8"/>'),
  mouse: svg('<rect x="6" y="2.6" width="12" height="18.8" rx="6"/><path d="M12 2.8v7M6 10h12"/><path d="M12.2 3h.6A5.2 5.2 0 0 1 17.8 8.2V9.8h-5.6z" fill="currentColor" stroke="none"/>'),
  finger: svg('<path d="M9.2 13.4V5a1.9 1.9 0 0 1 3.8 0v6l4.6 1a2.6 2.6 0 0 1 2 2.9l-.6 3.8a3.4 3.4 0 0 1-3.4 2.9h-3.4a4 4 0 0 1-3.2-1.6l-3.6-4.9a1.7 1.7 0 0 1 2.6-2.2z"/>'),
};

export const icon = (name: keyof typeof ICON, cls = 'icon') => el('span', { cls, html: ICON[name] });
