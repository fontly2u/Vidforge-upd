/**
 * Safe URL, slug, Markdown-to-HTML, and allowlist HTML sanitizer.
 * Prevents stored XSS when rendering CMS articles in Preview and public /blog/* views.
 */

export function slugify(input: string): string {
  return String(input || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  if (trimmed.startsWith('#')) {
    return trimmed.replace(/[^a-zA-Z0-9_\-#]/g, '');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function countWords(markdown: string): number {
  const cleaned = String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/[#>*_~\-\[\]()]/g, ' ')
    .trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}

export function estimateReadingTime(markdown: string): number {
  const words = countWords(markdown);
  return Math.max(1, Math.ceil(words / 220));
}

export interface TocItem {
  level: 2 | 3;
  text: string;
  id: string;
}

export function extractToc(markdown: string): TocItem[] {
  const lines = String(markdown || '').split(/\r?\n/);
  const items: TocItem[] = [];
  let inCode = false;
  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const match = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (match) {
      const level = match[1].length as 2 | 3;
      const text = match[2].replace(/\*\*|\*|`/g, '').trim();
      const id = slugify(text);
      if (id && text) {
        items.push({ level, text, id });
      }
    }
  }
  return items;
}

export function extractInternalLinks(markdown: string): string[] {
  const urls: string[] = [];
  const regex = /\[[^\]]+\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(String(markdown || ''))) !== null) {
    const safe = sanitizeUrl(match[1]);
    if (safe) urls.push(safe);
  }
  return Array.from(new Set(urls));
}

function renderInlineMarkdown(text: string): string {
  // First escape all raw HTML so no injected tags can ever pass through.
  let out = escapeHtml(text);

  // Inline code: `code`
  out = out.replace(/`([^`]+)`/g, (_m, code) => `<code class="bg-[#0B0D12] border border-[#292E39] px-1.5 py-0.5 rounded font-mono text-[0.88em] text-[#568DFF]">${code}</code>`);

  // Images: ![alt](url "caption")
  out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_m, alt, url, title) => {
    const safe = sanitizeUrl(url.replace(/&amp;/g, '&'));
    if (!safe) return '';
    const safeAttr = escapeHtml(safe);
    const caption = title ? `<figcaption class="mt-2 text-xs text-[#A1A7B3] text-center">${title}</figcaption>` : '';
    return `<figure class="my-6"><img src="${safeAttr}" alt="${alt}" loading="lazy" class="w-full rounded-xl border border-[#292E39]" />${caption}</figure>`;
  });

  // Links: [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => {
    const safe = sanitizeUrl(url.replace(/&amp;/g, '&'));
    if (!safe) return label;
    const isExternal = /^https?:\/\//i.test(safe) && !safe.includes('vidforgehq.netlify.app');
    const rel = isExternal ? ' rel="noopener noreferrer nofollow" target="_blank"' : '';
    return `<a href="${escapeHtml(safe)}"${rel} class="text-[#568DFF] hover:text-white underline underline-offset-2">${label}</a>`;
  });

  // Bold & italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-semibold text-white">$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

/**
 * Converts Markdown into strictly sanitized semantic HTML (no script/iframe/inline handlers).
 */
export function renderSafeMarkdown(markdown: string): string {
  const lines = String(markdown || '').split(/\r?\n/);
  const blocks: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const lang = trimmed.slice(3).trim().replace(/[^a-zA-Z0-9_-]/g, '');
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++; // skip closing ```
      blocks.push(
        `<pre class="my-5 p-4 rounded-xl bg-[#0B0D12] border border-[#292E39] overflow-x-auto text-xs font-mono text-[#E2E8F0]"><code${lang ? ` data-lang="${lang}"` : ''}>${codeLines.join('\n')}</code></pre>`
      );
      continue;
    }

    // Headings (H1 downgraded to H2 inside article body to preserve single page H1)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const rawLevel = headingMatch[1].length;
      const level = rawLevel === 1 ? 2 : rawLevel;
      const id = slugify(headingMatch[2]);
      const cls =
        level === 2
          ? 'text-2xl font-bold text-white mt-10 mb-4 scroll-mt-24 font-headline'
          : level === 3
            ? 'text-xl font-bold text-white mt-7 mb-3 scroll-mt-24 font-headline'
            : 'text-base font-bold text-white mt-5 mb-2';
      blocks.push(`<h${level} id="${id}" class="${cls}">${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push('<hr class="my-8 border-[#292E39]" />');
      i++;
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push(
        `<blockquote class="my-6 pl-4 border-l-4 border-[#2878FF] bg-[#171A22] py-3 pr-4 rounded-r-lg text-[#D1D5DB] italic">${renderInlineMarkdown(quoteLines.join(' '))}</blockquote>`
      );
      continue;
    }

    // Markdown table
    if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(parseRow(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th class="px-4 py-2.5 text-left text-xs font-semibold text-white bg-[#171A22] border-b border-[#292E39]">${renderInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows.map((r) => `<tr class="border-b border-[#292E39]/70">${r.map((c) => `<td class="px-4 py-2.5 text-sm text-[#C7CDD8] align-top">${renderInlineMarkdown(c)}</td>`).join('')}</tr>`).join('')}</tbody>`;
      blocks.push(`<div class="my-6 overflow-x-auto rounded-xl border border-[#292E39]"><table class="w-full border-collapse text-left">${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      blocks.push(
        `<ul class="my-4 pl-6 list-disc space-y-2 text-[#D1D5DB] leading-relaxed">${items.map((it) => `<li>${renderInlineMarkdown(it)}</li>`).join('')}</ul>`
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        `<ol class="my-4 pl-6 list-decimal space-y-2 text-[#D1D5DB] leading-relaxed">${items.map((it) => `<li>${renderInlineMarkdown(it)}</li>`).join('')}</ol>`
      );
      continue;
    }

    // Standalone image line
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      blocks.push(renderInlineMarkdown(trimmed));
      i++;
      continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+|```|>|[-*+]\s+|\d+\.\s+|---|\*\*\*)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(`<p class="my-4 text-[15px] sm:text-base text-[#D1D5DB] leading-relaxed">${renderInlineMarkdown(paraLines.join(' '))}</p>`);
  }

  return blocks.join('\n');
}

/**
 * Strips any dangerous tags, attributes, or javascript:/data: URLs from HTML strings
 * (used as defense-in-depth on server or prerendered output).
 */
export function sanitizeExistingHtml(html: string): string {
  return String(html || '')
    .replace(/<(script|iframe|object|embed|style|svg|math|form|input|button|textarea)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|iframe|object|embed|style|link|meta|base)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*(?:javascript|vbscript|data):[^"']*\2/gi, '$1=$2#$2');
}
