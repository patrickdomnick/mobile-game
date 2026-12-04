import {
  DEFAULT_EMBLEM_ID,
  DEFAULT_FRAME_ID,
  getEmblemDef,
  getFrameDef,
  getSkinDef,
  type CosmeticItemDef,
} from '../cosmetics';

export type AvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface PearlAvatarRenderOpts {
  initials: string;
  avatarColor: string;
  avatarSkin?: string | null;
  avatarFrame?: string | null;
  avatarEmblem?: string | null;
  size?: AvatarSize;
  isOpenSpot?: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

function renderEmblemSvg(emblemId: string): SVGSVGElement | null {
  const svg = svgEl('svg', {
    class: `lb-emblem-svg emblem-${emblemId}`,
    viewBox: '0 0 24 24',
    'aria-hidden': 'true',
  });

  switch (emblemId) {
    case 'emblem-heart':
      svg.append(
        svgEl('path', {
          d: 'M12 20.4c-.35 0-.68-.13-.94-.37C6.2 15.65 3.6 13.1 3.6 9.45 3.6 6.72 5.74 4.6 8.4 4.6c1.52 0 2.94.73 3.6 1.92.66-1.19 2.08-1.92 3.6-1.92 2.66 0 4.8 2.12 4.8 4.85 0 3.65-2.6 6.2-7.46 10.58-.26.24-.59.37-.94.37Z',
          fill: 'currentColor',
        }),
      );
      return svg;

    case 'emblem-star':
      svg.append(
        svgEl('path', {
          d: 'M12 2.4L14.55 9.45L21.6 12L14.55 14.55L12 21.6L9.45 14.55L2.4 12L9.45 9.45Z',
          fill: 'currentColor',
        }),
      );
      return svg;

    case 'emblem-blossom':
      for (let i = 0; i < 5; i++) {
        const angle = (i * 72 - 90) * (Math.PI / 180);
        const cx = (12 + Math.cos(angle) * 4.7).toFixed(2);
        const cy = (12 + Math.sin(angle) * 4.7).toFixed(2);
        svg.append(svgEl('circle', { cx, cy, r: '3.1', fill: 'currentColor' }));
      }
      svg.append(svgEl('circle', { cx: '12', cy: '12', r: '2.2', fill: 'currentColor', opacity: '0.45' }));
      return svg;

    case 'emblem-diamond':
      svg.append(
        svgEl('path', {
          d: 'M12 2.6L19.6 12L12 21.4L4.4 12Z',
          fill: 'currentColor',
        }),
        svgEl('path', {
          d: 'M12 5.8L16.5 12L12 18.2L7.5 12Z',
          fill: 'currentColor',
          opacity: '0.32',
        }),
      );
      return svg;

    case 'emblem-moon':
      svg.append(
        svgEl('path', {
          d: 'M15.6 3.5a8.6 8.6 0 1 0 5.3 15.3 7.2 7.2 0 0 1-8.8-11.2 7.1 7.1 0 0 1 3.5-4.1Z',
          fill: 'currentColor',
        }),
      );
      return svg;

    case 'emblem-snowflake':
      svg.append(
        svgEl('path', {
          d: 'M12 2.8v18.4M4 7.4l16 9.2M20 7.4l-16 9.2',
          stroke: 'currentColor',
          'stroke-width': '2.1',
          'stroke-linecap': 'round',
          fill: 'none',
        }),
        svgEl('path', {
          d: 'M9.7 5.1L12 7.2l2.3-2.1M9.7 18.9L12 16.8l2.3 2.1M5.1 10.6L7.9 9.7l-.6-2.9M18.9 13.4L16.1 14.3l.6 2.9',
          stroke: 'currentColor',
          'stroke-width': '1.6',
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          fill: 'none',
        }),
      );
      return svg;

    case 'emblem-bolt':
      svg.append(
        svgEl('path', {
          d: 'M13.5 2.5L5.2 13.2h6.1l-1.1 8.3L18.8 10.8h-6.1l.8-8.3Z',
          fill: 'currentColor',
        }),
      );
      return svg;

    case 'emblem-clover':
      svg.append(
        svgEl('circle', { cx: '12', cy: '7.4', r: '3.4', fill: 'currentColor' }),
        svgEl('circle', { cx: '7.4', cy: '12', r: '3.4', fill: 'currentColor' }),
        svgEl('circle', { cx: '16.6', cy: '12', r: '3.4', fill: 'currentColor' }),
        svgEl('circle', { cx: '12', cy: '16.6', r: '3.4', fill: 'currentColor' }),
        svgEl('rect', { x: '11.1', y: '16.8', width: '1.8', height: '4.4', rx: '0.9', fill: 'currentColor' }),
      );
      return svg;

    case 'emblem-sun':
      svg.append(svgEl('circle', { cx: '12', cy: '12', r: '4.6', fill: 'currentColor' }));
      for (let i = 0; i < 8; i++) {
        const a = (i * 45 * Math.PI) / 180;
        const x1 = (12 + Math.cos(a) * 6.5).toFixed(2);
        const y1 = (12 + Math.sin(a) * 6.5).toFixed(2);
        const x2 = (12 + Math.cos(a) * 9.5).toFixed(2);
        const y2 = (12 + Math.sin(a) * 9.5).toFixed(2);
        svg.append(
          svgEl('line', {
            x1,
            y1,
            x2,
            y2,
            stroke: 'currentColor',
            'stroke-width': '2',
            'stroke-linecap': 'round',
          }),
        );
      }
      return svg;

    case 'emblem-crown':
      svg.append(
        svgEl('path', {
          d: 'M3.6 17.6L4.8 7.6l4.4 4L12 5.4l2.8 6.2 4.4-4 1.2 10H3.6Zm1.1 2.2h14.6a.9.9 0 0 1 0 1.8H4.7a.9.9 0 0 1 0-1.8Z',
          fill: 'currentColor',
        }),
      );
      return svg;

    case 'emblem-fir-tree':
      svg.append(
        svgEl('path', {
          d: 'M12 5.2L16.4 10.6H14.3L18.2 15.4H15.6L19.6 20H4.4L8.4 15.4H5.8L9.7 10.6H7.6Z',
          fill: 'currentColor',
        }),
        svgEl('rect', { x: '10.6', y: '19.4', width: '2.8', height: '3', rx: '0.6', fill: 'currentColor', opacity: '0.7' }),
        svgEl('path', {
          d: 'M12 0.8l1 2.1 2.3.3-1.7 1.6.4 2.3L12 6l-2 1.1.4-2.3-1.7-1.6 2.3-.3Z',
          fill: '#ffd954',
          stroke: '#b57b00',
          'stroke-width': '0.5',
          'stroke-linejoin': 'round',
        }),
      );
      return svg;

    default:
      return null;
  }
}

function renderFrameSvg(frameId: string, animated?: boolean): SVGSVGElement | null {
  const svg = svgEl('svg', {
    class: `lb-frame-svg frame-${frameId}${animated ? ' is-anim-frame' : ''}`,
    viewBox: '0 0 64 64',
    'aria-hidden': 'true',
  });

  switch (frameId) {
    case 'frame-stitch':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.5',
          fill: 'none',
          stroke: '#f8e9c8',
          'stroke-width': '2.4',
          'stroke-dasharray': '4.5 3.6',
          'stroke-linecap': 'round',
        }),
      );
      return svg;

    case 'frame-bezel':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.2',
          fill: 'none',
          stroke: '#f7c948',
          'stroke-width': '3.2',
        }),
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '29.2',
          fill: 'none',
          stroke: 'rgba(255, 248, 214, 0.7)',
          'stroke-width': '1',
        }),
      );
      return svg;

    case 'frame-sparkles':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '26.8',
          fill: 'none',
          stroke: 'rgba(255, 232, 160, 0.75)',
          'stroke-width': '1.6',
        }),
        svgEl('path', {
          d: 'M12 7l1.3 3.2L16.5 11.5l-3.2 1.3L12 16l-1.3-3.2L7.5 11.5l3.2-1.3Z',
          fill: '#ffe999',
        }),
        svgEl('path', {
          d: 'M52 46l1.1 2.7L55.8 49.8l-2.7 1.1L52 53.6l-1.1-2.7L48.2 49.8l2.7-1.1Z',
          fill: '#ffffff',
        }),
        svgEl('circle', { cx: '53', cy: '14', r: '2.1', fill: '#ffe082' }),
      );
      return svg;

    case 'frame-blossom': {
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27',
          fill: 'none',
          stroke: '#f8a5c2',
          'stroke-width': '2.2',
        }),
      );
      for (const [bx, by] of [
        [13, 13],
        [51, 51],
      ]) {
        for (let i = 0; i < 5; i++) {
          const a = (i * 72 * Math.PI) / 180;
          svg.append(
            svgEl('circle', {
              cx: (bx + Math.cos(a) * 3.1).toFixed(1),
              cy: (by + Math.sin(a) * 3.1).toFixed(1),
              r: '2.1',
              fill: '#ffb8d4',
            }),
          );
        }
        svg.append(svgEl('circle', { cx: bx, cy: by, r: '1.8', fill: '#ffe57f' }));
      }
      return svg;
    }

    case 'frame-circuit':
      svg.append(
        svgEl('polygon', {
          points: '32,3 54,14 61,32 54,50 32,61 10,50 3,32 10,14',
          fill: 'none',
          stroke: '#1df5ff',
          'stroke-width': '2.3',
          'stroke-linejoin': 'round',
        }),
        svgEl('circle', { cx: '32', cy: '3', r: '2.3', fill: '#ff3bd4' }),
        svgEl('circle', { cx: '61', cy: '32', r: '2.3', fill: '#1df5ff' }),
        svgEl('circle', { cx: '32', cy: '61', r: '2.3', fill: '#ff3bd4' }),
        svgEl('circle', { cx: '3', cy: '32', r: '2.3', fill: '#1df5ff' }),
      );
      return svg;

    case 'frame-pop': {
      const pts: string[] = [];
      for (let i = 0; i < 24; i++) {
        const a = (i * 15 * Math.PI) / 180;
        const r = i % 2 === 0 ? 30.8 : 26.2;
        pts.push(`${(32 + Math.cos(a) * r).toFixed(1)},${(32 + Math.sin(a) * r).toFixed(1)}`);
      }
      svg.append(
        svgEl('polygon', {
          points: pts.join(' '),
          fill: 'none',
          stroke: '#16161a',
          'stroke-width': '3.4',
          'stroke-linejoin': 'round',
        }),
        svgEl('polygon', {
          points: pts.join(' '),
          fill: 'none',
          stroke: '#ffe135',
          'stroke-width': '1.8',
          'stroke-linejoin': 'round',
        }),
      );
      return svg;
    }

    case 'frame-filigree':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.4',
          fill: 'none',
          stroke: '#e6c57a',
          'stroke-width': '2.2',
        }),
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '30',
          fill: 'none',
          stroke: '#a687ff',
          'stroke-width': '1.4',
          'stroke-dasharray': '2 3',
        }),
        svgEl('path', {
          d: 'M32 1.5l2.8 4.2L32 9.8l-2.8-4.1Z M32 54.2l2.8 4.2L32 62.5l-2.8-4.1Z M1.5 32l4.2-2.8L9.8 32l-4.1 2.8Z M54.2 32l4.2-2.8L62.5 32l-4.1 2.8Z',
          fill: '#f7d88b',
        }),
      );
      return svg;

    case 'frame-holly':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.4',
          fill: 'none',
          stroke: '#249c54',
          'stroke-width': '3.4',
        }),
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '29.4',
          fill: 'none',
          stroke: '#f5cb5c',
          'stroke-width': '1.2',
        }),
        svgEl('circle', { cx: '29.2', cy: '4.5', r: '2.5', fill: '#e8244f' }),
        svgEl('circle', { cx: '34.8', cy: '4.5', r: '2.5', fill: '#e8244f' }),
        svgEl('circle', { cx: '32', cy: '7.5', r: '2.3', fill: '#ff4f76' }),
      );
      return svg;

    case 'frame-laurel': {
      svg.append(
        svgEl('path', {
          d: 'M24 58C11 53 4 41 4 28c0-9 4-17 11-22',
          fill: 'none',
          stroke: '#f2c75c',
          'stroke-width': '2.4',
          'stroke-linecap': 'round',
        }),
        svgEl('path', {
          d: 'M40 58c13-5 20-17 20-30 0-9-4-17-11-22',
          fill: 'none',
          stroke: '#f2c75c',
          'stroke-width': '2.4',
          'stroke-linecap': 'round',
        }),
      );
      for (const deg of [135, 165, 195, 225, 45, 15, -15, -45]) {
        const a = (deg * Math.PI) / 180;
        const cx = (32 + Math.cos(a) * 28.2).toFixed(1);
        const cy = (32 + Math.sin(a) * 28.2).toFixed(1);
        svg.append(
          svgEl('ellipse', {
            cx,
            cy,
            rx: '3.2',
            ry: '1.7',
            fill: '#ffe07d',
            transform: `rotate(${deg + 65} ${cx} ${cy})`,
          }),
        );
      }
      return svg;
    }

    case 'frame-orbit':
      svg.append(
        svgEl('ellipse', {
          cx: '32',
          cy: '32',
          rx: '30.5',
          ry: '12.5',
          fill: 'none',
          stroke: '#8cecff',
          'stroke-width': '2',
          transform: 'rotate(-24 32 32)',
        }),
        svgEl('circle', { class: 'lb-orbit-gem', cx: '58', cy: '20', r: '3.1', fill: '#ffe678' }),
        svgEl('circle', { cx: '6', cy: '44', r: '2.2', fill: '#a5f3ff' }),
      );
      return svg;

    case 'frame-diamond': {
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.6',
          fill: 'none',
          stroke: '#bdefff',
          'stroke-width': '2.4',
        }),
      );
      for (let i = 0; i < 8; i++) {
        const a = (i * 45 * Math.PI) / 180;
        const cx = (32 + Math.cos(a) * 27.6).toFixed(1);
        const cy = (32 + Math.sin(a) * 27.6).toFixed(1);
        svg.append(
          svgEl('circle', {
            cx,
            cy,
            r: i % 2 === 0 ? '2.8' : '2.1',
            fill: i % 2 === 0 ? '#ffffff' : '#8cecff',
            stroke: '#4094b8',
            'stroke-width': '0.7',
          }),
        );
      }
      return svg;
    }

    case 'frame-sovereign':
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.6',
          fill: 'none',
          stroke: '#ffcf48',
          'stroke-width': '3',
        }),
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '30',
          fill: 'none',
          stroke: '#fff1a8',
          'stroke-width': '1.1',
        }),
        svgEl('path', {
          d: 'M21 8.5L23.5 1l5 4.2L32 0l3.5 5.2 5-4.2 2.5 7.5Z',
          fill: '#ffd954',
          stroke: '#b57b00',
          'stroke-width': '0.9',
          'stroke-linejoin': 'round',
        }),
        svgEl('circle', { cx: '32', cy: '4.6', r: '1.5', fill: '#ff3b7f' }),
      );
      return svg;

    case 'frame-fairy-lights': {
      // Gently sagging wire with 8 warm festive bulbs; bulbs twinkle in staggered CSS phases
      svg.append(
        svgEl('circle', {
          cx: '32',
          cy: '32',
          r: '27.6',
          fill: 'none',
          stroke: '#1f3b2a',
          'stroke-width': '1.6',
        }),
      );
      const bulbColors = ['#ff4f5e', '#ffd954', '#3ee07a', '#4fb8ff'];
      for (let i = 0; i < 8; i++) {
        const deg = i * 45 + 22.5;
        const a = (deg * Math.PI) / 180;
        const cx = (32 + Math.cos(a) * 27.6).toFixed(1);
        const cy = (32 + Math.sin(a) * 27.6).toFixed(1);
        const color = bulbColors[i % bulbColors.length];
        svg.append(
          svgEl('ellipse', {
            class: `lb-fairy-bulb lb-fairy-bulb-${i % 2}`,
            cx,
            cy,
            rx: '2.4',
            ry: '3.3',
            fill: color,
            stroke: 'rgba(255, 255, 255, 0.55)',
            'stroke-width': '0.6',
            transform: `rotate(${deg + 90} ${cx} ${cy})`,
            style: `--bulb-glow: ${color}`,
          }),
        );
      }
      return svg;
    }

    default:
      return null;
  }
}

