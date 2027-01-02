// B5: Force-directed Knowledge Atlas (Canvas 2D, zero deps)
// Colorblind-safe oklch mastery ramp + NFC Vietnamese label wrapping with Intl.Segmenter

import { toLocalDateKey } from './srs.js';

export function wrapVietnameseLabel(text = '', maxChars = 16) {
  const clean = String(text || '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];

  let words;
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const seg = new Intl.Segmenter('vi', { granularity: 'word' });
    words = [];
    for (const part of seg.segment(clean)) {
      if (part.isWordLike || part.segment.trim()) {
        words.push(part.segment.trim());
      }
    }
  } else {
    words = clean.split(' ');
  }

  const lines = [];
  let current = '';
  for (const w of words) {
    if (!w) continue;
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
      if (lines.length === 1 && current.length > maxChars) {
        lines.push(`${current.slice(0, maxChars - 1)}…`);
        return lines;
      }
    }
    if (lines.length === 2) break;
  }
  if (current && lines.length < 2) lines.push(current);
  return lines.slice(0, 2);
}

// Colorblind-safe oklch ramp (silver -> warm amber -> sky blue -> luminous teal; no red/green pair)
export function masteryToOklch(percent = 0, practiced = false) {
  if (!practiced) return 'oklch(0.68 0.02 250)';
  const p = Number(percent) || 0;
  if (p < 50) return 'oklch(0.75 0.16 55)';
  if (p < 80) return 'oklch(0.76 0.13 220)';
  return 'oklch(0.80 0.15 165)';
}

export function buildAtlasGraphData({
  subjects = [],
  allQuestions = [],
  lessonStats = {},
  srsCards = {},
  now = new Date(),
} = {}) {
  const todayKey = toLocalDateKey(now);
  const lessonsById = new Map();

  for (const q of allQuestions) {
    if (!q || !q.lessonId) continue;
    if (!lessonsById.has(q.lessonId)) {
      lessonsById.set(q.lessonId, {
        lessonId: q.lessonId,
        subjectId: q.subjectId || 'tin-hoc',
        code: String(q.lessonCode || 'Bài').normalize('NFC'),
        title: String(q.lessonTitle || q.lessonCode || 'Bài học').normalize('NFC'),
        questionIds: [],
      });
    }
    lessonsById.get(q.lessonId).questionIds.push(q.id);
  }

  const nodes = [];
  const edges = [];
  const subjCount = Math.max(1, subjects.length);

  subjects.forEach((subj, sIdx) => {
    const angle = (sIdx / subjCount) * Math.PI * 2 - Math.PI / 2;
    const radius = 195;
    const sx = Math.cos(angle) * radius;
    const sy = Math.sin(angle) * radius;
    const subjNodeId = `subj:${subj.id}`;

    const subjLessons = [...lessonsById.values()].filter((l) => l.subjectId === subj.id);
    const totalQ = subjLessons.reduce((a, l) => a + l.questionIds.length, 0);

    nodes.push({
      id: subjNodeId,
      kind: 'subject',
      subjectId: subj.id,
      label: String(subj.shortName || subj.name).normalize('NFC'),
      lines: [String(subj.shortName || subj.name).normalize('NFC')],
      color: 'oklch(0.88 0.015 250)',
      accent: subj.accent || '#e5e7eb',
      radius: 22,
      questionCount: totalQ,
      mastery: 0,
      practiced: false,
      dueCount: 0,
      x: sx,
      y: sy,
      vx: 0,
      vy: 0,
    });

    const lCount = Math.max(1, subjLessons.length);
    subjLessons.forEach((l, lIdx) => {
      const subAngle = angle + ((lIdx - (lCount - 1) / 2) / Math.max(1, lCount)) * 1.15;
      const lRad = 68 + (lIdx % 2) * 26;
      const st = lessonStats?.[l.lessonId] || null;
      const practiced = Boolean(st && (Number(st.sessions) > 0 || Number(st.attempted) > 0));
      const mastery = practiced ? Math.round(Number(st.bestPercent) || 0) : 0;

      let dueCount = 0;
      for (const qid of l.questionIds) {
        const card = srsCards?.[qid];
        if (card && !card.suspended && typeof card.dueDate === 'string' && card.dueDate <= todayKey) {
          dueCount += 1;
        }
      }

      const nodeId = `lesson:${l.lessonId}`;
      nodes.push({
        id: nodeId,
        kind: 'lesson',
        subjectId: subj.id,
        lessonId: l.lessonId,
        lessonCode: l.code,
        lessonTitle: l.title,
        label: `${l.code}: ${l.title}`.normalize('NFC'),
        lines: wrapVietnameseLabel(l.code, 14),
        color: masteryToOklch(mastery, practiced),
        accent: subj.accent || '#e5e7eb',
        radius: Math.max(10, Math.min(18, 9 + Math.sqrt(l.questionIds.length) * 1.4)),
        questionCount: l.questionIds.length,
        mastery,
        practiced,
        dueCount,
        x: sx + Math.cos(subAngle) * lRad,
        y: sy + Math.sin(subAngle) * lRad,
        vx: 0,
        vy: 0,
      });

      edges.push({
        source: subjNodeId,
        target: nodeId,
        targetLen: 64 + (lIdx % 2) * 18,
      });
    });
  });

  return { nodes, edges };
}

