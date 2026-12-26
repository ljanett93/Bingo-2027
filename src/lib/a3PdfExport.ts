import { jsPDF } from 'jspdf';
import type { Player, Room } from '../types/bingo';
import {
  buildA3PdfFilename,
  countCrossedOff,
  formatCrossedDate,
  getGuessStatus,
  getInitials,
  isCoordinatorPlayer,
  isSafePhotoUrl,
  normalizeSquareCount,
} from './utils';

// A3 Landscape (420mm x 297mm) at ~150 DPI (4.35 MP — crisp for print & well within mobile canvas limits)
const PAGE_W = 2480;
const PAGE_H = 1754;
const A3_WIDTH_MM = 420;
const A3_HEIGHT_MM = 297;

const FRAME_INSET = 48;
const INNER_FRAME_INSET = 62;
const CONTENT_LEFT = 98;
const CONTENT_W = PAGE_W - CONTENT_LEFT * 2; // 2284
const CONTENT_TOP = 88;
const CONTENT_BOTTOM = PAGE_H - 88; // 1666

const HEADER_H_FIRST = 226;
const HEADER_H_CONT = 110;
const COL_HEADER_H = 40;
const FOOTER_H = 42;
const SECTION_GAP = 8;

const MAX_ROW_HEIGHT = 244;
const MIN_ROW_HEIGHT = 112;
const FONT_CANDIDATES_DEFAULT = [26, 24, 22, 20, 18.5, 17, 15.5];
const FONT_CANDIDATES_DENSE = [22, 20, 18.5, 17, 15.5, 14, 12.5];
const FALLBACK_MIN_FONT = 14;
const FALLBACK_MIN_FONT_DENSE = 12;

interface GridMetrics {
  squareCount: number;
  playerColW: number;
  colGap: number;
  boxW: number;
  fontCandidates: number[];
  fallbackMinFont: number;
}

function createGridMetrics(squareCountInput: number): GridMetrics {
  const squareCount = normalizeSquareCount(squareCountInput);
  const playerColW = squareCount >= 8 ? 290 : 340;
  const colGap = squareCount <= 5 ? 16 : squareCount <= 7 ? 14 : 10;
  const boxW = (CONTENT_W - playerColW - colGap - colGap * (squareCount - 1)) / squareCount;
  const isDense = squareCount >= 8;
  return {
    squareCount,
    playerColW,
    colGap,
    boxW,
    fontCandidates: isDense ? FONT_CANDIDATES_DENSE : FONT_CANDIDATES_DEFAULT,
    fallbackMinFont: isDense ? FALLBACK_MIN_FONT_DENSE : FALLBACK_MIN_FONT,
  };
}

const DISPLAY_FONT =
  '"Fraunces", Georgia, "Times New Roman", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", serif';
const SANS_FONT =
  '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
const MONO_FONT = '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

const COLORS = {
  canvas: '#0b1221',
  surface: '#121c31',
  playerSurface: '#142038',
  line: '#253454',
  lineStrong: '#374c78',
  ink: '#fbf6ea',
  inkMuted: '#d0c8b8',
  inkSubtle: '#99a3b8',
  gold: '#e4bd62',
  goldBright: '#f5d88e',
  goldDeep: '#c89e3f',
  goldLine: '#8f7232',
  goldSoft: '#221d12',
};

const AVATAR_TONES = [
  { bg: '#2a2212', text: '#f5d88e', border: '#a8873c' },
  { bg: '#192b27', text: '#8cd4be', border: '#2d5e50' },
  { bg: '#2f1a24', text: '#f28492', border: '#7e3342' },
  { bg: '#1d2846', text: '#fbf6ea', border: '#374c78' },
  { bg: '#2b202e', text: '#e7c2f5', border: '#6b4878' },
];

export interface A3ExportResult {
  pdfBlobUrl: string;
  filename: string;
  pageDataUrls: string[];
  pageCount: number;
  playerCount: number;
}

interface LayoutPlan {
  pages: Player[][];
  rowHeight: number;
  rowGap: number;
  fontSize: number;
}

interface WrappedResult {
  lines: string[];
  truncated: boolean;
}

let cachedSegmenter: Intl.Segmenter | null | undefined;

function getGraphemes(text: string): string[] {
  if (cachedSegmenter === undefined) {
    cachedSegmenter =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;
  }
  if (cachedSegmenter) {
    return Array.from(cachedSegmenter.segment(text), (seg) => seg.segment);
  }
  return Array.from(text);
}

