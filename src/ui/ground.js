// The ground, drawn in metres. Off side is +x in the engine; `hand` mirrors it on screen.
import { CENTRE, CIRCLE, PITCH, RADIUS, ZONES, along, clampToGround, keeperSpot, nameSpot, ropeDistance } from '../engine/field.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  parent?.append(e);
  return e;
};
const still = matchMedia('(prefers-reduced-motion: reduce)');

function figure(parent, cls) {
  const g = el('g', { class: `man ${cls}` }, parent);
  el('ellipse', { class: 'cast', cx: 0.9, cy: 1.1, rx: 3, ry: 1.9 }, g);
  el('ellipse', { class: 'shirt', rx: 2.9, ry: 1.75 }, g);
  el('circle', { class: 'cap', r: 1.25 }, g);
  el('path', { class: 'peak', d: 'M-1.1 .7Q0 2.5 1.1 .7Z' }, g);
  return g;
}

export function createGround(svg, { onMove, onZone }) {
  let mirror = 1, field = [], editable = false;
  svg.setAttribute('viewBox', '-71 -81 142 142');
  const X = (p) => p.x * mirror, Y = (p) => -p.y;
  const put = (g, p) => { g.style.transform = `translate(${X(p)}px, ${Y(p)}px)`; };

  const defs = el('defs', {}, svg);
  const clip = el('clipPath', { id: 'turf' }, defs);
  el('circle', { cx: 0, cy: -CENTRE.y, r: RADIUS }, clip);
  el('circle', { class: 'stand', cx: 0, cy: -CENTRE.y, r: RADIUS + 4.5 }, svg);
  el('circle', { class: 'grass', cx: 0, cy: -CENTRE.y, r: RADIUS }, svg);
  const stripes = el('g', { 'clip-path': 'url(#turf)' }, svg);
  for (let x = -72; x < 72; x += 24) el('rect', { class: 'mown', x, y: -80, width: 12, height: 140 }, stripes);
  const wedges = el('g', { class: 'wedges' }, svg);
  el('path', { class: 'circle', d: `M${-CIRCLE} 0V${-PITCH}A${CIRCLE} ${CIRCLE} 0 0 1 ${CIRCLE} ${-PITCH}V0A${CIRCLE} ${CIRCLE} 0 0 1 ${-CIRCLE} 0Z` }, svg);
  el('circle', { class: 'rope', cx: 0, cy: -CENTRE.y, r: RADIUS }, svg);
  el('rect', { class: 'pitch', x: -1.9, y: -PITCH - 1.6, width: 3.8, height: PITCH + 3.2 }, svg);
  for (const y of [0, -PITCH]) {
    el('path', { class: 'crease', d: `M-1.9 ${y ? y + 1.2 : -1.2}H1.9` }, svg);
    el('path', { class: 'stumps', d: `M-.6 ${y ? y - 0.5 : 0.5}H.6` }, svg);
  }
  const zoneEls = {};
  for (const z in ZONES) {
    const g = el('g', { class: 'zone', role: 'button', tabindex: 0, 'aria-label': `Aim at ${ZONES[z].name}` }, wedges);
    g.append(el('path'), el('text'));
    g.lastChild.textContent = ZONES[z].name;
    g.addEventListener('click', () => onZone(z));
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZone(z); } });
    zoneEls[z] = g;
  }
  const people = el('g', {}, svg);
  const keeper = figure(people, 'fielder keeper'), bowler = figure(people, 'fielder bowler');
  const bat = [figure(people, 'batter'), figure(people, 'batter')];
  const men = Array.from({ length: 9 }, (_, i) => {
    const g = figure(people, 'fielder');
    el('circle', { class: 'grab', r: 6.5 }, g);
    const t = el('text', { y: 6.6 }, g);
    g.addEventListener('pointerdown', (e) => {
      if (!editable) return;
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('held');
      const move = (ev) => {
        const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(svg.getScreenCTM().inverse());
        moveTo(i, { x: pt.x * mirror, y: -pt.y });
      };
      const up = () => {
        g.classList.remove('held');
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', up);
        g.removeEventListener('pointercancel', up);
        onMove(field);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up);
      g.addEventListener('pointercancel', up);
    });
    g.addEventListener('keydown', (e) => {
      const d = { ArrowUp: [0, 3], ArrowDown: [0, -3], ArrowLeft: [-3 * mirror, 0], ArrowRight: [3 * mirror, 0] }[e.key];
      if (!d || !editable) return;
      e.preventDefault();
      moveTo(i, { x: field[i].x + d[0], y: field[i].y + d[1] });
      onMove(field);
    });
    return { g, t };
  });
  const trail = el('path', { class: 'trail' }, svg);
  const shadow = el('ellipse', { class: 'ballshadow', rx: 1, ry: 0.7 }, svg);
  const ball = el('circle', { class: 'ball', r: 1.1 }, svg);

  function moveTo(i, p) {
    field = field.with(i, clampToGround(p));
    drawMan(i);
  }
  function drawMan(i) {
    const { g, t } = men[i];
    put(g, field[i]);
    const name = nameSpot(field[i]);
    t.textContent = name.replace('First slip', 'Slip').replace('Second slip', '2nd slip');
    if (editable) { g.setAttribute('tabindex', 0); g.setAttribute('role', 'button'); g.setAttribute('aria-label', `${name}. Arrow keys move this fielder.`); }
    else { g.removeAttribute('tabindex'); g.setAttribute('role', 'img'); g.setAttribute('aria-label', name); }
  }
  function resetBatters() {
    put(bat[0], { x: -1.5, y: 0.8 });
    put(bat[1], { x: -3, y: 19.5 });
  }

  function draw(o) {
    mirror = o.hand === 'L' ? -1 : 1;
    field = o.field; editable = o.editable;
    svg.classList.toggle('editable', editable);
    svg.classList.toggle('aiming', !!o.aiming);
    svg.style.setProperty('--shirt', o.shirt); svg.style.setProperty('--trim', o.trim);
    svg.style.setProperty('--bat', o.batShirt); svg.style.setProperty('--battrim', o.batTrim);
    field.forEach((_, i) => drawMan(i));
    put(keeper, keeperSpot(o.kind ?? 'pace'));
    put(bowler, { x: 2.5, y: o.kind === 'spin' ? 24 : 36 });
    resetBatters();
    for (const z in ZONES) {
      const a = ZONES[z].angle, half = z === 'fine' || z === 'third' ? 21 : 23, pts = [];
      for (let k = -half; k <= half; k += 3) { const p = along(a + k, ropeDistance(a + k) - 0.4); pts.push(`${X(p)} ${Y(p)}`); }
      const [path, text] = zoneEls[z].children, lab = along(a, ropeDistance(a) - 13);
      path.setAttribute('d', `M0 0L${pts.join('L')}Z`);
      text.setAttribute('x', X(lab)); text.setAttribute('y', Y(lab));
      zoneEls[z].classList.toggle('on', o.zone === z);
      zoneEls[z].setAttribute('aria-pressed', o.zone === z);
      zoneEls[z].setAttribute('tabindex', o.aiming ? 0 : -1);
    }
  }

  /** Animates a delivery; resolves when the ball is dead. */
  function play(res, runs) {
    trail.setAttribute('d', '');
    if (still.matches || document.hidden) return Promise.resolve();
    const legs = [{ x: 2, y: 18, t: 0 }, { x: res.ball.wide ? 2.4 : 0.3, y: 0, t: 0.42 }];
    let t = 0.42;
    for (const p of res.path) { t += Math.min(2.6, p.t * 0.5); legs.push({ ...p, t }); }
    if (res.path.length === 0) legs.push({ x: 1, y: -14, t: (t += 0.4) });
    const chaser = res.chaser != null && res.chaser < 9 ? men[res.chaser].g : null;
    const last = legs[legs.length - 1];
    svg.classList.add('live');
    put(bowler, { x: 2, y: 17 });
    if (chaser && !res.boundary) {
      chaser.style.transitionDuration = `${Math.max(0.3, t - 0.5)}s`;
      put(chaser, last);
    }
    return new Promise((done) => {
      const t0 = performance.now();
      let d = '';
      const frame = (now) => {
        const s = Math.min((now - t0) / 1000, t);
        let i = 1;
        while (i < legs.length - 1 && s > legs[i].t) i++;
        const a = legs[i - 1], b = legs[i], raw = (s - a.t) / Math.max(0.01, b.t - a.t);
        const k = b.roll ? 1 - (1 - raw) ** 1.7 : raw;
        const p = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
        const h = b.air ? Math.sin(Math.PI * Math.min(1, raw) * (res.safe === 6 ? 0.8 : 1)) * Math.min(12, (b.t - a.t) * 9) : 0;
        ball.setAttribute('cx', X(p)); ball.setAttribute('cy', Y(p) - h); ball.setAttribute('r', 1.1 + h * 0.07);
        shadow.setAttribute('cx', X(p)); shadow.setAttribute('cy', Y(p));
        if (i > 1) { d += `${d ? 'L' : 'M'}${X(p).toFixed(1)} ${(Y(p) - h).toFixed(1)}`; trail.setAttribute('d', d); }
        if (runs && !res.boundary && s > 0.42) {
          const leg = Math.min(runs, ((s - 0.42) / Math.max(0.3, t - 0.42)) * runs), odd = Math.floor(leg) % 2, f = leg % 1;
          const y = odd ? 1 - f : f;
          put(bat[0], { x: -2.6, y: y * 19 }); put(bat[1], { x: 2.6, y: 19 - y * 19 });
        }
        if (s < t) requestAnimationFrame(frame);
        else setTimeout(() => { if (chaser) chaser.style.transitionDuration = ''; svg.classList.remove('live'); done(); }, 260);
      };
      requestAnimationFrame(frame);
      setTimeout(() => { svg.classList.remove('live'); done(); }, t * 1000 + 1500); // if frames stop
    });
  }
  const clear = () => trail.setAttribute('d', '');
  return { draw, play, clear };
}
