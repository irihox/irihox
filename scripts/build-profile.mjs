import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const GENERATOR_FILE = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(GENERATOR_FILE), '..');
const OUT = path.join(ROOT, 'profile', 'generated');

const configSource = await readFile(path.join(ROOT, 'profile.config.json'), 'utf8');
const generatorSource = await readFile(GENERATOR_FILE, 'utf8');
const trackerBannerBytes = await readFile(path.join(ROOT, 'assets', 'tracker-banner.jpg'));
const trackerBannerBase64 = trackerBannerBytes.toString('base64');

const config = JSON.parse(configSource);
const { layout, themes, profile, work, stack, links } = config;
const W = layout.width;

const assetVersion = createHash('sha256')
  .update(configSource)
  .update(generatorSource)
  .update(trackerBannerBytes)
  .digest('hex')
  .slice(0, 10);

const esc = (value = '') =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const snap = (n) => Math.round(n * 10) / 10;

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function estimateTextWidth(text, fontSize = 11.5, mono = false) {
  if (mono) return text.length * fontSize * 0.62;
  let width = 0;
  for (const ch of text) {
    if ('iltfjI1.,:| '.includes(ch)) width += fontSize * 0.36;
    else if (ch === '/') width += fontSize * 0.45;
    else if ('mwMWGOQ@#%&'.includes(ch)) width += fontSize * 0.86;
    else if (ch >= 'A' && ch <= 'Z') width += fontSize * 0.72;
    else width += fontSize * 0.58;
  }
  return width;
}