export function createPearlAvatar(opts: PearlAvatarRenderOpts): HTMLSpanElement {
  const size = opts.size ?? 'md';
  const wrap = document.createElement('span');
  wrap.className = `lb-avatar-wrap lb-avatar-wrap-${size}`;
  wrap.setAttribute('aria-hidden', 'true');

  const skinDef = getSkinDef(opts.avatarSkin);
  const frameDef = getFrameDef(opts.avatarFrame ?? DEFAULT_FRAME_ID);
  const emblemDef = getEmblemDef(opts.avatarEmblem ?? DEFAULT_EMBLEM_ID);

  const orb = document.createElement('span');
  const classes = ['lb-avatar', `lb-avatar-${size}`];
  if (opts.isOpenSpot) {
    classes.push('is-open-orb');
  }
  if (skinDef) {
    classes.push(`skin-${skinDef.id}`);
    if (skinDef.darkInk) classes.push('is-dark-ink');
    if (skinDef.animated) classes.push('is-anim-skin');
    orb.style.setProperty('--orb-color', skinDef.colorHex);
  } else {
    orb.style.setProperty('--orb-color', opts.avatarColor || '#f5b82e');
  }
  orb.className = classes.join(' ');

  if (!opts.isOpenSpot && emblemDef && emblemDef.id !== DEFAULT_EMBLEM_ID) {
    const emblemSvg = renderEmblemSvg(emblemDef.id);
    if (emblemSvg) {
      orb.append(emblemSvg);
    } else {
      orb.textContent = opts.initials;
    }
  } else {
    orb.textContent = opts.initials;
  }

  wrap.append(orb);

  if (!opts.isOpenSpot && frameDef && frameDef.id !== DEFAULT_FRAME_ID) {
    const frameSvg = renderFrameSvg(frameDef.id, frameDef.animated);
    if (frameSvg) {
      wrap.append(frameSvg);
    }
  }

  return wrap;
}

export function createCosmeticSwatch(
  item: CosmeticItemDef,
  previewInitials: string,
  baseSkinId: string,
): HTMLSpanElement {
  if (item.slot === 'skin') {
    return createPearlAvatar({
      initials: previewInitials,
      avatarColor: item.colorHex,
      avatarSkin: item.id,
      avatarFrame: DEFAULT_FRAME_ID,
      avatarEmblem: DEFAULT_EMBLEM_ID,
      size: 'md',
    });
  }
  if (item.slot === 'frame') {
    return createPearlAvatar({
      initials: previewInitials,
      avatarColor: getSkinDef(baseSkinId)?.colorHex ?? '#f5b82e',
      avatarSkin: baseSkinId,
      avatarFrame: item.id,
      avatarEmblem: DEFAULT_EMBLEM_ID,
      size: 'md',
    });
  }
  return createPearlAvatar({
    initials: previewInitials,
    avatarColor: getSkinDef(baseSkinId)?.colorHex ?? '#f5b82e',
    avatarSkin: baseSkinId,
    avatarFrame: DEFAULT_FRAME_ID,
    avatarEmblem: item.id,
    size: 'md',
  });
}
