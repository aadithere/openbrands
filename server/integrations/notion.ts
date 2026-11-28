import { HttpError } from '../lib/errors.js';
import { httpJson } from '../lib/http.js';
import { saveArtifact } from '../artifacts.js';

const NOTION_VERSION = '2022-06-28';
const MAX_BLOCKS = 600;

type RichText = Array<{ plain_text?: string; href?: string | null }>;
interface NotionBlock {
  id: string;
  type: string;
  has_children?: boolean;
  [key: string]: unknown;
}

function richText(value?: RichText): string {
  return (value ?? [])
    .map((part) => (part.href ? `[${part.plain_text ?? part.href}](${part.href})` : part.plain_text ?? ''))
    .join('');
}

/** Accepts a Notion URL or a raw id and returns the 32-character page id. */
export function parseNotionTarget(input: string): string {
  const trimmed = input.trim();
  const fromUrl = /([0-9a-f]{32})/i.exec(trimmed.replace(/-/g, ''));
  const uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(trimmed);
  const id = uuid?.[1]?.replace(/-/g, '') ?? fromUrl?.[1];
  if (!id) throw new HttpError(400, 'That does not look like a Notion page URL or id.', 'invalid_notion_target');
  return id;
}

function notionHeaders(token: string) {
  return {
    authorization: `Bearer ${token}`,
    'notion-version': NOTION_VERSION,
    'content-type': 'application/json',
  };
}

export interface NotionPage {
  id: string;
  title: string;
  url: string;
  lastEdited: string;
}

export async function fetchNotionPage(token: string, pageId: string): Promise<NotionPage> {
  const response = await httpJson<{
    id?: string;
    url?: string;
    last_edited_time?: string;
    properties?: Record<string, { type?: string; title?: RichText }>;
    title?: RichText;
    message?: string;
  }>(`https://api.notion.com/v1/pages/${pageId}`, { headers: notionHeaders(token) }, 20_000);
  if (!response.ok) {
    throw new HttpError(
      502,
      `Notion rejected the page request: ${response.status === 404 ? 'page not found or not shared with the integration' : response.error ?? response.status}`,
      'notion_error',
    );
  }
  const body = response.data!;
  const titleProp = Object.values(body.properties ?? {}).find((property) => property.type === 'title');
  const title = richText(titleProp?.title ?? body.title).trim() || 'Notion page';
  return {
    id: (body.id ?? pageId).replace(/-/g, ''),
    title,
    url: body.url ?? `https://www.notion.so/${pageId}`,
    lastEdited: body.last_edited_time ?? '',
  };
}

async function fetchChildren(token: string, blockId: string): Promise<NotionBlock[]> {
  const blocks: NotionBlock[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const url = new URL(`https://api.notion.com/v1/blocks/${blockId}/children`);
    url.searchParams.set('page_size', '100');
    if (cursor) url.searchParams.set('start_cursor', cursor);
    const response = await httpJson<{
      results?: NotionBlock[];
      has_more?: boolean;
      next_cursor?: string | null;
    }>(url.toString(), { headers: notionHeaders(token) }, 20_000);
    if (!response.ok) {
      throw new HttpError(502, `Notion rejected the block request: ${response.error ?? response.status}`, 'notion_error');
    }
    blocks.push(...(response.data?.results ?? []));
    if (!response.data?.has_more || !response.data.next_cursor) break;
    cursor = response.data.next_cursor;
    if (blocks.length >= MAX_BLOCKS) break;
  }
  return blocks.slice(0, MAX_BLOCKS);
}

/** Converts Notion blocks to Markdown. Unsupported blocks keep their text. */
export function blocksToMarkdown(blocks: NotionBlock[], depth = 0): string {
  const indent = '  '.repeat(depth);
  const lines: string[] = [];
  for (const block of blocks) {
    const payload = block[block.type] as Record<string, unknown> | undefined;
    const text = richText(payload?.rich_text as RichText | undefined).trim();
    switch (block.type) {
      case 'heading_1':
        lines.push(`# ${text}`);
        break;
      case 'heading_2':
        lines.push(`## ${text}`);
        break;
      case 'heading_3':
        lines.push(`### ${text}`);
        break;
      case 'bulleted_list_item':
      case 'numbered_list_item':
        lines.push(`${indent}- ${text}`);
        break;
      case 'to_do':
        lines.push(`${indent}- [${payload?.checked ? 'x' : ' '}] ${text}`);
        break;
      case 'quote':
        lines.push(`> ${text}`);
        break;
      case 'callout':
        lines.push(`> ${text}`);
        break;
      case 'code':
        lines.push('```' + String(payload?.language ?? '') + '\n' + text + '\n```');
        break;
      case 'divider':
        lines.push('---');
        break;
      case 'image': {
        const url = (payload?.external as { url?: string } | undefined)?.url
          ?? ((payload?.file as { url?: string } | undefined)?.url);
        if (url) lines.push(`![](${url})`);
        break;
      }
      case 'bookmark':
      case 'link_preview':
        if (payload?.url) lines.push(String(payload.url));
        break;
      case 'child_page':
        lines.push(`### ${String(payload?.title ?? 'Sub-page')}`);
        break;
      default:
        if (text) lines.push(text);
        break;
    }
    if (block.has_children && depth < 2) {
      const children = block.__children as NotionBlock[] | undefined;
      if (children?.length) lines.push(blocksToMarkdown(children, depth + 1));
    }
  }
  return lines.join('\n\n');
}

/** Fetches a page and one level of nested children, then stores it as an artifact. */
export async function importNotionPage(input: {
  workspaceId: string;
  token: string;
  target: string;
}): Promise<{ artifactId: string; name: string; markdown: string; url: string }> {
  const pageId = parseNotionTarget(input.target);
  const page = await fetchNotionPage(input.token, pageId);
  const blocks = await fetchChildren(input.token, pageId);

  // Nested content (lists, toggles) is fetched one level deep.
  for (const block of blocks) {
    if (!block.has_children) continue;
    try {
      block.__children = await fetchChildren(input.token, block.id);
    } catch {
      block.__children = [];
    }
  }

  const body = blocksToMarkdown(blocks) || '*(This page has no readable text blocks.)*';
  const markdown = `# ${page.title}\n\n> Imported from Notion · ${page.url}\n\n${body}\n`;
  const artifact = saveArtifact({
    workspaceId: input.workspaceId,
    name: `${page.title}.md`,
    artifactType: 'notion-page',
    content: markdown,
    mimeType: 'text/markdown',
    metadata: { source: 'notion', notionPageId: page.id, url: page.url, lastEdited: page.lastEdited, blocks: blocks.length },
  });
  return { artifactId: artifact.id, name: artifact.name, markdown: markdown.slice(0, 6000), url: page.url };
}