/**
 * @param {HTMLCanvasElement | null} canvas
 * @param {{ nodes: any[], edges: any[] }} graphData
 * @param {{ onSelectLesson?: (node: any) => void, onHoverNode?: (node: any) => void }} [opts]
 */
export function initAtlasCanvas(canvas, graphData, { onSelectLesson, onHoverNode } = {}) {
  if (!canvas || !graphData) return { destroy() {}, resetView() {} };
  const ctx = canvas.getContext('2d');
  if (!ctx) return { destroy() {}, resetView() {} };

  const nodes = graphData.nodes.map((n) => ({ ...n }));
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const edges = graphData.edges
    .map((e) => ({ s: nodeMap.get(e.source), t: nodeMap.get(e.target), targetLen: e.targetLen || 68 }))
    .filter((e) => e.s && e.t);

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  let width = 800;
  let height = 520;
  let dpr = Math.min(2, window.devicePixelRatio || 1);
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let hoveredId = null;
  let rafId = null;
  let destroyed = false;
  let dragging = false;
  let dragMoved = false;
  let lastX = 0;
  let lastY = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    width = Math.max(280, Math.round(rect.width || 800));
    height = Math.max(320, Math.round(rect.height || 520));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
  };

  const stepPhysics = () => {
    let totalEnergy = 0;

    // Pairwise repulsion
    for (let i = 0; i < nodes.length; i += 1) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j += 1) {
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const distSq = dx * dx + dy * dy + 0.01;
        const dist = Math.sqrt(distSq);
        const minDist = (a.radius + b.radius) * 1.9;
        if (dist < 140) {
          const repulse = dist < minDist ? 900 / distSq : 260 / distSq;
          const fx = (dx / dist) * repulse;
          const fy = (dy / dist) * repulse;
          a.vx -= fx;
          a.vy -= fy;
          b.vx += fx;
          b.vy += fy;
        }
      }
    }

    // Spring edges
    for (const e of edges) {
      const dx = e.t.x - e.s.x;
      const dy = e.t.y - e.s.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
      const force = (dist - e.targetLen) * 0.032;
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      if (e.s.kind !== 'subject') {
        e.s.vx += fx * 0.35;
        e.s.vy += fy * 0.35;
      }
      e.t.vx -= fx;
      e.t.vy -= fy;
    }

    // Center gravity & damping
    for (const n of nodes) {
      const pull = n.kind === 'subject' ? 0.004 : 0.0015;
      n.vx = (n.vx - n.x * pull) * 0.78;
      n.vy = (n.vy - n.y * pull) * 0.78;
      n.x += Math.max(-8, Math.min(8, n.vx));
      n.y += Math.max(-8, Math.min(8, n.vy));
      totalEnergy += Math.abs(n.vx) + Math.abs(n.vy);
    }

    return totalEnergy / Math.max(1, nodes.length);
  };

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2 + panX, height / 2 + panY);
    ctx.scale(zoom, zoom);

    // Edges
    ctx.lineWidth = 1;
    for (const e of edges) {
      const highlight = hoveredId && (hoveredId === e.s.id || hoveredId === e.t.id);
      ctx.strokeStyle = highlight ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.11)';
      ctx.beginPath();
      ctx.moveTo(e.s.x, e.s.y);
      ctx.lineTo(e.t.x, e.t.y);
      ctx.stroke();
    }

    // Nodes
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const n of nodes) {
      const isHover = hoveredId === n.id;

      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius + (isHover ? 3 : 0), 0, Math.PI * 2);
      if (n.kind === 'subject') {
        ctx.fillStyle = 'rgba(22, 25, 34, 0.96)';
        ctx.fill();
        ctx.lineWidth = isHover ? 2.5 : 1.6;
        ctx.strokeStyle = n.accent;
        ctx.stroke();
      } else {
        ctx.fillStyle = n.color;
        ctx.globalAlpha = isHover ? 1 : 0.88;
        ctx.fill();
        ctx.globalAlpha = 1;
        if (isHover || n.dueCount > 0) {
          ctx.lineWidth = isHover ? 2.2 : 1.5;
          ctx.strokeStyle = n.dueCount > 0 ? '#f8fafc' : 'rgba(255,255,255,0.6)';
          ctx.stroke();
        }
      }

      // Labels
      if (n.kind === 'subject') {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 11px "Be Vietnam Pro", system-ui, sans-serif';
        ctx.fillText(n.label, n.x, n.y);
      } else {
        ctx.fillStyle = isHover ? '#ffffff' : 'rgba(226, 232, 240, 0.85)';
        ctx.font = '500 10px "Be Vietnam Pro", system-ui, sans-serif';
        n.lines.forEach((line, idx) => {
          ctx.fillText(line, n.x, n.y + n.radius + 10 + idx * 11);
        });
      }
    }

    ctx.restore();
  };

  const screenToWorld = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - width / 2 - panX) / zoom,
      y: (sy - height / 2 - panY) / zoom,
    };
  };

  const pickNode = (worldX, worldY) => {
    for (let i = nodes.length - 1; i >= 0; i -= 1) {
      const n = nodes[i];
      const dx = worldX - n.x;
      const dy = worldY - n.y;
      if (dx * dx + dy * dy <= (n.radius + 6) * (n.radius + 6)) {
        return n;
      }
    }
    return null;
  };

  const tick = () => {
    rafId = null;
    if (destroyed) return;
    const energy = stepPhysics();
    draw();
    if (energy > 0.04) {
      rafId = requestAnimationFrame(tick);
    }
  };

  const onPointerDown = (e) => {
    dragging = true;
    dragMoved = false;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e) => {
    if (dragging) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragMoved = true;
      panX += dx;
      panY += dy;
      lastX = e.clientX;
      lastY = e.clientY;
      draw();
      return;
    }
    const world = screenToWorld(e.clientX, e.clientY);
    const hit = pickNode(world.x, world.y);
    const nextId = hit ? hit.id : null;
    if (nextId !== hoveredId) {
      hoveredId = nextId;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
      onHoverNode?.(hit);
      draw();
    }
  };

  const onPointerUp = (e) => {
    const wasDrag = dragMoved;
    dragging = false;
    canvas.releasePointerCapture?.(e.pointerId);
    if (!wasDrag) {
      const world = screenToWorld(e.clientX, e.clientY);
      const hit = pickNode(world.x, world.y);
      if (hit) onSelectLesson?.(hit);
    }
  };

  const onWheel = (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    zoom = Math.max(0.5, Math.min(2.2, zoom * factor));
    draw();
  };

  const onResize = () => {
    resize();
    draw();
  };

  resize();
  if (reduced) {
    for (let i = 0; i < 48; i += 1) stepPhysics();
    draw();
  } else {
    for (let i = 0; i < 16; i += 1) stepPhysics();
    draw();
    rafId = requestAnimationFrame(tick);
  }

  canvas.style.cursor = 'grab';
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('resize', onResize);

  return {
    resetView() {
      zoom = 1;
      panX = 0;
      panY = 0;
      draw();
    },
    destroy() {
      destroyed = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
    },
  };
}
