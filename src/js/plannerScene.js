// Flat Interactive SVG 7-Segment Weekly Progress Dial (zero WebGL / Three.js)
// Preserves exact controller contract: { setSelectedDay, setWeekProgress, setWeekDayColors, pause, resume, destroy }

const DAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const DAY_COUNT = 7;
const SVG_NS = 'http://www.w3.org/2000/svg';

const CX = 90;
const CY = 90;
const RADIUS = 62;
const LABEL_RADIUS = 80;
const STEP_DEG = 360 / DAY_COUNT;
const ARC_SPAN_DEG = 40; // Crisp gap between the 7 day arcs
const START_OFFSET_DEG = -90; // T2 starts at 12 o'clock and moves clockwise

const COLOR_EMERALD = '#22c55e';
const COLOR_SILVER = '#d8dce6';

function clamp01(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

function normalizeIdx(idx) {
  const n = Math.trunc(Number(idx));
  if (!Number.isFinite(n)) return 0;
  return ((n % DAY_COUNT) + DAY_COUNT) % DAY_COUNT;
}

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

export function initPlannerDial(mountEl, { onSelectDay } = {}) {
  if (!mountEl) {
    return {
      setSelectedDay() {},
      setWeekProgress() {},
      setWeekDayColors() {},
      pause() {},
      resume() {},
      destroy() {},
    };
  }

  let selectedIndex = 0;
  let ratios = new Array(DAY_COUNT).fill(0);
  let colors = new Array(DAY_COUNT).fill(null);

  const arcLength = (2 * Math.PI * RADIUS * ARC_SPAN_DEG) / 360;

  // Clear mount and build crisp SVG
  mountEl.innerHTML = '';
  const svg = createSvgEl('svg', {
    viewBox: '0 0 180 180',
    class: 'planner-svg-dial',
    role: 'group',
    'aria-label': 'Vòng tiến độ 7 ngày từ Thứ 2 đến Chủ nhật',
  });

  // Subtle ambient center circle
  svg.appendChild(
    createSvgEl('circle', {
      cx: CX,
      cy: CY,
      r: 44,
      fill: 'rgba(255, 255, 255, 0.025)',
      stroke: 'rgba(255, 255, 255, 0.07)',
      'stroke-width': 1,
    })
  );

  const segments = [];

  for (let i = 0; i < DAY_COUNT; i += 1) {
    const centerDeg = START_OFFSET_DEG + i * STEP_DEG;
    const startDeg = centerDeg - ARC_SPAN_DEG / 2;
    const endDeg = centerDeg + ARC_SPAN_DEG / 2;
    const d = describeArc(CX, CY, RADIUS, startDeg, endDeg);

    const group = createSvgEl('g', {
      class: 'planner-svg-seg',
      role: 'button',
      tabindex: '0',
      'aria-label': `Chọn ${DAY_LABELS[i]}`,
      'data-day-idx': String(i),
    });

    // Invisible wider hit arc for effortless click/touch
    const hit = createSvgEl('path', {
      d,
      fill: 'none',
      stroke: 'transparent',
      'stroke-width': 22,
      'stroke-linecap': 'round',
    });

    // Recessed dark track
    const track = createSvgEl('path', {
      d,
      fill: 'none',
      class: 'planner-svg-track',
      stroke: 'rgba(255, 255, 255, 0.1)',
      'stroke-width': 7,
      'stroke-linecap': 'round',
    });

    // Luminous progress arc
    const fill = createSvgEl('path', {
      d,
      fill: 'none',
      class: 'planner-svg-fill',
      stroke: COLOR_SILVER,
      'stroke-width': 7,
      'stroke-linecap': 'round',
      'stroke-dasharray': arcLength.toFixed(2),
      'stroke-dashoffset': arcLength.toFixed(2),
    });

    // Day label around ring (>= 12px rendered via CSS/viewBox scaling)
    const lp = polarToCartesian(CX, CY, LABEL_RADIUS, centerDeg);
    const label = createSvgEl('text', {
      x: lp.x.toFixed(2),
      y: lp.y.toFixed(2),
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      class: 'planner-svg-label',
    });
    label.textContent = DAY_LABELS[i];

    const activate = () => {
      selectedIndex = i;
      render();
      if (typeof onSelectDay === 'function') {
        onSelectDay(i);
      }
    };

    group.addEventListener('click', activate);
    group.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activate();
      }
    });

    group.appendChild(hit);
    group.appendChild(track);
    group.appendChild(fill);
    group.appendChild(label);
    svg.appendChild(group);

    segments.push({ group, track, fill, label });
  }

  // Center live telemetry
  const centerDay = createSvgEl('text', {
    x: CX,
    y: CY - 10,
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
    class: 'planner-svg-center-day',
  });
  const centerPct = createSvgEl('text', {
    x: CX,
    y: CY + 11,
    'text-anchor': 'middle',
    'dominant-baseline': 'central',
    class: 'planner-svg-center-pct',
  });
  svg.appendChild(centerDay);
  svg.appendChild(centerPct);

  mountEl.appendChild(svg);

  function render() {
    for (let i = 0; i < DAY_COUNT; i += 1) {
      const seg = segments[i];
      const ratio = clamp01(ratios[i]);
      const isComplete = ratio >= 1;
      const isSelected = i === selectedIndex;
      const rawColor = colors[i];
      const strokeColor = isComplete ? COLOR_EMERALD : rawColor || COLOR_SILVER;

      seg.group.classList.toggle('is-selected', isSelected);
      seg.group.setAttribute('aria-pressed', String(isSelected));
      seg.track.setAttribute('stroke', isSelected ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.09)');
      seg.track.setAttribute('stroke-width', isSelected ? '9' : '6.5');

      const dashOffset = ratio > 0 ? arcLength * (1 - ratio) : arcLength;
      seg.fill.setAttribute('stroke', strokeColor);
      seg.fill.setAttribute('stroke-width', isSelected ? '9' : '6.5');
      seg.fill.setAttribute('stroke-dashoffset', dashOffset.toFixed(2));
      seg.fill.style.opacity = ratio > 0 ? '1' : '0';

      seg.label.setAttribute('fill', isSelected ? '#f5f5f7' : rawColor || '#8e95a6');
      seg.label.setAttribute('font-weight', isSelected ? '700' : '500');
    }

    const activeRatio = clamp01(ratios[selectedIndex]);
    const activeColor = activeRatio >= 1 ? COLOR_EMERALD : colors[selectedIndex] || '#f5f5f7';
    centerDay.textContent = DAY_LABELS[selectedIndex];
    centerPct.textContent = `${Math.round(activeRatio * 100)}%`;
    centerPct.setAttribute('fill', activeColor);
  }

  render();

  return {
    setSelectedDay(index0to6) {
      selectedIndex = normalizeIdx(index0to6);
      render();
    },
    setWeekProgress(ratiosArray7) {
      if (Array.isArray(ratiosArray7)) {
        for (let i = 0; i < DAY_COUNT; i += 1) {
          ratios[i] = clamp01(ratiosArray7[i]);
        }
        render();
      }
    },
    setWeekDayColors(hexArray7) {
      if (Array.isArray(hexArray7)) {
        for (let i = 0; i < DAY_COUNT; i += 1) {
          const val = hexArray7[i];
          colors[i] = typeof val === 'string' && val.trim() ? val.trim() : null;
        }
        render();
      }
    },
    pause() {},
    resume() {
      render();
    },
    destroy() {
      mountEl.innerHTML = '';
    },
  };
}
