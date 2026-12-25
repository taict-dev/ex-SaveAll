export interface NamingContext {
  platform?: string;
  author?: string;
  date?: string;
  title?: string;
  ext?: string;
}

export const DEFAULT_NAMING_TEMPLATE = '{platform}/{author}/{date}_{title}';

const maxSegmentLength = 120;

function cleanSegment(value: string): string {
  return value.normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f]/g, '')
    .replace(/\.{2,}/g, '')
    .replace(/[\s_]+/g, run => run.includes('_') ? '_' : ' ')
    .replace(/^[. _]+|[. _]+$/g, '');
}

function shorten(value: string, limit: number): string {
  return value.slice(0, limit).replace(/[\ud800-\udbff]$/, '').replace(/[. _]+$/, '');
}

function splitFilename(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || !/^[a-z0-9]+$/i.test(name.slice(dot + 1))) return { stem: name, extension: '' };
  return { stem: name.slice(0, dot), extension: name.slice(dot) };
}

function filename(stem: string, extension: string, prefix = '', suffix = ''): string {
  const budget = maxSegmentLength - prefix.length - suffix.length;
  const ext = extension.length < budget ? extension : '';
  return prefix + shorten(stem, budget - ext.length) + suffix + ext;
}

export function formatMediaFilename(template: string, ctx: NamingContext): string {
  const segments = template.split('/').map(segment => {
    const value = segment.replace(/\{(platform|author|date|title)\}/g, (_, key: keyof NamingContext) => ctx[key] ?? '');
    const clean = cleanSegment(value);
    return /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(clean) ? '_' + clean : clean;
  }).filter(Boolean);

  const name = segments.pop() ?? 'download';
  const { stem, extension } = splitFilename(name);
  const ext = ctx.ext?.toLowerCase().replace(/[^a-z0-9]/g, '');
  const file = ext && extension.toLowerCase() !== '.' + ext
    ? filename(name, '.' + ext)
    : filename(stem, ext ? '.' + ext : extension);
  return [...segments.map(segment => shorten(segment, maxSegmentLength)), file].join('/');
}

export function formatZipEntryName(index: number, total: number, rawName: string, usedNames?: Set<string>): string {
  const prefix = String(index).padStart(Math.max(2, String(total).length), '0') + '_';
  const basename = rawName.split(/[/\\]/).pop() ?? '';
  const { stem, extension } = splitFilename(cleanSegment(basename) || 'download');
  let entry = filename(stem, extension, prefix);
  let occurrence = 1;
  while (usedNames?.has(entry)) {
    occurrence += 1;
    entry = filename(stem, extension, prefix, '_' + occurrence);
  }
  usedNames?.add(entry);
  return entry;
}
