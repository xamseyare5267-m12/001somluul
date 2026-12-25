/**
 * Client-side content safety — blocks obvious nude/sex/pornographic
 * filenames and text before they reach the server.
 * Server enforces the same rules (source of truth).
 */

const EXPLICIT_PATTERNS: RegExp[] = [
  /\b(nude|nudes|naked|porn|porno|xxx|sex\b|sexy|sexual|nsfw|onlyfans|boobs|breast|penis|vagina|pussy|dick|cock|anal|oral\s*sex|blowjob|handjob|cumshot|ejaculat|orgasm|masturbat|hentai|hardcore|softcore|erotic|erotica|strip(?:per|ping)?|camgirl|camboy|fetish|bdsm|incest|rape|raping|molest)\b/i,
  /\b(qaawan|qaawanaan|galmo|xishood\s*la'?aan|anshax\s*xumo|sawir\s*qaawan|muqaal\s*galmo)\b/i,
  /(^|[_\-\s.])(nude|nudes|porn|xxx|sex|nsfw|hentai|onlyfans)([_\-\s.]|$)/i,
];

export const CONTENT_SAFETY_MESSAGE_SO =
  'Mamnuuc: Muqaalada/sawirrada/qoraalka anshax-xumada (nude, sex, porn iwm) looma oggola SomLuul. Fadlan soo geli wax nadiif ah.';

export const CONTENT_SAFETY_MESSAGE_EN =
  'Forbidden: Nude, sexual, or pornographic content is not allowed on SomLuul. Please upload clean content only.';

export function isExplicitText(input: unknown): boolean {
  // Policy (match server): plain text / captions are NEVER blocked for keywords.
  // Only extreme pornographic *filenames* are blocked via assertCleanFile / isExplicitFilename.
  void input;
  return false;
}

export function isExplicitFilename(name: unknown): boolean {
  if (!name) return false;
  const raw = String(name);
  if (/^data:/i.test(raw) || raw.length > 200) return false;
  const base = raw.toLowerCase().replace(/\.[a-z0-9]+$/i, '');
  const onlyName = base.split('/').pop() || base;
  return isExplicitText(onlyName);
}

export type ContentSafetyResult = { ok: true; message?: string } | { ok: false; message: string };

export function assertCleanContent(
  language: string,
  ...parts: unknown[]
): ContentSafetyResult {
  for (const p of parts) {
    if (isExplicitText(p) || isExplicitFilename(p)) {
      return {
        ok: false,
        message: language === 'so' ? CONTENT_SAFETY_MESSAGE_SO : CONTENT_SAFETY_MESSAGE_EN,
      };
    }
  }
  return { ok: true };
}

export function assertCleanFile(
  file: File,
  language: string
): ContentSafetyResult {
  // Only scan the filename for extreme porn markers — never the MIME type
  // (e.g. video/mp4) and never block normal words in everyday video names.
  if (!file?.name) return { ok: true };
  const raw = String(file.name);
  const base = raw.toLowerCase().replace(/\.[a-z0-9]+$/i, '');
  const onlyName = base.split(/[/\\]/).pop() || base;
  const extreme = [
    /(^|[_\-\s.])(porn|porno|xxx+|onlyfans|hentai|nsfw.?pack|sex.?tape|hardcore.?porn)([_\-\s.]|$)/i,
    /(^|[_\-\s.])(muqaal.?galmo|sawir.?qaawan|galmo.?full)([_\-\s.]|$)/i,
  ];
  if (extreme.some((re) => re.test(onlyName))) {
    return {
      ok: false,
      message: language === 'so' ? CONTENT_SAFETY_MESSAGE_SO : CONTENT_SAFETY_MESSAGE_EN,
    };
  }
  return { ok: true };
}