function toneForName(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function sortPlayersForPrint(players: Player[]): Player[] {
  return [...players].sort((a, b) => {
    const aCoord = isCoordinatorPlayer(a) ? 0 : 1;
    const bCoord = isCoordinatorPlayer(b) ? 0 : 1;
    if (aCoord !== bCoord) return aCoord - bCoord;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateLineWithEllipsis(
  ctx: CanvasRenderingContext2D,
  line: string,
  maxWidth: number,
): string {
  const ellipsis = '…';
  if (ctx.measureText(line + ellipsis).width <= maxWidth) {
    return line.trimEnd() + ellipsis;
  }
  const graphemes = getGraphemes(line.trimEnd());
  while (graphemes.length > 0) {
    graphemes.pop();
    const candidate = graphemes.join('').trimEnd() + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      return candidate;
    }
  }
  return ellipsis;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number,
  maxLines: number,
): WrappedResult {
  const paragraphs = rawText.replace(/\r\n/g, '\n').split('\n');
  const allLines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const words = trimmed.split(/\s+/);
    let current = '';

    const pushToken = (token: string) => {
      if (ctx.measureText(token).width <= maxWidth) {
        current = token;
        return;
      }
      // Break an extra-long word or emoji cluster on grapheme boundaries
      const graphemes = getGraphemes(token);
      let chunk = '';
      for (const g of graphemes) {
        const next = chunk + g;
        if (chunk && ctx.measureText(next).width > maxWidth) {
          allLines.push(chunk);
          chunk = g;
        } else {
          chunk = next;
        }
      }
      current = chunk;
    };

    for (const word of words) {
      if (!current) {
        pushToken(word);
        continue;
      }
      const candidate = `${current} ${word}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        allLines.push(current);
        pushToken(word);
      }
    }
    if (current) allLines.push(current);
  }

  if (allLines.length === 0) {
    return { lines: [], truncated: false };
  }
  if (allLines.length <= maxLines) {
    return { lines: allLines, truncated: false };
  }

  const kept = allLines.slice(0, maxLines);
  kept[maxLines - 1] = truncateLineWithEllipsis(ctx, kept[maxLines - 1], maxWidth);
  return { lines: kept, truncated: true };
}

function splitEvenly(players: Player[], pageCount: number): Player[][] {
  if (players.length === 0) return [[]];
  const count = Math.min(Math.max(1, pageCount), players.length);
  const base = Math.floor(players.length / count);
  const extra = players.length % count;
  const pages: Player[][] = [];
  let cursor = 0;
  // Place extra rows on later pages since page 1 carries the taller festive header
  for (let i = 0; i < count; i += 1) {
    const size = i >= count - extra ? base + 1 : base;
    pages.push(players.slice(cursor, cursor + size));
    cursor += size;
  }
  return pages;
}

function getRowGap(maxRowsOnPage: number): number {
  if (maxRowsOnPage <= 5) return 18;
  if (maxRowsOnPage <= 8) return 14;
  if (maxRowsOnPage <= 10) return 12;
  return 10;
}

function getGridAvailableHeight(isFirstPage: boolean): number {
  const headerH = isFirstPage ? HEADER_H_FIRST : HEADER_H_CONT;
  const gridTop = CONTENT_TOP + headerH + SECTION_GAP + COL_HEADER_H;
  const gridBottom = CONTENT_BOTTOM - FOOTER_H;
  return gridBottom - gridTop;
}

function getBoxTextMetrics(metrics: GridMetrics, rowHeight: number, hasCrossedDate: boolean) {
  const padX = metrics.squareCount >= 8 ? (rowHeight >= 150 ? 14 : 11) : rowHeight >= 150 ? 20 : 16;
  const topInset = rowHeight >= 150 ? 38 : 32;
  const bottomInset = hasCrossedDate ? (rowHeight >= 150 ? 34 : 28) : rowHeight >= 150 ? 18 : 14;
  return {
    padX,
    topInset,
    bottomInset,
    textMaxW: Math.max(40, metrics.boxW - padX * 2),
    textMaxH: Math.max(24, rowHeight - topInset - bottomInset),
  };
}

function allGuessesFit(
  ctx: CanvasRenderingContext2D,
  players: Player[],
  metrics: GridMetrics,
  rowHeight: number,
  fontSize: number,
): boolean {
  const lineHeight = fontSize * 1.26;
  ctx.font = `500 ${fontSize}px ${SANS_FONT}`;

  for (const player of players) {
    for (let i = 0; i < metrics.squareCount; i += 1) {
      const guess = player.guesses[i];
      const text = guess?.text.trim() ?? '';
      if (!text) continue;
      const hasDate = Boolean(guess?.crossedOff && guess.crossedDate);
      const { textMaxW, textMaxH } = getBoxTextMetrics(metrics, rowHeight, hasDate);
      const maxLines = Math.max(1, Math.floor(textMaxH / lineHeight));
      const wrapped = wrapText(ctx, text, textMaxW, maxLines);
      if (wrapped.truncated) return false;
    }
  }
  return true;
}

function computeLayoutPlan(
  ctx: CanvasRenderingContext2D,
  players: Player[],
  metrics: GridMetrics,
): LayoutPlan {
  const total = players.length;
  if (total === 0) {
    return { pages: [[]], rowHeight: MAX_ROW_HEIGHT, rowGap: 18, fontSize: 22 };
  }

  for (let pageCount = 1; pageCount <= total; pageCount += 1) {
    const pages = splitEvenly(players, pageCount);
    const maxRows = Math.max(...pages.map((p) => p.length));
    const rowGap = getRowGap(maxRows);

    // Unified row height across all pages so sheets align cleanly when hung side by side
    let rowHeight = MAX_ROW_HEIGHT;
    for (let i = 0; i < pages.length; i += 1) {
      const rows = pages[i].length;
      const avail = getGridAvailableHeight(i === 0);
      const h = Math.floor((avail - (rows - 1) * rowGap) / rows);
      if (h < rowHeight) rowHeight = h;
    }

    if (rowHeight < MIN_ROW_HEIGHT && pageCount < total) {
      continue;
    }

    const clampedRowH = Math.max(92, rowHeight);
    for (const fontSize of metrics.fontCandidates) {
      // Keep text comfortably readable at A3 print size; prefer splitting when crowded
      if (fontSize < (metrics.squareCount >= 8 ? 14 : 17) && maxRows > 7 && pageCount < total) {
        continue;
      }
      if (allGuessesFit(ctx, players, metrics, clampedRowH, fontSize)) {
        return { pages, rowHeight: clampedRowH, rowGap, fontSize };
      }
    }

    // Once down to 4 rows per page, fall back to ellipsis truncation instead of sprawling pages
    if (maxRows <= 4) {
      return { pages, rowHeight: clampedRowH, rowGap, fontSize: metrics.fallbackMinFont };
    }
  }

  const pages = splitEvenly(players, total);
  return { pages, rowHeight: MAX_ROW_HEIGHT, rowGap: 18, fontSize: metrics.fallbackMinFont };
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  color: string,
  alpha = 1,
) {
  const innerR = outerR * 0.28;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const angle = (i * Math.PI) / 4 - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFireworkBurst(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rays: number,
  alpha: number,
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = alpha;

  // Soft warm core glow
  const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, radius);
  glow.addColorStop(0, 'rgba(245, 216, 142, 0.35)');
  glow.addColorStop(0.5, 'rgba(228, 189, 98, 0.08)');
  glow.addColorStop(1, 'rgba(228, 189, 98, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < rays; i += 1) {
    const angle = (i / rays) * Math.PI * 2;
    const isLong = i % 2 === 0;
    const inner = radius * (isLong ? 0.2 : 0.32);
    const outer = radius * (isLong ? 0.96 : 0.66);

    ctx.strokeStyle = isLong ? COLORS.goldBright : COLORS.gold;
    ctx.lineWidth = isLong ? 2.2 : 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
    ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
    ctx.stroke();

    if (isLong) {
      ctx.fillStyle = COLORS.ink;
      ctx.beginPath();
      ctx.arc(Math.cos(angle) * (outer + 4), Math.sin(angle) * (outer + 4), 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.fillStyle = COLORS.goldBright;
  ctx.beginPath();
  ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPairedBells(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale = 1) {
  const drawSingleBell = (tilt: number, offsetX: number) => {
    ctx.save();
    ctx.translate(cx + offsetX, cy - 6 * scale);
    ctx.rotate(tilt);

    const grad = ctx.createLinearGradient(-16 * scale, 0, 18 * scale, 34 * scale);
    grad.addColorStop(0, COLORS.goldBright);
    grad.addColorStop(0.55, COLORS.gold);
    grad.addColorStop(1, COLORS.goldDeep);

    ctx.fillStyle = grad;
    ctx.strokeStyle = COLORS.goldBright;
    ctx.lineWidth = 1.4 * scale;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(10 * scale, 0, 13 * scale, 10 * scale, 14 * scale, 18 * scale);
    ctx.bezierCurveTo(15 * scale, 24 * scale, 20 * scale, 28 * scale, 21 * scale, 31 * scale);
    ctx.quadraticCurveTo(0, 35 * scale, -21 * scale, 31 * scale);
    ctx.bezierCurveTo(-20 * scale, 28 * scale, -15 * scale, 24 * scale, -14 * scale, 18 * scale);
    ctx.bezierCurveTo(-13 * scale, 10 * scale, -10 * scale, 0, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle specular gleam
    ctx.strokeStyle = 'rgba(255, 248, 231, 0.55)';
    ctx.lineWidth = 1.6 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6 * scale, 7 * scale);
    ctx.quadraticCurveTo(-9 * scale, 16 * scale, -11 * scale, 23 * scale);
    ctx.stroke();

    // Clapper
    ctx.fillStyle = COLORS.goldBright;
    ctx.beginPath();
    ctx.arc(0, 35 * scale, 3.6 * scale, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  };

  drawSingleBell(0.32, -8 * scale);
  drawSingleBell(-0.32, 8 * scale);

  // Small festive pine & gold ribbon crown at the top
  ctx.save();
  ctx.translate(cx, cy - 8 * scale);
  ctx.fillStyle = '#2d5e50';
  ctx.strokeStyle = '#8cd4be';
  ctx.lineWidth = 1 * scale;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(dir * 12 * scale, -1 * scale, 8 * scale, 3.8 * scale, dir * -0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = COLORS.goldBright;
  ctx.beginPath();
  ctx.arc(0, 0, 4.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPageBackdropAndFrame(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = COLORS.canvas;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);

  // Soft Hogmanay midnight ambient glows matching the web app
  const topGlow = ctx.createRadialGradient(PAGE_W / 2, 120, 40, PAGE_W / 2, 120, 1180);
  topGlow.addColorStop(0, 'rgba(38, 60, 108, 0.52)');
  topGlow.addColorStop(1, 'rgba(11, 18, 33, 0)');
  ctx.fillStyle = topGlow;
  ctx.fillRect(0, 0, PAGE_W, PAGE_H * 0.65);

  const leftGold = ctx.createRadialGradient(320, 220, 20, 320, 220, 520);
  leftGold.addColorStop(0, 'rgba(228, 189, 98, 0.11)');
  leftGold.addColorStop(1, 'rgba(228, 189, 98, 0)');
  ctx.fillStyle = leftGold;
  ctx.fillRect(0, 0, 960, 820);

  const rightGold = ctx.createRadialGradient(PAGE_W - 320, 220, 20, PAGE_W - 320, 220, 520);
  rightGold.addColorStop(0, 'rgba(228, 189, 98, 0.11)');
  rightGold.addColorStop(1, 'rgba(228, 189, 98, 0)');
  ctx.fillStyle = rightGold;
  ctx.fillRect(PAGE_W - 960, 0, 960, 820);

  // Outer gold border
  roundedRectPath(
    ctx,
    FRAME_INSET,
    FRAME_INSET,
    PAGE_W - FRAME_INSET * 2,
    PAGE_H - FRAME_INSET * 2,
    20,
  );
  ctx.strokeStyle = 'rgba(228, 189, 98, 0.68)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Inner delicate gold-bronze hairline border
  roundedRectPath(
    ctx,
    INNER_FRAME_INSET,
    INNER_FRAME_INSET,
    PAGE_W - INNER_FRAME_INSET * 2,
    PAGE_H - INNER_FRAME_INSET * 2,
    13,
  );
  ctx.strokeStyle = 'rgba(143, 114, 50, 0.62)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Corner star-diamond flourishes
  const corners = [
    [INNER_FRAME_INSET + 14, INNER_FRAME_INSET + 14],
    [PAGE_W - INNER_FRAME_INSET - 14, INNER_FRAME_INSET + 14],
    [INNER_FRAME_INSET + 14, PAGE_H - INNER_FRAME_INSET - 14],
    [PAGE_W - INNER_FRAME_INSET - 14, PAGE_H - INNER_FRAME_INSET - 14],
  ];
  for (const [cx, cy] of corners) {
    drawFourPointStar(ctx, cx, cy, 7.5, COLORS.goldBright, 0.8);
  }
}

function drawFirstPageHeader(
  ctx: CanvasRenderingContext2D,
  room: Room,
  totalPlayers: number,
  pageCount: number,
) {
  const centerX = PAGE_W / 2;

  // Flanking subtle firework bursts
  drawFireworkBurst(ctx, 250, 196, 86, 16, 0.36);
  drawFireworkBurst(ctx, 396, 148, 44, 12, 0.24);
  drawFireworkBurst(ctx, PAGE_W - 250, 196, 86, 16, 0.36);
  drawFireworkBurst(ctx, PAGE_W - 396, 148, 44, 12, 0.24);

  // Subtle sparkles
  const sparkles: Array<[number, number, number, number]> = [
    [515, 134, 6, 0.55],
    [560, 240, 4.5, 0.4],
    [458, 252, 5.5, 0.45],
    [164, 138, 5, 0.45],
    [PAGE_W - 515, 134, 6, 0.55],
    [PAGE_W - 560, 240, 4.5, 0.4],
    [PAGE_W - 458, 252, 5.5, 0.45],
    [PAGE_W - 164, 138, 5, 0.45],
  ];
  for (const [sx, sy, sr, sa] of sparkles) {
    drawFourPointStar(ctx, sx, sy, sr, COLORS.goldBright, sa);
  }

  // Paired golden bells + flanking rules
  const emblemY = CONTENT_TOP + 34;
  drawPairedBells(ctx, centerX, emblemY, 0.86);

  const ruleGradLeft = ctx.createLinearGradient(centerX - 310, emblemY + 6, centerX - 54, emblemY + 6);
  ruleGradLeft.addColorStop(0, 'rgba(228, 189, 98, 0)');
  ruleGradLeft.addColorStop(1, 'rgba(228, 189, 98, 0.65)');
  ctx.strokeStyle = ruleGradLeft;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(centerX - 310, emblemY + 6);
  ctx.lineTo(centerX - 54, emblemY + 6);
  ctx.stroke();

  const ruleGradRight = ctx.createLinearGradient(centerX + 54, emblemY + 6, centerX + 310, emblemY + 6);
  ruleGradRight.addColorStop(0, 'rgba(228, 189, 98, 0.65)');
  ruleGradRight.addColorStop(1, 'rgba(228, 189, 98, 0)');
  ctx.strokeStyle = ruleGradRight;
  ctx.beginPath();
  ctx.moveTo(centerX + 54, emblemY + 6);
  ctx.lineTo(centerX + 310, emblemY + 6);
  ctx.stroke();

  drawFourPointStar(ctx, centerX - 44, emblemY + 6, 5.5, COLORS.goldBright, 0.9);
  drawFourPointStar(ctx, centerX + 44, emblemY + 6, 5.5, COLORS.goldBright, 0.9);

  // Large bold gold Group Name (auto-scaled to stay crisp between fireworks)
  const maxTitleW = 1480;
  let titleSize = 72;
  const seasonYear = room.seasonYear ?? 2027;
  const titleText = room.name.trim() || `Bells Bingo ${seasonYear}`;
  while (titleSize > 42) {
    ctx.font = `700 ${titleSize}px ${DISPLAY_FONT}`;
    if (ctx.measureText(titleText).width <= maxTitleW) break;
    titleSize -= 2;
  }
  const renderedTitle =
    ctx.measureText(titleText).width > maxTitleW
      ? truncateLineWithEllipsis(ctx, titleText, maxTitleW)
      : titleText;

  const titleY = CONTENT_TOP + 132;
  const titleGrad = ctx.createLinearGradient(0, titleY - titleSize * 0.85, 0, titleY + 12);
  titleGrad.addColorStop(0, '#fff0c4');
  titleGrad.addColorStop(0.5, COLORS.goldBright);
  titleGrad.addColorStop(1, COLORS.gold);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = titleGrad;
  ctx.font = `700 ${titleSize}px ${DISPLAY_FONT}`;
  ctx.fillText(renderedTitle, centerX, titleY);

  // Subtitle: Bells Bingo YEAR · Room CODE · N Players (· Page 1 of P)
  const playerLabel = totalPlayers === 1 ? '1 Player' : `${totalPlayers} Players`;
  const segments: Array<{ text: string; font: string; color: string }> = [
    { text: `Bells Bingo ${seasonYear}`, font: `700 24px ${SANS_FONT}`, color: COLORS.ink },
    { text: '   ·   ', font: `500 24px ${SANS_FONT}`, color: COLORS.goldLine },
    { text: `Room ${room.code}`, font: `600 22px ${MONO_FONT}`, color: COLORS.goldBright },
    { text: '   ·   ', font: `500 24px ${SANS_FONT}`, color: COLORS.goldLine },
    { text: playerLabel, font: `500 22px ${SANS_FONT}`, color: COLORS.inkMuted },
  ];
  if (pageCount > 1) {
    segments.push(
      { text: '   ·   ', font: `500 24px ${SANS_FONT}`, color: COLORS.goldLine },
      { text: `Page 1 of ${pageCount}`, font: `500 21px ${MONO_FONT}`, color: COLORS.inkMuted },
    );
  }

  const totalSegW = segments.reduce((sum, seg) => {
    ctx.font = seg.font;
    return sum + ctx.measureText(seg.text).width;
  }, 0);

  let cursorX = centerX - totalSegW / 2;
  const subY = CONTENT_TOP + 178;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const seg of segments) {
    ctx.font = seg.font;
    ctx.fillStyle = seg.color;
    ctx.fillText(seg.text, cursorX, subY);
    cursorX += ctx.measureText(seg.text).width;
  }
  ctx.restore();

  // Bottom header divider rule
  const divY = CONTENT_TOP + HEADER_H_FIRST - 10;
  const divGrad = ctx.createLinearGradient(CONTENT_LEFT, divY, CONTENT_LEFT + CONTENT_W, divY);
  divGrad.addColorStop(0, 'rgba(143, 114, 50, 0.15)');
  divGrad.addColorStop(0.5, 'rgba(228, 189, 98, 0.72)');
  divGrad.addColorStop(1, 'rgba(143, 114, 50, 0.15)');
  ctx.strokeStyle = divGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CONTENT_LEFT, divY);
  ctx.lineTo(CONTENT_LEFT + CONTENT_W, divY);
  ctx.stroke();
}

function drawContinuationHeader(
  ctx: CanvasRenderingContext2D,
  room: Room,
  pageIndex: number,
  pageCount: number,
) {
  const midY = CONTENT_TOP + 48;
  drawPairedBells(ctx, CONTENT_LEFT + 26, midY - 12, 0.62);

  const rightText = `Room ${room.code}  ·  Page ${pageIndex + 1} of ${pageCount}`;
  ctx.font = `600 22px ${MONO_FONT}`;
  const rightW = ctx.measureText(rightText).width;

  const seasonYear = room.seasonYear ?? 2027;
  const titleStartX = CONTENT_LEFT + 68;
  const suffix = `  ·  Bells Bingo ${seasonYear}`;
  ctx.font = `500 22px ${SANS_FONT}`;
  const suffixW = ctx.measureText(suffix).width;
  const maxNameW = Math.max(320, CONTENT_W - 68 - rightW - suffixW - 48);

  const rawName = room.name.trim() || `Bells Bingo ${seasonYear}`;
  let nameSize = 38;
  while (nameSize > 26) {
    ctx.font = `700 ${nameSize}px ${DISPLAY_FONT}`;
    if (ctx.measureText(rawName).width <= maxNameW) break;
    nameSize -= 2;
  }
  const displayName =
    ctx.measureText(rawName).width > maxNameW
      ? truncateLineWithEllipsis(ctx, rawName, maxNameW)
      : rawName;

  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `700 ${nameSize}px ${DISPLAY_FONT}`;
  ctx.fillStyle = COLORS.goldBright;
  ctx.fillText(displayName, titleStartX, midY);

  const nameW = ctx.measureText(displayName).width;
  ctx.font = `500 22px ${SANS_FONT}`;
  ctx.fillStyle = COLORS.inkMuted;
  ctx.fillText(suffix, titleStartX + nameW, midY + 2);

  ctx.textAlign = 'right';
  ctx.font = `600 22px ${MONO_FONT}`;
  ctx.fillStyle = COLORS.goldBright;
  ctx.fillText(rightText, CONTENT_LEFT + CONTENT_W, midY + 2);
  ctx.restore();

  const divY = CONTENT_TOP + HEADER_H_CONT - 10;
  ctx.strokeStyle = 'rgba(228, 189, 98, 0.45)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(CONTENT_LEFT, divY);
  ctx.lineTo(CONTENT_LEFT + CONTENT_W, divY);
  ctx.stroke();
}

function drawColumnHeaders(ctx: CanvasRenderingContext2D, topY: number, metrics: GridMetrics) {
  const midY = topY + COL_HEADER_H / 2;
  ctx.save();
  ctx.textBaseline = 'middle';
  ctx.font = `600 15px ${MONO_FONT}`;
  ctx.fillStyle = COLORS.inkSubtle;
  ctx.textAlign = 'left';
  ctx.fillText('PLAYER', CONTENT_LEFT + 18, midY);

  const boxesStartX = CONTENT_LEFT + metrics.playerColW + metrics.colGap;
  ctx.textAlign = 'center';
  ctx.fillStyle = COLORS.gold;
  for (let i = 0; i < metrics.squareCount; i += 1) {
    const cx = boxesStartX + i * (metrics.boxW + metrics.colGap) + metrics.boxW / 2;
    ctx.fillText(String(i + 1).padStart(2, '0'), cx, midY);
  }
  ctx.restore();
}

function drawAvatar(
  ctx: CanvasRenderingContext2D,
  player: Player,
  cx: number,
  cy: number,
  diameter: number,
  images: Map<string, HTMLImageElement>,
) {
  const radius = diameter / 2;
  const img = player.photoUrl ? images.get(player.photoUrl) : undefined;

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();

  if (img && (img.naturalWidth || img.width) > 0 && (img.naturalHeight || img.height) > 0) {
    ctx.save();
    ctx.clip();
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const side = Math.min(iw, ih);
    const sx = (iw - side) / 2;
    const sy = (ih - side) / 2;
    ctx.fillStyle = COLORS.surface;
    ctx.fillRect(cx - radius, cy - radius, diameter, diameter);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, cx - radius, cy - radius, diameter, diameter);
    ctx.restore();

    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  } else {
    const tone = toneForName(player.name || '?');
    ctx.fillStyle = tone.bg;
    ctx.fill();
    ctx.strokeStyle = tone.border;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    const initials = getInitials(player.name || '?');
    const initialsSize = Math.round(diameter * 0.36);
    ctx.font = `700 ${initialsSize}px ${DISPLAY_FONT}`;
    ctx.fillStyle = tone.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 1);
  }

  ctx.restore();
}

function drawPlayerCell(
  ctx: CanvasRenderingContext2D,
  player: Player,
  metrics: GridMetrics,
  y: number,
  rowHeight: number,
  images: Map<string, HTMLImageElement>,
) {
  const isCoord = isCoordinatorPlayer(player);
  roundedRectPath(ctx, CONTENT_LEFT, y, metrics.playerColW, rowHeight, 14);
  ctx.fillStyle = COLORS.playerSurface;
  ctx.fill();
  ctx.strokeStyle = isCoord ? 'rgba(228, 189, 98, 0.7)' : 'rgba(55, 76, 120, 0.85)';
  ctx.lineWidth = isCoord ? 2 : 1.6;
  ctx.stroke();

  const padX = metrics.squareCount >= 8 ? 14 : rowHeight >= 150 ? 20 : 16;
  const maxAvatar = metrics.squareCount >= 8 ? 72 : 92;
  const avatarD = Math.min(maxAvatar, Math.max(52, Math.floor(rowHeight * 0.56)));
  const avatarCx = CONTENT_LEFT + padX + avatarD / 2;
  const avatarCy = y + rowHeight / 2;
  drawAvatar(ctx, player, avatarCx, avatarCy, avatarD, images);

  const textGap = metrics.squareCount >= 8 ? 12 : 16;
  const textX = CONTENT_LEFT + padX + avatarD + textGap;
  const textMaxW = metrics.playerColW - padX * 2 - avatarD - textGap;
  const crossed = countCrossedOff(player.guesses.slice(0, metrics.squareCount));
  const subParts: string[] = [];
  if (isCoord) subParts.push('Group Captain');
  if (crossed > 0) subParts.push(`${crossed}/${metrics.squareCount}`);
  const subText = subParts.join(' · ');

  let nameSize = rowHeight >= 180 ? 26 : rowHeight >= 136 ? 23 : 20;
  let wrapped: WrappedResult = { lines: [], truncated: false };
  const maxNameLines = rowHeight >= 165 ? 3 : 2;
  while (nameSize >= 16) {
    ctx.font = `700 ${nameSize}px ${SANS_FONT}`;
    wrapped = wrapText(ctx, player.name.trim() || 'Player', textMaxW, maxNameLines);
    if (!wrapped.truncated) break;
    nameSize -= 1.5;
  }

  const nameLineH = nameSize * 1.18;
  const nameBlockH = wrapped.lines.length * nameLineH;
  const subH = subText ? 22 : 0;
  const subGap = subText ? 6 : 0;
  const totalBlockH = nameBlockH + subGap + subH;
  let cursorY = y + (rowHeight - totalBlockH) / 2;

  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `700 ${nameSize}px ${SANS_FONT}`;
  ctx.fillStyle = COLORS.ink;
  for (const line of wrapped.lines) {
    ctx.fillText(line, textX, cursorY);
    cursorY += nameLineH;
  }

  if (subText) {
    ctx.font = `600 14.5px ${MONO_FONT}`;
    ctx.fillStyle = isCoord ? COLORS.goldBright : COLORS.inkSubtle;
    ctx.fillText(subText, textX, cursorY + subGap);
  }
  ctx.restore();
}

function drawBingoBox(
  ctx: CanvasRenderingContext2D,
  player: Player,
  squareIndex: number,
  metrics: GridMetrics,
  x: number,
  y: number,
  rowHeight: number,
  fontSize: number,
) {
  const guess = player.guesses[squareIndex];
  const text = guess?.text.trim() ?? '';
  const crossed = getGuessStatus(guess) === 'confirmed';
  const dateLabel = crossed && guess?.crossedDate ? formatCrossedDate(guess.crossedDate) : '';

  roundedRectPath(ctx, x, y, metrics.boxW, rowHeight, 14);
  ctx.fillStyle = crossed ? COLORS.goldSoft : COLORS.surface;
  ctx.fill();
  ctx.strokeStyle = crossed ? COLORS.gold : 'rgba(143, 114, 50, 0.52)';
  ctx.lineWidth = crossed ? 2.4 : 1.5;
  ctx.stroke();

  const { padX, topInset, textMaxW, textMaxH } = getBoxTextMetrics(
    metrics,
    rowHeight,
    Boolean(dateLabel),
  );
  const topBarY = y + (rowHeight >= 150 ? 12 : 10);

  // Subtle square index top-left
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = `600 13px ${MONO_FONT}`;
  ctx.fillStyle = crossed ? COLORS.goldBright : 'rgba(153, 163, 184, 0.72)';
  ctx.fillText(String(squareIndex + 1).padStart(2, '0'), x + padX, topBarY + 2);

  // Top-right physical tick box (empty for wall printing, checked when stamped)
  const checkSize = metrics.squareCount >= 9 ? 16 : 18;
  const checkX = x + metrics.boxW - padX - checkSize;
  const checkY = topBarY;

  if (crossed) {
    roundedRectPath(ctx, checkX, checkY, checkSize, checkSize, 4);
    ctx.fillStyle = '#2d5e50';
    ctx.fill();
    ctx.strokeStyle = '#8cd4be';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.strokeStyle = '#fbf6ea';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(checkX + checkSize * 0.22, checkY + checkSize * 0.53);
    ctx.lineTo(checkX + checkSize * 0.42, checkY + checkSize * 0.72);
    ctx.lineTo(checkX + checkSize * 0.78, checkY + checkSize * 0.31);
    ctx.stroke();
  } else {
    roundedRectPath(ctx, checkX, checkY, checkSize, checkSize, 4);
    ctx.strokeStyle = 'rgba(228, 189, 98, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Prediction text (dimmed gently when confirmed so it stays legible under the stamp)
  if (text) {
    ctx.font = `500 ${fontSize}px ${SANS_FONT}`;
    const lineHeight = fontSize * 1.26;
    const maxLines = Math.max(1, Math.floor(textMaxH / lineHeight));
    const { lines } = wrapText(ctx, text, textMaxW, maxLines);
    const blockH = lines.length * lineHeight;
    let textY = y + topInset + Math.max(0, (textMaxH - blockH) / 2);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = crossed ? 'rgba(208, 200, 184, 0.52)' : COLORS.ink;
    for (const line of lines) {
      ctx.fillText(line, x + padX, textY);
      textY += lineHeight;
    }
  } else {
    ctx.font = `italic 400 ${Math.min(18, fontSize)}px ${SANS_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(153, 163, 184, 0.36)';
    ctx.fillText('—', x + metrics.boxW / 2, y + topInset + textMaxH / 2);
  }

  // Bold tilted distressed emerald-green "BINGO" rubber stamp across confirmed squares
  if (crossed) {
    const centerX = x + metrics.boxW / 2;
    const centerY = y + topInset + textMaxH / 2;
    const stampFontSize = Math.round(
      Math.max(18, Math.min(34, metrics.boxW * 0.145, rowHeight * 0.24)),
    );
    const padStampX = Math.round(stampFontSize * 0.62);
    const padStampY = Math.round(stampFontSize * 0.28);

    ctx.save();
    // Clip cleanly inside the bingo box so tilted edges never bleed out
    roundedRectPath(ctx, x + 2, y + 2, metrics.boxW - 4, rowHeight - 4, 12);
    ctx.clip();

    ctx.translate(centerX, centerY);
    ctx.rotate(-0.17);
    ctx.font = `800 ${stampFontSize}px ${DISPLAY_FONT}`;
    const label = 'BINGO';
    const letterGap = Math.round(stampFontSize * 0.16);
    const chars = label.split('');
    const charWidths = chars.map((ch) => ctx.measureText(ch).width);
    const totalTextW =
      charWidths.reduce((sum, w) => sum + w, 0) + letterGap * (chars.length - 1);
    const stampW = totalTextW + padStampX * 2;
    const stampH = stampFontSize + padStampY * 2;

    // Translucent emerald stamp backing
    roundedRectPath(ctx, -stampW / 2, -stampH / 2, stampW, stampH, 8);
    ctx.fillStyle = 'rgba(19, 40, 35, 0.72)';
    ctx.fill();

    // Outer distressed dashed rubber-stamp border
    ctx.strokeStyle = 'rgba(140, 212, 190, 0.92)';
    ctx.lineWidth = Math.max(2.2, stampFontSize * 0.095);
    ctx.setLineDash([Math.round(stampFontSize * 0.34), Math.round(stampFontSize * 0.16)]);
    ctx.stroke();

    // Inner thin hairline border
    ctx.setLineDash([]);
    roundedRectPath(
      ctx,
      -stampW / 2 + 4.5,
      -stampH / 2 + 4.5,
      stampW - 9,
      stampH - 9,
      5,
    );
    ctx.strokeStyle = 'rgba(45, 94, 80, 0.9)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Spaced bold serif "BINGO" lettering
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8cd4be';
    let cursorX = -totalTextW / 2;
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, cursorX, 1);
      cursorX += charWidths[idx] + letterGap;
    });

    ctx.restore();
  }

  if (dateLabel) {
    ctx.font = `500 12.5px ${MONO_FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = COLORS.goldBright;
    ctx.fillText(dateLabel, x + padX, y + rowHeight - (rowHeight >= 150 ? 11 : 9));
  }

  ctx.restore();
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  room: Room,
  pageIndex: number,
  pageCount: number,
) {
  const topY = CONTENT_BOTTOM - FOOTER_H;
  ctx.strokeStyle = 'rgba(37, 52, 84, 0.9)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(CONTENT_LEFT, topY + 6);
  ctx.lineTo(CONTENT_LEFT + CONTENT_W, topY + 6);
  ctx.stroke();

  const textY = topY + 26;
  ctx.save();
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.font = `500 16px ${SANS_FONT}`;
  ctx.fillStyle = COLORS.inkSubtle;
  const seasonYear = room.seasonYear ?? 2027;
  ctx.fillText(`Bells Bingo ${seasonYear}  ·  Tick each square when a prediction comes true`, CONTENT_LEFT, textY);

  drawFourPointStar(ctx, PAGE_W / 2, textY, 5, COLORS.gold, 0.7);

  ctx.textAlign = 'right';
  ctx.font = `500 16px ${MONO_FONT}`;
  ctx.fillStyle = COLORS.inkSubtle;
  const pageText = pageCount > 1 ? `  ·  Page ${pageIndex + 1} of ${pageCount}` : '';
  ctx.fillText(`Room ${room.code}${pageText}`, CONTENT_LEFT + CONTENT_W, textY);
  ctx.restore();
}

async function waitForFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const loadTasks = [
    document.fonts.ready,
    document.fonts.load('700 48px "Fraunces"'),
    document.fonts.load('500 24px "Plus Jakarta Sans"'),
    document.fonts.load('700 24px "Plus Jakarta Sans"'),
    document.fonts.load('600 18px "IBM Plex Mono"'),
  ];
  await Promise.race([
    Promise.allSettled(loadTasks),
    new Promise((resolve) => window.setTimeout(resolve, 1500)),
  ]);
}

async function preloadAvatarImages(players: Player[]): Promise<Map<string, HTMLImageElement>> {
  const urls = new Set<string>();
  for (const player of players) {
    if (isSafePhotoUrl(player.photoUrl)) {
      urls.add(player.photoUrl);
    }
  }
  const map = new Map<string, HTMLImageElement>();
  if (urls.size === 0) return map;

  await Promise.allSettled(
    Array.from(urls).map(
      (url) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            map.set(url, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        }),
    ),
  );
  return map;
}

export async function generateA3BoardPdf(params: {
  room: Room;
  players: Player[];
}): Promise<A3ExportResult> {
  const { room } = params;
  const sortedPlayers = sortPlayersForPrint(params.players);

  const [, avatarImages] = await Promise.all([waitForFonts(), preloadAvatarImages(sortedPlayers)]);

  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Your browser could not create a drawing surface for the PDF.');
  }

  const metrics = createGridMetrics(room.squareCount);
  const plan = computeLayoutPlan(ctx, sortedPlayers, metrics);
  const pageCount = plan.pages.length;
  const pageDataUrls: string[] = [];

  for (let pageIndex = 0; pageIndex < pageCount; pageIndex += 1) {
    const pagePlayers = plan.pages[pageIndex];
    const isFirstPage = pageIndex === 0;

    ctx.clearRect(0, 0, PAGE_W, PAGE_H);
    drawPageBackdropAndFrame(ctx);

    if (isFirstPage) {
      drawFirstPageHeader(ctx, room, sortedPlayers.length, pageCount);
    } else {
      drawContinuationHeader(ctx, room, pageIndex, pageCount);
    }

    const headerH = isFirstPage ? HEADER_H_FIRST : HEADER_H_CONT;
    const colHeaderTop = CONTENT_TOP + headerH + SECTION_GAP;
    drawColumnHeaders(ctx, colHeaderTop, metrics);

    const gridTop = colHeaderTop + COL_HEADER_H;
    const availH = getGridAvailableHeight(isFirstPage);
    const usedH =
      pagePlayers.length > 0
        ? pagePlayers.length * plan.rowHeight + (pagePlayers.length - 1) * plan.rowGap
        : 0;
    const verticalOffset = usedH < availH ? Math.floor((availH - usedH) * 0.28) : 0;

    const boxesStartX = CONTENT_LEFT + metrics.playerColW + metrics.colGap;
    for (let r = 0; r < pagePlayers.length; r += 1) {
      const player = pagePlayers[r];
      const rowY = gridTop + verticalOffset + r * (plan.rowHeight + plan.rowGap);
      drawPlayerCell(ctx, player, metrics, rowY, plan.rowHeight, avatarImages);

      for (let c = 0; c < metrics.squareCount; c += 1) {
        const boxX = boxesStartX + c * (metrics.boxW + metrics.colGap);
        drawBingoBox(ctx, player, c, metrics, boxX, rowY, plan.rowHeight, plan.fontSize);
      }
    }

    drawFooter(ctx, room, pageIndex, pageCount);
    pageDataUrls.push(canvas.toDataURL('image/jpeg', 0.88));
  }

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a3',
    compress: true,
  });

  const seasonYear = room.seasonYear ?? 2027;
  pdf.setProperties({
    title: `${room.name} – Bells Bingo ${seasonYear} A3`,
    subject: `Printable A3 landscape Bells Bingo ${seasonYear} board for ${room.name} (Room ${room.code})`,
    creator: 'Bells Bingo',
  });

  for (let i = 0; i < pageDataUrls.length; i += 1) {
    if (i > 0) pdf.addPage('a3', 'landscape');
    pdf.addImage(pageDataUrls[i], 'JPEG', 0, 0, A3_WIDTH_MM, A3_HEIGHT_MM, undefined, 'FAST');
  }

  const blob = pdf.output('blob');
  const pdfBlobUrl = URL.createObjectURL(blob);
  const filename = buildA3PdfFilename(room.name, room.code, seasonYear);

  return {
    pdfBlobUrl,
    filename,
    pageDataUrls,
    pageCount,
    playerCount: sortedPlayers.length,
  };
}