function wrapLines(text, maxWidthPx, fontSize = 12.5, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const candidate = current ? `${current} ${words[i]}` : words[i];
    if (estimateTextWidth(candidate, fontSize) <= maxWidthPx || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        lines.push(rest);
        return lines;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function svgShell(width, height, title, c, body, extraStyle = '') {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title">`,
    `<title id="title">${esc(title)}</title>`,
    `<style>`,
    `  .sans { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Helvetica, Arial, sans-serif; }`,
    `  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace; }`,
    `  @media (prefers-reduced-motion: reduce) { .motion { display: none !important; } .reduced { display: block !important; } }`,
    `  ${extraStyle}`,
    `</style>`,
    `<rect width="${width}" height="${height}" fill="${c.page}" />`,
    body,
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" fill="none" stroke="${c.line}" />`,
    `</svg>\n`,
  ].join('\n');
}

function pulseMatrix(x, y, c) {
  const cells = [
    [0, 0, 0.95],
    [5, 0, 0.3],
    [0, 5, 0.3],
    [5, 5, 0.55],
  ];
  const staticDots = cells
    .map(
      ([dx, dy, op]) =>
        `<rect x="${x + dx}" y="${y + dy}" width="3.5" height="3.5" rx="0.8" fill="${c.accent}" opacity="${op}" />`,
    )
    .join('');

  const animatedDots = cells
    .map(([dx, dy], idx) => {
      const vals = cells.map((_, step) => (step === idx ? '1' : '0.25')).join(';');
      return `<rect x="${x + dx}" y="${y + dy}" width="3.5" height="3.5" rx="0.8" fill="${c.accent}" opacity="0.25"><animate attributeName="opacity" values="${vals};${idx === 0 ? '1' : '0.25'}" dur="2.4s" calcMode="discrete" repeatCount="indefinite" /></rect>`;
    })
    .join('');

  return `<g class="motion">${animatedDots}</g><g class="reduced" style="display:none">${staticDots}</g>`;
}

function buildAuroraLayerData(width, height) {
  const palette = [
    ['indigo', '#5b4ef0'],
    ['violet', '#8c47ef'],
    ['orchid', '#cc43ec'],
    ['rose', '#ec46a2'],
    ['berry', '#e53b6e'],
    ['cobalt', '#187ee8'],
    ['coral', '#e4584a'],
    ['teal', '#0bb0b2'],
    ['amber', '#e28812'],
  ];

  const weightedHues = [
    'indigo', 'indigo', 'indigo',
    'violet', 'violet', 'violet',
    'orchid', 'orchid',
    'rose', 'rose',
    'berry', 'berry',
    'cobalt', 'cobalt',
    'coral', 'teal', 'amber',
  ];

  const layerConfigs = [
    { id: 'back', count: 22, wRange: [44, 128], alphaRange: [0.16, 0.28], drift: -26, dur: 46 },
    { id: 'mid', count: 24, wRange: [26, 84], alphaRange: [0.18, 0.32], drift: -42, dur: 34 },
    { id: 'front', count: 24, wRange: [12, 54], alphaRange: [0.18, 0.3], drift: -58, dur: 26 },
  ];

  const layoutRng = createRng(7129);
  const pick = ([min, max]) => min + layoutRng() * (max - min);

  const layers = layerConfigs.map((cfg) => {
    const ribbons = [];
    for (let i = 0; i < cfg.count; i += 1) {
      const hue = weightedHues[Math.floor(layoutRng() * weightedHues.length)];
      const rw = snap(pick(cfg.wRange));
      const rh = snap(height * pick([0.74, 1.02]));
      const rx = snap(((i + layoutRng() * 0.72) / cfg.count) * (width + 120) - 60);
      const ry = snap(height - rh);
      const op = snap(pick(cfg.alphaRange));
      ribbons.push({ hue, x: rx, y: ry, w: rw, h: rh, op, bucket: i % 6 });
    }
    return { ...cfg, ribbons };
  });

  return { palette, layers };
}

function headerSvg(themeName, c) {
  const H = 392;
  const barH = 38;
  const bannerY = barH;
  const bannerH = 156;
  const splitY = bannerY + bannerH; // 194
  const splitX = 552;
  const isDark = themeName === 'dark';

  const { palette, layers } = buildAuroraLayerData(W, bannerH);

  const gradients = palette
    .map(
      ([hue, hex]) =>
        `<linearGradient id="aur-${hue}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0%" stop-color="${hex}" stop-opacity="0" />` +
        `<stop offset="28%" stop-color="${hex}" stop-opacity="0.28" />` +
        `<stop offset="68%" stop-color="${hex}" stop-opacity="0.95" />` +
        `<stop offset="88%" stop-color="${hex}" stop-opacity="0.72" />` +
        `<stop offset="100%" stop-color="${hex}" stop-opacity="0" />` +
        `</linearGradient>`,
    )
    .join('');

  const bucketDefs = [];
  const auroraMarkup = layers
    .map((layer) => {
      const buckets = Array.from({ length: 6 }, () => []);
      for (const r of layer.ribbons) {
        buckets[r.bucket].push(
          `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="url(#aur-${r.hue})" opacity="${r.op}" />`,
        );
      }

      const motionUses = [];
      const staticUses = [];
      buckets.forEach((rects, b) => {
        if (!rects.length) return;
        const gid = `aur-${layer.id}-b${b}`;
        bucketDefs.push(`<g id="${gid}">${rects.join('')}</g>`);
        const dur = snap(5.4 + b * 1.15);
        const begin = -snap((b * 1.37) % dur);
        motionUses.push(
          `<g><use href="#${gid}" /><animate attributeName="opacity" values="1;0.38;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite" /></g>`,
        );
        staticUses.push(`<use href="#${gid}" />`);
      });

      const filterId = `aur-blur-${layer.id}`;
      return [
        `<g filter="url(#${filterId})">`,
        `<g class="motion">${motionUses.join('')}<animateTransform attributeName="transform" type="translate" values="0 0; ${layer.drift} 0; 0 0" dur="${layer.dur}s" repeatCount="indefinite" /></g>`,
        `<g class="reduced" style="display:none">${staticUses.join('')}</g>`,
        `</g>`,
      ].join('');
    })
    .join('');

  const bannerBg = isDark ? '#0c111b' : '#fafafd';
  const bannerWash = isDark
    ? `<radialGradient id="aur-wash" cx="50%" cy="62%" r="64%"><stop offset="0%" stop-color="#221c4a" stop-opacity="0.45" /><stop offset="100%" stop-color="#0c111b" stop-opacity="0" /></radialGradient>`
    : `<radialGradient id="aur-wash" cx="50%" cy="62%" r="64%"><stop offset="0%" stop-color="#eef0ff" stop-opacity="0.7" /><stop offset="100%" stop-color="#fafafd" stop-opacity="0" /></radialGradient>`;

  const defs = [
    `<defs>`,
    `<clipPath id="banner-clip"><rect x="0" y="${bannerY}" width="${W}" height="${bannerH}" /></clipPath>`,
    `<linearGradient id="aur-mask-v" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#000" /><stop offset="18%" stop-color="#777" /><stop offset="56%" stop-color="#fff" /><stop offset="86%" stop-color="#fff" /><stop offset="100%" stop-color="#000" /></linearGradient>`,
    `<mask id="aur-fade"><rect x="0" y="0" width="${W}" height="${bannerH}" fill="url(#aur-mask-v)" /></mask>`,
    `<filter id="aur-blur-back" x="-15%" y="-20%" width="130%" height="140%"><feGaussianBlur stdDeviation="22 4" /></filter>`,
    `<filter id="aur-blur-mid" x="-15%" y="-20%" width="130%" height="140%"><feGaussianBlur stdDeviation="11 2" /></filter>`,
    `<filter id="aur-blur-front" x="-15%" y="-20%" width="130%" height="140%"><feGaussianBlur stdDeviation="4 1" /></filter>`,
    bannerWash,
    gradients,
    bucketDefs.join(''),
    `</defs>`,
  ].join('');

  const topBar = [
    `<rect width="${W}" height="${barH}" fill="${c.panel}" />`,
    `<line x1="0" y1="${barH - 0.5}" x2="${W}" y2="${barH - 0.5}" stroke="${c.line}" />`,
    pulseMatrix(20, 14.5, c),
    `<text x="38" y="23" class="mono" font-size="12" font-weight="600" fill="${c.text1}">${esc(profile.handle)}</text>`,
    `<text x="88" y="23" class="mono" font-size="11" fill="${c.text3}">·</text>`,
    `<text x="99" y="23" class="mono" font-size="10.5" letter-spacing="1" fill="${c.text3}">${esc(profile.location)}</text>`,
    `<text x="${W - 20}" y="23" text-anchor="end" class="mono" font-size="11" fill="${c.text2}">${esc(profile.siteLabel)} ↗</text>`,
  ].join('');

  const auroraSection = [
    `<g clip-path="url(#banner-clip)">`,
    `<rect x="0" y="${bannerY}" width="${W}" height="${bannerH}" fill="${bannerBg}" />`,
    `<rect x="0" y="${bannerY}" width="${W}" height="${bannerH}" fill="url(#aur-wash)" />`,
    `<g transform="translate(0, ${bannerY})" mask="url(#aur-fade)" opacity="${isDark ? '0.68' : '0.48'}">`,
    auroraMarkup,
    `</g>`,
    `</g>`,
    `<line x1="0" y1="${splitY - 0.5}" x2="${W}" y2="${splitY - 0.5}" stroke="${c.line}" />`,
  ].join('');

  const metaRows = profile.meta
    .map((m, idx) => {
      const y = 345 + idx * 24;
      return (
        `<text x="24" y="${y}" class="mono" font-size="10.5" letter-spacing="0.9" fill="${c.text3}">${esc(m.label)}</text>` +
        `<text x="104" y="${y}" class="sans" font-size="12.5" fill="${c.text1}">${esc(m.value)}</text>`
      );
    })
    .join('');

  const gridW = W - splitX; // 328
  const cellW = gridW / 2; // 164
  const cellH = (H - splitY) / 2; // 99

  const statCells = profile.stats
    .map((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = splitX + col * cellW;
      const cy = splitY + row * cellH;
      return [
        `<text x="${cx + 18}" y="${cy + 27}" class="mono" font-size="10" letter-spacing="0.9" fill="${c.text3}">${esc(st.label)}</text>`,
        `<text x="${cx + 18}" y="${cy + 58}" class="sans" font-size="20" font-weight="600" letter-spacing="-0.4" fill="${c.text1}">${esc(st.value)}</text>`,
        `<text x="${cx + 18}" y="${cy + 78}" class="sans" font-size="11.5" fill="${c.text2}">${esc(st.sub)}</text>`,
      ].join('');
    })
    .join('');

  const identitySection = [
    `<text x="24" y="246" class="sans" font-size="36" font-weight="600" letter-spacing="-1.1" fill="${c.text1}">${esc(profile.name)}</text>`,
    `<text x="24" y="275" class="sans" font-size="13.5" fill="${c.text2}">${esc(profile.headline1)}</text>`,
    `<text x="24" y="295" class="sans" font-size="13.5" fill="${c.text2}">${esc(profile.headline2)}</text>`,
    `<line x1="24" y1="319" x2="${splitX - 24}" y2="319" stroke="${c.lineFaint}" />`,
    metaRows,
    `<line x1="${splitX + 0.5}" y1="${splitY}" x2="${splitX + 0.5}" y2="${H}" stroke="${c.line}" />`,
    `<line x1="${splitX + cellW + 0.5}" y1="${splitY}" x2="${splitX + cellW + 0.5}" y2="${H}" stroke="${c.line}" />`,
    `<line x1="${splitX}" y1="${splitY + cellH - 0.5}" x2="${W}" y2="${splitY + cellH - 0.5}" stroke="${c.line}" />`,
    statCells,
  ].join('');

  return svgShell(W, H, `${profile.name}: ${profile.headline1}`, c, defs + topBar + auroraSection + identitySection);
}

function trackerArt(themeName, stageX, stageY, stageW, stageH) {
  const isDark = themeName === 'dark';
  return [
    `<image x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" preserveAspectRatio="xMidYMid slice" href="data:image/jpeg;base64,${trackerBannerBase64}" />`,
    isDark ? `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="#0d1117" opacity="0.06" />` : '',
  ].join('');
}

function atgArt(themeName, stageX, stageY, stageW, stageH) {
  const isDark = themeName === 'dark';
  const pal = isDark
    ? {
        bgStart: '#181e29',
        bgMid: '#121721',
        bgEnd: '#0d1117',
        radialHex: '#6073a0',
        radialOp: '0.14',
        cross: '#2d3544',
        sheetFill: '#161d28',
        sheetBorder: '#3b4456',
        guide: '#2b3342',
        poolA: '#cbd5e1',
        poolB: '#94a3b8',
        vFill: '#1b222e',
        vStroke: '#30394a',
        vThumbFill: '#222a38',
        vThumbStroke: '#394356',
        playFill: '#a8b5c8',
        titlePill: '#8392a8',
        subPill: '#415068',
        sep: '#2f384a',
        vChevron: '#7c8ba1',
        ciStroke: '#a8b5c8',
        dotFill: '#f0f6fc',
        gFill: '#242d3e',
        gBorder: '#74859f',
        gChevron: '#f0f6fc',
        gSubPill: '#55657d',
      }
    : {
        bgStart: '#f7f7fa',
        bgMid: '#ececf1',
        bgEnd: '#dedee7',
        radialHex: '#ffffff',
        radialOp: '0.88',
        cross: '#c4c4d0',
        sheetFill: '#ffffff',
        sheetBorder: '#b8b8c6',
        guide: '#d4d4e0',
        poolA: '#18181b',
        poolB: '#3f3f46',
        vFill: '#ffffff',
        vStroke: '#dadae2',
        vThumbFill: '#f4f4f7',
        vThumbStroke: '#d2d2dc',
        playFill: '#52525b',
        titlePill: '#ababb8',
        subPill: '#dfdfe7',
        sep: '#e6e6ee',
        vChevron: '#a3a3b0',
        ciStroke: '#52525b',
        dotFill: '#18181b',
        gFill: '#f2f2f6',
        gBorder: '#3f3f46',
        gChevron: '#18181b',
        gSubPill: '#d8d8e2',
      };

  const RIGHT_EDGE = 660;
  const GX = -24;
  const GROUP_W = RIGHT_EDGE - GX;
  const VX = 22;
  const VIDEO_W = RIGHT_EDGE - VX;
  const G_H = 56;
  const V_H = 46;
  const V_GAP = 10;
  const BAR_START = 356;
  const TRUNK_X = 4;
  const CORNER_R = 6;

  const clusters = [
    {
      y: 0,
      groupLabelW: 126,
      groupBarW: 206,
      videos: [
        { labelW: 148, subW: 62, barW: 238, ci: 22 },
        { labelW: 124, subW: 50, barW: 192, ci: 20 },
        { labelW: 138, subW: 58, barW: 168, ci: 21 },
      ],
    },
    {
      y: 280,
      groupLabelW: 110,
      groupBarW: 154,
      videos: [
        { labelW: 136, subW: 54, barW: 176, ci: 20 },
        { labelW: 114, subW: 46, barW: 128, ci: 18 },
      ],
    },
  ];

  function chevronGeom(x, y, width, height, ciHalf) {
    const tip = Math.min(height * 0.45, width * 0.32);
    const cy = +(y + height / 2).toFixed(1);
    const rx = x + width;
    const pathD = [
      `M ${x} ${y}`,
      `L ${(rx - tip).toFixed(1)} ${y}`,
      `L ${rx.toFixed(1)} ${cy}`,
      `L ${(rx - tip).toFixed(1)} ${y + height}`,
      `L ${x} ${y + height}`,
      `Z`,
    ].join(' ');
    const tipCenter = +(rx - tip * 0.38).toFixed(1);
    return {
      pathD,
      cy,
      wStart: +Math.max(x + 6, tipCenter - ciHalf).toFixed(1),
      wEnd: +(tipCenter + ciHalf).toFixed(1),
    };
  }

  let defs = [
    `<pattern id="atg-cross" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M 36.5 40 H 43.5 M 40 36.5 V 43.5" stroke="${pal.cross}" stroke-width="0.9" /></pattern>`,
    `<linearGradient id="atg-bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${pal.bgStart}" /><stop offset="48%" stop-color="${pal.bgMid}" /><stop offset="100%" stop-color="${pal.bgEnd}" /></linearGradient>`,
    `<radialGradient id="atg-glow" cx="46%" cy="38%" r="60%"><stop offset="0%" stop-color="${pal.radialHex}" stop-opacity="${pal.radialOp}" /><stop offset="100%" stop-color="${pal.radialHex}" stop-opacity="0" /></radialGradient>`,
    `<radialGradient id="atg-mask-grad" cx="50%" cy="50%" r="54%"><stop offset="56%" stop-color="#fff" /><stop offset="86%" stop-color="#888" /><stop offset="100%" stop-color="#000" /></radialGradient>`,
    `<mask id="atg-radial-mask"><rect x="0" y="0" width="1440" height="720" fill="url(#atg-mask-grad)" /></mask>`,
    `<linearGradient id="atg-sheen" x1="0%" y1="0%" x2="100%" y2="0%"><stop offset="0%" stop-color="#fff" stop-opacity="0" /><stop offset="50%" stop-color="#fff" stop-opacity="${isDark ? '0.28' : '0.45'}" /><stop offset="100%" stop-color="#fff" stop-opacity="0" /></linearGradient>`,
  ];

  let clusterMarkup = '';
  clusters.forEach((c, cIdx) => {
    const gy = c.y;
    const gBottom = gy + G_H;
    const vTop = gy + G_H + 26;
    const lastVBottom = vTop + (c.videos.length - 1) * (V_H + V_GAP) + V_H - 8;
    const gGeom = chevronGeom(BAR_START, gy + 17, c.groupBarW, 22, 16);
    const gClipId = `atg-g-${cIdx}`;
    defs.push(`<clipPath id="${gClipId}"><path d="${gGeom.pathD}" /></clipPath>`);

    clusterMarkup += `<line x1="${BAR_START}" y1="${gBottom}" x2="${BAR_START}" y2="${lastVBottom}" stroke="${pal.guide}" stroke-width="1.05" stroke-dasharray="3 3" />`;

    c.videos.forEach((v, vIdx) => {
      const vy = vTop + vIdx * (V_H + V_GAP);
      const vMidY = vy + V_H / 2;
      const lineD = `M ${VX} ${vMidY} H ${TRUNK_X + CORNER_R} Q ${TRUNK_X} ${vMidY} ${TRUNK_X} ${vMidY - CORNER_R} V ${gBottom}`;
      clusterMarkup += `<path d="${lineD}" fill="none" stroke="${cIdx === 0 ? pal.poolA : pal.poolB}" stroke-opacity="0.55" stroke-width="1.35" stroke-linecap="round" />`;
    });

    c.videos.forEach((v, vIdx) => {
      const vy = vTop + vIdx * (V_H + V_GAP);
      const vGeom = chevronGeom(BAR_START, vy + 15, v.barW, 16, v.ci);
      const vClipId = `atg-v-${cIdx}-${vIdx}`;
      defs.push(`<clipPath id="${vClipId}"><path d="${vGeom.pathD}" /></clipPath>`);

      clusterMarkup += [
        `<rect x="${VX}" y="${vy}" width="${VIDEO_W}" height="${V_H}" rx="9" fill="${pal.vFill}" stroke="${pal.vStroke}" stroke-width="1.05" />`,
        `<rect x="${VX + 14}" y="${vy + 10}" width="36" height="26" rx="5" fill="${pal.vThumbFill}" stroke="${pal.vThumbStroke}" stroke-width="1.05" />`,
        `<path d="M ${VX + 28.8} ${vy + 18.5} L ${VX + 36.9} ${vy + 23} L ${VX + 28.8} ${vy + 27.5} Z" fill="${pal.playFill}" />`,
        `<rect x="${VX + 64}" y="${vy + 15}" width="${v.labelW}" height="8.5" rx="4.25" fill="${pal.titlePill}" />`,
        `<rect x="${VX + 64}" y="${vy + 28}" width="${v.subW}" height="5.5" rx="2.75" fill="${pal.subPill}" />`,
        `<line x1="${BAR_START}" y1="${vy + 10}" x2="${BAR_START}" y2="${vy + V_H - 10}" stroke="${pal.sep}" stroke-width="1" />`,
        `<path d="${vGeom.pathD}" fill="${pal.vChevron}" />`,
        `<g clip-path="url(#${vClipId})" class="motion"><g><rect x="0" y="0" width="82" height="26" fill="url(#atg-sheen)" transform="translate(${BAR_START - 90}, ${vy + 10}) skewX(-22)" /><animateTransform attributeName="transform" type="translate" values="0 0; 420 0; 420 0" keyTimes="0; 0.25; 1" dur="7s" begin="1.2s" repeatCount="indefinite" /></g></g>`,
        `<line x1="${vGeom.wStart}" y1="${vGeom.cy}" x2="${vGeom.wEnd}" y2="${vGeom.cy}" stroke="${pal.ciStroke}" stroke-opacity="0.4" stroke-width="1.8" stroke-linecap="round" />`,
      ].join('');
    });

    clusterMarkup += `<circle cx="${TRUNK_X}" cy="${gBottom}" r="2.7" fill="${pal.dotFill}" />`;

    clusterMarkup += [
      `<rect x="${GX}" y="${gy}" width="${GROUP_W}" height="${G_H}" rx="10" fill="${pal.gFill}" stroke="${pal.gBorder}" stroke-opacity="0.7" stroke-width="1.4" />`,
      `<g transform="translate(${GX + 18}, ${gy + 19})"><rect x="0.5" y="4.5" width="12.5" height="11" rx="2.2" fill="${pal.vFill}" stroke="${pal.dotFill}" stroke-width="1.45" /><path d="M4.2 1.2 H14.5 A2.2 2.2 0 0 1 16.7 3.4 V12.2" fill="none" stroke="${pal.dotFill}" stroke-width="1.45" stroke-linecap="round" /></g>`,
      `<rect x="${GX + 50}" y="${gy + 22}" width="${c.groupLabelW}" height="12" rx="6" fill="${pal.titlePill}" />`,
      `<rect x="${GX + 50 + c.groupLabelW + 14}" y="${gy + 24}" width="36" height="8" rx="4" fill="${pal.gSubPill}" />`,
      `<line x1="${BAR_START - 22}" y1="${gy + 12}" x2="${BAR_START - 22}" y2="${gy + G_H - 12}" stroke="${pal.sep}" stroke-width="1" />`,
      `<path d="${gGeom.pathD}" fill="${pal.gChevron}" />`,
      `<g clip-path="url(#${gClipId})" class="motion"><g><rect x="0" y="0" width="82" height="34" fill="url(#atg-sheen)" transform="translate(${BAR_START - 90}, ${gy + 11}) skewX(-22)" /><animateTransform attributeName="transform" type="translate" values="0 0; 420 0; 420 0" keyTimes="0; 0.25; 1" dur="7s" begin="1.2s" repeatCount="indefinite" /></g></g>`,
      `<line x1="${gGeom.wStart}" y1="${gGeom.cy}" x2="${gGeom.wEnd}" y2="${gGeom.cy}" stroke="${pal.ciStroke}" stroke-opacity="0.45" stroke-width="2.1" stroke-linecap="round" />`,
    ].join('');
  });

  // Fit 1440x720 nicely into 440x214 (scale ~0.312 -> 449x225, offset slightly so isometric hero fills cleanly)
  const s = 0.32;
  const tx = stageX + (stageW - 1440 * s) / 2;
  const ty = stageY + (stageH - 720 * s) / 2 + 2;
  const isoTransform = `translate(716, 364) scale(1.5, 0.8663) rotate(24) translate(-324, -238)`;

  return {
    defs: defs.join(''),
    body: [
      `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#atg-bg)" />`,
      `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#atg-glow)" />`,
      `<g transform="translate(${snap(tx)}, ${snap(ty)}) scale(${s})" mask="url(#atg-radial-mask)">`,
      `<g transform="${isoTransform}">`,
      `<rect x="-420" y="-360" width="1600" height="1280" fill="url(#atg-cross)" opacity="0.72" />`,
      `<rect x="-44" y="-26" width="740" height="534" rx="18" fill="${pal.sheetFill}" fill-opacity="0.6" stroke="${pal.sheetBorder}" stroke-opacity="0.75" stroke-width="1.3" />`,
      clusterMarkup,
      `</g>`,
      `</g>`,
    ].join(''),
  };
}

function sdsArt(themeName, stageX, stageY, stageW, stageH) {
  const isDark = themeName === 'dark';
  const defs = [
    `<linearGradient id="sds-bg" x1="0%" y1="15%" x2="100%" y2="85%">`,
    `<stop offset="0%" stop-color="${isDark ? '#132a8a' : '#1734a2'}" />`,
    `<stop offset="22%" stop-color="${isDark ? '#201680' : '#251a94'}" />`,
    `<stop offset="52%" stop-color="${isDark ? '#7d3e82' : '#8c488f'}" />`,
    `<stop offset="80%" stop-color="${isDark ? '#b86783' : '#ce7993'}" />`,
    `<stop offset="100%" stop-color="${isDark ? '#dfa59c' : '#f4c2b8'}" />`,
    `</linearGradient>`,
    `<radialGradient id="sds-glow-peach" cx="88%" cy="84%" r="48%"><stop offset="0%" stop-color="#ffd4c4" stop-opacity="${isDark ? '0.34' : '0.52'}" /><stop offset="100%" stop-color="#ffd4c4" stop-opacity="0" /></radialGradient>`,
    `<radialGradient id="sds-shade-blue" cx="6%" cy="20%" r="42%"><stop offset="0%" stop-color="#0e2b9e" stop-opacity="${isDark ? '0.48' : '0.42'}" /><stop offset="100%" stop-color="#0e2b9e" stop-opacity="0" /></radialGradient>`,
    `<radialGradient id="sds-node-glow" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#ffffff" stop-opacity="0.82" /><stop offset="45%" stop-color="#ffffff" stop-opacity="0.24" /><stop offset="100%" stop-color="#ffffff" stop-opacity="0" /></radialGradient>`,
    `<filter id="sds-soft-glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="3.2" /></filter>`,
  ].join('');

  // Cropped Swayable "S" ribbon wireframe matching sds.png
  const S = Math.SQRT1_2;
  const cx = stageX + 388;
  const cy = stageY + 38;
  const r = 14.5;
  const D = 71.5;
  const crossX = cx;
  const crossY = cy + 2 * D;
  const t = 22;

  const pL0 = [cx - r * S, cy + r * S];
  const pR0 = [cx + r * S, cy + r * S];
  const bendP0 = [cx - D + t, cy + D - t];
  const bendP1 = [cx - D, cy + D];
  const bendP2 = [cx - D + t, cy + D + t];

  const strokeAttrs = `fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"`;
  const leftLobePath = `<path d="M ${snap(pL0[0])} ${snap(pL0[1])} L ${snap(bendP0[0])} ${snap(bendP0[1])} Q ${snap(bendP1[0])} ${snap(bendP1[1])} ${snap(bendP2[0])} ${snap(bendP2[1])} L ${snap(crossX + 44)} ${snap(crossY + 44)}" ${strokeAttrs} />`;
  const rightEdgeX = stageX + stageW + 12;
  const upperRightPath = `<path d="M ${snap(pR0[0])} ${snap(pR0[1])} L ${snap(rightEdgeX)} ${snap(cy + (rightEdgeX - cx))}" ${strokeAttrs} />`;
  const lowerRightPath = `<path d="M ${snap(rightEdgeX)} ${snap(crossY - (rightEdgeX - crossX))} L ${snap(crossX - 44)} ${snap(crossY + 44)}" ${strokeAttrs} />`;
  const branchPath = `<path d="M ${snap(cx + r)} ${snap(cy)} L ${snap(stageX + stageW + 6)} ${snap(cy)}" ${strokeAttrs} />`;
  const ring = `<circle cx="${snap(cx)}" cy="${snap(cy)}" r="${r}" fill="none" stroke="#ffffff" stroke-width="2.4" />`;
  const wireframe = `${leftLobePath}${upperRightPath}${lowerRightPath}${branchPath}${ring}`;

  const ringPoint = (deg) => {
    const rad = (deg * Math.PI) / 180;
    return [snap(cx + r * Math.cos(rad)), snap(cy + r * Math.sin(rad))];
  };
  const quadPoint = (u) => {
    const m = 1 - u;
    return [
      snap(m * m * bendP0[0] + 2 * m * u * bendP1[0] + u * u * bendP2[0]),
      snap(m * m * bendP0[1] + 2 * m * u * bendP1[1] + u * u * bendP2[1]),
    ];
  };

  const nodes = [
    [...ringPoint(-108), 11],
    [...ringPoint(-135), 11],
    [snap(pL0[0]), snap(pL0[1]), 11],
    [snap(pR0[0]), snap(pR0[1]), 11],
    [snap(cx + r + 15), snap(cy), 11],
    [snap(cx + r + 27), snap(cy), 11],
    [...quadPoint(0.22), 11],
    [snap(crossX + 26), snap(crossY - 26), 11],
    [snap(crossX), snap(crossY), 15],
  ];

  const staticNodeMarkup =
    `<g class="reduced" style="display:none">` +
    nodes
      .map(
        ([nx, ny, glowR]) =>
          `<circle cx="${nx}" cy="${ny}" r="${glowR}" fill="url(#sds-node-glow)" />` +
          `<circle cx="${nx}" cy="${ny}" r="2.6" fill="#ffffff" />`,
      )
      .join('') +
    `</g>`;

  const pulseDot = (glowR, coreR, pulseDur, pulseBegin) =>
    `<circle cx="0" cy="0" r="${glowR}" fill="url(#sds-node-glow)">` +
    `<animateTransform attributeName="transform" type="scale" values="0.86; 1.16; 0.86" keyTimes="0; 0.5; 1" calcMode="spline" keySplines="0.42 0 0.58 1; 0.42 0 0.58 1" dur="${pulseDur}s" begin="${pulseBegin}s" repeatCount="indefinite" />` +
    `<animate attributeName="opacity" values="0.72; 1; 0.72" keyTimes="0; 0.5; 1" calcMode="spline" keySplines="0.42 0 0.58 1; 0.42 0 0.58 1" dur="${pulseDur}s" begin="${pulseBegin}s" repeatCount="indefinite" />` +
    `</circle>` +
    `<circle cx="0" cy="0" r="${coreR}" fill="#ffffff">` +
    `<animateTransform attributeName="transform" type="scale" values="0.92; 1.08; 0.92" keyTimes="0; 0.5; 1" calcMode="spline" keySplines="0.42 0 0.58 1; 0.42 0 0.58 1" dur="${pulseDur}s" begin="${pulseBegin}s" repeatCount="indefinite" />` +
    `</circle>`;

  const r1 = ringPoint(-108);
  const r2 = ringPoint(-135);
  const ringNodes =
    `<g>` +
    `<animateTransform attributeName="transform" type="rotate" values="0 ${snap(cx)} ${snap(cy)}; 360 ${snap(cx)} ${snap(cy)}" dur="16s" repeatCount="indefinite" />` +
    `<g transform="translate(${r1[0]}, ${r1[1]})">${pulseDot(11, 2.6, 3.8, -0.4)}</g>` +
    `<g transform="translate(${r2[0]}, ${r2[1]})">${pulseDot(11, 2.6, 4.4, -2.1)}</g>` +
    `</g>`;

  const cycleDur = 12;
  const leftEnd = [crossX + 48, crossY + 48];
  const leftLobeMotionD = `M ${snap(pL0[0])} ${snap(pL0[1])} L ${snap(bendP0[0])} ${snap(bendP0[1])} Q ${snap(bendP1[0])} ${snap(bendP1[1])} ${snap(bendP2[0])} ${snap(bendP2[1])} L ${snap(leftEnd[0])} ${snap(leftEnd[1])}`;
  const lenSeg1 = Math.hypot(bendP0[0] - pL0[0], bendP0[1] - pL0[1]);
  const lenQuad = t * (Math.SQRT2 + Math.asinh(1));
  const lenToCross = lenSeg1 + lenQuad + Math.hypot(crossX - bendP2[0], crossY - bendP2[1]);
  const lenTotalLeft = lenToCross + Math.hypot(48, 48);
  const leftCrossFrac = lenToCross / lenTotalLeft;
  const leftCrossPhase = 0.45;
  const leftBegin = -(((leftCrossFrac - leftCrossPhase + 1) % 1) * cycleDur);
  const leftBeginStr = leftBegin.toFixed(2);
  const leftLobeNode =
    `<g>` +
    `<animateMotion path="${leftLobeMotionD}" dur="${cycleDur}s" begin="${leftBeginStr}s" repeatCount="indefinite" />` +
    `<animate attributeName="opacity" values="0; 1; 1; 0" keyTimes="0; 0.08; 0.98; 1" dur="${cycleDur}s" begin="${leftBeginStr}s" repeatCount="indefinite" />` +
    pulseDot(11, 2.6, 3.6, -1.2) +
    `</g>`;

  const lowerSpanD = lenTotalLeft / Math.SQRT2;
  const dStart = 108;
  const dEnd = dStart - lowerSpanD;
  const lowerRightMotionD = `M ${snap(crossX + dStart)} ${snap(crossY - dStart)} L ${snap(crossX + dEnd)} ${snap(crossY - dEnd)}`;
  const lowerCrossFrac = dStart / lowerSpanD;
  const lowerCrossPhase = 0.15;
  const lowerBegin = -(((lowerCrossFrac - lowerCrossPhase + 1) % 1) * cycleDur);
  const lowerBeginStr = lowerBegin.toFixed(2);
  const lowerRightNode =
    `<g>` +
    `<animateMotion path="${lowerRightMotionD}" dur="${cycleDur}s" begin="${lowerBeginStr}s" repeatCount="indefinite" />` +
    pulseDot(11, 2.6, 4.0, -0.7) +
    `</g>`;

  const upperRightMotionD = `M ${snap(pR0[0])} ${snap(pR0[1])} L ${snap(pR0[0] + 122)} ${snap(pR0[1] + 122)}`;
  const upperRightNode =
    `<g>` +
    `<animateMotion path="${upperRightMotionD}" dur="9s" begin="-0.55s" repeatCount="indefinite" />` +
    `<animate attributeName="opacity" values="0; 1; 1; 0" keyTimes="0; 0.08; 0.5; 1" dur="9s" begin="-0.55s" repeatCount="indefinite" />` +
    pulseDot(11, 2.6, 3.4, -1.8) +
    `</g>`;

  const branchMotionD = `M ${snap(cx + r)} ${snap(cy)} L ${snap(cx + r + 144)} ${snap(cy)}`;
  const branchNodes = [
    ['-0.83', -0.3],
    ['-1.50', -1.7],
  ]
    .map(
      ([b, pulseBegin]) =>
        `<g>` +
        `<animateMotion path="${branchMotionD}" dur="8s" begin="${b}s" repeatCount="indefinite" />` +
        `<animate attributeName="opacity" values="0; 1; 1; 0" keyTimes="0; 0.06; 0.42; 1" dur="8s" begin="${b}s" repeatCount="indefinite" />` +
        pulseDot(11, 2.6, 3.2, pulseBegin) +
        `</g>`,
    )
    .join('');

  const crossKeyTimes = '0; 0.07; 0.15; 0.25; 0.37; 0.45; 0.55; 0.78; 1';
  const crossSplines =
    '0 0 1 1; 0.42 0 0.2 1; 0.23 1 0.32 1; 0 0 1 1; 0.42 0 0.2 1; 0.23 1 0.32 1; 0.42 0 0.58 1; 0.42 0 0.58 1';
  const crossAnchor =
    `<g transform="translate(${snap(crossX)}, ${snap(crossY)})">` +
    `<circle cx="0" cy="0" r="15" fill="url(#sds-node-glow)">` +
    `<animateTransform attributeName="transform" type="scale" values="0.86; 0.86; 1.32; 0.86; 0.86; 1.32; 0.86; 0.94; 0.86" keyTimes="${crossKeyTimes}" calcMode="spline" keySplines="${crossSplines}" dur="${cycleDur}s" repeatCount="indefinite" />` +
    `<animate attributeName="opacity" values="0.7; 0.7; 1; 0.7; 0.7; 1; 0.7; 0.82; 0.7" keyTimes="${crossKeyTimes}" calcMode="spline" keySplines="${crossSplines}" dur="${cycleDur}s" repeatCount="indefinite" />` +
    `</circle>` +
    `<circle cx="0" cy="0" r="2.6" fill="#ffffff">` +
    `<animateTransform attributeName="transform" type="scale" values="0.94; 0.94; 1.24; 0.94; 0.94; 1.24; 0.94; 1; 0.94" keyTimes="${crossKeyTimes}" calcMode="spline" keySplines="${crossSplines}" dur="${cycleDur}s" repeatCount="indefinite" />` +
    `</circle>` +
    `</g>`;

  const motionNodeMarkup = `<g class="motion">${ringNodes}${leftLobeNode}${lowerRightNode}${upperRightNode}${branchNodes}${crossAnchor}</g>`;

  const body = [
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#sds-bg)" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#sds-shade-blue)" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#sds-glow-peach)" />`,
    `<g opacity="0.48" filter="url(#sds-soft-glow)">${wireframe}</g>`,
    wireframe,
    motionNodeMarkup,
    staticNodeMarkup,
    `<text x="${stageX + 68}" y="${stageY + 122}" class="sans" font-size="46" font-weight="300" letter-spacing="-1" fill="#ffffff">SDS</text>`,
  ].join('');

  return { defs, body };
}

function motionArt(themeName, stageX, stageY, stageW, stageH) {
  const isDark = themeName === 'dark';
  const baseFill = isDark ? '#111622' : '#f8f8fc';
  const pillFill = isDark ? '#1d2435' : '#ffffff';
  const pillStroke = isDark ? '#323c52' : '#e1e2ec';
  const heroText = isDark ? '#f0f6fc' : '#111113';
  const midText = isDark ? '#bac4d8' : '#4a4a55';
  const softText = isDark ? '#7c89a6' : '#7e7e8f';

  const defs = [
    `<radialGradient id="mc-glow-1" cx="35%" cy="46%" r="48%"><stop offset="0%" stop-color="#8c47ef" stop-opacity="${isDark ? '0.28' : '0.18'}" /><stop offset="100%" stop-color="#8c47ef" stop-opacity="0" /></radialGradient>`,
    `<radialGradient id="mc-glow-2" cx="68%" cy="58%" r="46%"><stop offset="0%" stop-color="#ec46a2" stop-opacity="${isDark ? '0.24' : '0.16'}" /><stop offset="100%" stop-color="#ec46a2" stop-opacity="0" /></radialGradient>`,
    `<radialGradient id="mc-glow-3" cx="52%" cy="32%" r="42%"><stop offset="0%" stop-color="#187ee8" stop-opacity="${isDark ? '0.18' : '0.11'}" /><stop offset="100%" stop-color="#187ee8" stop-opacity="0" /></radialGradient>`,
    `<pattern id="mc-dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="9" cy="9" r="0.8" fill="${isDark ? '#283146' : '#dcdde8'}" /></pattern>`,
  ].join('');

  // Exact metric labels from word-cloud.lottie arranged around the focal center
  const ambientTerms = [
    { text: 'emotional response', x: 34, y: 38, size: 11, color: softText },
    { text: 'familiarity', x: 244, y: 36, size: 11.5, color: softText },
    { text: 'likelihood to vote', x: 312, y: 66, size: 10.5, color: softText },
    { text: 'direct response', x: 28, y: 92, size: 11, color: midText },
    { text: 'support', x: 354, y: 114, size: 11, color: midText },
    { text: 'interest', x: 36, y: 146, size: 11.5, color: midText },
    { text: 'mobilization', x: 320, y: 158, size: 11, color: softText },
    { text: 'brand positivity', x: 88, y: 186, size: 11, color: softText },
    { text: 'purchase intent', x: 246, y: 188, size: 11.5, color: midText },
  ];

  const heroPills = [
    { text: 'recall', x: 112, y: 54, accent: '#5b4ef0', dur: '5.6s', begin: '0s' },
    { text: 'brand lift', x: 196, y: 58, accent: '#ec46a2', dur: '6.4s', begin: '-2.2s' },
    { text: 'consideration', x: 102, y: 98, accent: '#8c47ef', dur: '6.8s', begin: '-1.1s' },
    { text: 'trust', x: 236, y: 100, accent: '#0bb0b2', dur: '5.8s', begin: '-3.4s' },
    { text: 'awareness', x: 158, y: 140, accent: '#187ee8', dur: '7.2s', begin: '-0.8s' },
  ];

  const ambientMarkup = ambientTerms
    .map(
      (t) =>
        `<text x="${stageX + t.x}" y="${stageY + t.y}" class="sans" font-size="${t.size}" font-weight="500" fill="${t.color}">${esc(t.text)}</text>`,
    )
    .join('');

  const pillDefs = [];
  const pillsMarkup = heroPills
    .map((p, idx) => {
      const px = stageX + p.x;
      const py = stageY + p.y;
      const h = 29;
      const pw = Math.round(12 + 6 + 7 + estimateTextWidth(p.text, 12, false) + 14);
      const gid = `mc-p-${idx}`;
      pillDefs.push(
        `<g id="${gid}">` +
          `<rect x="${px}" y="${py}" width="${pw}" height="${h}" rx="${h / 2}" fill="${pillFill}" stroke="${pillStroke}" stroke-width="1" />` +
          `<circle cx="${px + 15}" cy="${py + h / 2}" r="3" fill="${p.accent}" />` +
          `<text x="${px + 24}" y="${py + h / 2 + 4}" class="sans" font-size="12" font-weight="600" fill="${heroText}">${esc(p.text)}</text>` +
          `</g>`,
      );
      return (
        `<g class="motion"><use href="#${gid}" /><animateTransform attributeName="transform" type="translate" values="0 0; 0 -3; 0 0" dur="${p.dur}" begin="${p.begin}" repeatCount="indefinite" /></g>` +
        `<g class="reduced" style="display:none"><use href="#${gid}" /></g>`
      );
    })
    .join('');

  const body = [
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="${baseFill}" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#mc-dots)" opacity="0.65" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#mc-glow-1)" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#mc-glow-2)" />`,
    `<rect x="${stageX}" y="${stageY}" width="${stageW}" height="${stageH}" fill="url(#mc-glow-3)" />`,
    ambientMarkup,
    pillsMarkup,
  ].join('');

  return { defs: defs + pillDefs.join(''), body };
}

function workCardSvg(item, themeName, c) {
  const CW = 440;
  const CH = 384;
  const barH = 34;
  const stageY = barH;
  const stageH = 214;
  const bodyY = stageY + stageH; // 248
  const footerY = 342;

  let stageDefs = '';
  let stageBody = '';

  if (item.art === 'tracker') {
    stageBody = trackerArt(themeName, 0, stageY, CW, stageH);
  } else if (item.art === 'atg') {
    const res = atgArt(themeName, 0, stageY, CW, stageH);
    stageDefs = res.defs;
    stageBody = res.body;
  } else if (item.art === 'sds') {
    const res = sdsArt(themeName, 0, stageY, CW, stageH);
    stageDefs = res.defs;
    stageBody = res.body;
  } else if (item.art === 'motion') {
    const res = motionArt(themeName, 0, stageY, CW, stageH);
    stageDefs = res.defs;
    stageBody = res.body;
  }

  const descLines = wrapLines(item.description, CW - 40, 12.5, 2);
  const descMarkup = descLines
    .map((line, i) => `<text x="20" y="${bodyY + 51 + i * 18}" class="sans" font-size="12.5" fill="${c.text2}">${esc(line)}</text>`)
    .join('');

  const btnW = Math.round(estimateTextWidth(item.cta, 11, false) + 22);
  const btnX = CW - 20 - btnW;

  const content = [
    `<defs><clipPath id="stage-clip"><rect x="0" y="${stageY}" width="${CW}" height="${stageH}" /></clipPath>${stageDefs}</defs>`,
    `<rect width="${CW}" height="${barH}" fill="${c.panel}" />`,
    `<line x1="0" y1="${barH - 0.5}" x2="${CW}" y2="${barH - 0.5}" stroke="${c.line}" />`,
    `<text x="20" y="21" class="mono" font-size="10.5" letter-spacing="0.9" fill="${c.text2}">${esc(item.index)} · ${esc(item.kind)}</text>`,
    `<text x="${CW - 20}" y="21" text-anchor="end" class="mono" font-size="10.5" fill="${c.text3}">${esc(item.year)}</text>`,
    `<g clip-path="url(#stage-clip)">${stageBody}</g>`,
    `<line x1="0" y1="${bodyY - 0.5}" x2="${CW}" y2="${bodyY - 0.5}" stroke="${c.line}" />`,
    `<text x="20" y="${bodyY + 28}" class="sans" font-size="16.5" font-weight="600" letter-spacing="-0.3" fill="${c.text1}">${esc(item.title)}</text>`,
    descMarkup,
    `<line x1="20" y1="${footerY + 0.5}" x2="${CW - 20}" y2="${footerY + 0.5}" stroke="${c.lineFaint}" />`,
    `<text x="20" y="367" class="mono" font-size="10.5" fill="${c.text3}">${esc(item.tags)}</text>`,
    `<rect x="${btnX}" y="350" width="${btnW}" height="25" rx="5" fill="${c.ctaBg}" />`,
    `<text x="${btnX + btnW / 2}" y="366.5" text-anchor="middle" class="sans" font-size="11" font-weight="500" fill="${c.ctaText}">${esc(item.cta)}</text>`,
  ].join('');

  return svgShell(CW, CH, `${item.title}: ${item.description}`, c, content);
}

function stackSvg(themeName, c) {
  const barH = 34;
  const colW = W / stack.columns.length;
  const padX = 20;
  const pillH = 23;
  const gapX = 6;
  const gapY = 7;

  let maxBottomY = 0;
  const colChunks = stack.columns.map((col, colIdx) => {
    const colLeft = colIdx * colW;
    const startX = colLeft + padX;
    const maxX = colLeft + colW - padX;
    let cx = startX;
    let cy = 70;
    let rowCount = 1;

    const pills = col.items
      .map((label) => {
        const pw = Math.ceil(estimateTextWidth(label, 11.5, false) + 20);
        if (cx + pw > maxX && cx > startX) {
          cx = startX;
          cy += pillH + gapY;
          rowCount += 1;
        }
        const rx = snap(cx);
        const ry = snap(cy);
        maxBottomY = Math.max(maxBottomY, ry + pillH);
        cx += pw + gapX;
        return [
          `<rect x="${rx}" y="${ry}" width="${pw}" height="${pillH}" rx="4" fill="${c.pillBg}" stroke="${c.pillStroke}" stroke-width="1" />`,
          `<text x="${snap(rx + pw / 2)}" y="${snap(ry + 15.5)}" text-anchor="middle" class="sans" font-size="11.5" font-weight="500" fill="${c.text1}">${esc(label)}</text>`,
        ].join('');
      })
      .join('');

    if (rowCount > 3) {
      console.warn(`[${themeName}] Stack column "${col.label}" wrapped to ${rowCount} rows`);
    }

    return { colIdx, colLeft, startX, label: col.label, pills };
  });

  const H = Math.max(174, Math.ceil(maxBottomY + 21));
  const colsMarkup = colChunks
    .map(({ colIdx, colLeft, startX, label, pills }) => {
      const divider =
        colIdx > 0
          ? `<line x1="${snap(colLeft) + 0.5}" y1="${barH}" x2="${snap(colLeft) + 0.5}" y2="${H}" stroke="${c.line}" />`
          : '';
      return [
        divider,
        `<text x="${snap(startX)}" y="56" class="mono" font-size="10" letter-spacing="0.9" fill="${c.text3}">${esc(label)}</text>`,
        pills,
      ].join('');
    })
    .join('');
  const content = [
    `<rect width="${W}" height="${barH}" fill="${c.panel}" />`,
    `<line x1="0" y1="${barH - 0.5}" x2="${W}" y2="${barH - 0.5}" stroke="${c.line}" />`,
    `<text x="20" y="21" class="mono" font-size="10.5" letter-spacing="0.9" fill="${c.text2}">${esc(stack.title)}</text>`,
    `<text x="${W - 20}" y="21" text-anchor="end" class="mono" font-size="10.5" fill="${c.text3}">${esc(stack.ctaLabel)}</text>`,
    colsMarkup,
  ].join('');

  return svgShell(W, H, `${stack.title}`, c, content);
}

function linkSvg(link, width, c) {
  const H = 54;
  const content = [
    `<rect x="20" y="25" width="4.5" height="4.5" rx="1" fill="${c.accent}" />`,
    `<text x="33" y="31" class="mono" font-size="11" font-weight="500" letter-spacing="1" fill="${c.text1}">${esc(link.label)}</text>`,
    `<text x="${width - 20}" y="31" text-anchor="end" class="mono" font-size="12" fill="${c.text3}">↗</text>`,
  ].join('');

  return svgShell(width, H, link.label, c, content);
}

function themePicture(name, width, alt) {
  return (
    `<picture>` +
    `<source media="(prefers-color-scheme: dark)" srcset="./profile/generated/${name}-dark.svg?v=${assetVersion}">` +
    `<source media="(prefers-color-scheme: light)" srcset="./profile/generated/${name}-light.svg?v=${assetVersion}">` +
    `<img src="./profile/generated/${name}-light.svg?v=${assetVersion}" width="${width}" alt="${esc(alt)}">` +
    `</picture>`
  );
}

function buildReadme() {
  const headerBlock = `<p align="center"><a href="${profile.siteUrl}">${themePicture('header', '100%', `${profile.name}: ${profile.headline1}`)}</a></p>`;

  const row1 = work
    .slice(0, 2)
    .map((item) => `<a href="${item.url}">${themePicture(item.id, '50%', `${item.title}: ${item.description}`)}</a>`)
    .join('');

  const row2 = work
    .slice(2, 4)
    .map((item) => `<a href="${item.url}">${themePicture(item.id, '50%', `${item.title}: ${item.description}`)}</a>`)
    .join('');

  const stackBlock = `<p align="center"><a href="${stack.ctaUrl}">${themePicture('stack', '100%', `${stack.title}: Design, Engineering, and AI Workflows`)}</a></p>`;

  const linkWidth = `${100 / links.length}%`;
  const linkCells = links
    .map((link, idx) => `<a href="${link.url}">${themePicture(`link-${String(idx + 1).padStart(2, '0')}`, linkWidth, link.label)}</a>`)
    .join('');

  return [
    `<!-- Generated by scripts/build-profile.mjs. Edit profile.config.json, then run node scripts/build-profile.mjs. -->`,
    headerBlock,
    ``,
    `<p align="center">${row1}</p>`,
    ``,
    `<p align="center">${row2}</p>`,
    ``,
    stackBlock,
    ``,
    `<p align="center">${linkCells}</p>`,
    ``,
  ].join('\n');
}

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

const linkW = W / links.length;

for (const [themeName, palette] of Object.entries(themes)) {
  await writeFile(path.join(OUT, `header-${themeName}.svg`), headerSvg(themeName, palette));
  await Promise.all(
    work.map((item) => writeFile(path.join(OUT, `${item.id}-${themeName}.svg`), workCardSvg(item, themeName, palette))),
  );
  await writeFile(path.join(OUT, `stack-${themeName}.svg`), stackSvg(themeName, palette));
  await Promise.all(
    links.map((link, idx) =>
      writeFile(path.join(OUT, `link-${String(idx + 1).padStart(2, '0')}-${themeName}.svg`), linkSvg(link, linkW, palette)),
    ),
  );
}

await writeFile(path.join(ROOT, 'README.md'), buildReadme());
console.log(`Built ${Object.keys(themes).length * (2 + work.length + links.length)} SVGs and README.md (v=${assetVersion}).`);
