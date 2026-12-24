/**
 * Page bootstrap: smooth scroll, reveals, navigation, the 3D world, the lab,
 * dialogs and utilities. Everything is progressive: content reads without it.
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { initCapabilityMap } from './capmap';

gsap.registerPlugin(ScrollTrigger, SplitText);

const root = document.documentElement;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
root.classList.add(reduced ? 'reduced' : 'motion');

// ------------------------------------------------------------ smooth scroll (off for reduced motion)
let lenis: Lenis | null = null;
if (!reduced) {
  lenis = new Lenis({ duration: 1.15, easing: (t) => 1 - Math.pow(1 - t, 4), smoothWheel: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis!.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
}
const scrollY = () => (lenis ? lenis.scroll : window.scrollY);

// ------------------------------------------------------------ navigation
const nav = document.getElementById('nav')!;
const menuBtn = nav.querySelector<HTMLButtonElement>('.nav-menu')!;
const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>('.nav-links a'));
function closeMenu() { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
menuBtn.addEventListener('click', () => {
  const open = !nav.classList.contains('open');
  nav.classList.toggle('open', open);
  menuBtn.setAttribute('aria-expanded', String(open));
  if (open) links[0]?.focus();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menuBtn.focus(); }
});

// in-page links go through Lenis so the camera path is travelled, not skipped
document.addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href^="#"]');
  if (!a) return;
  const id = a.getAttribute('href')!;
  const el = id === '#top' ? document.body : document.querySelector<HTMLElement>(id);
  if (!el) return;
  e.preventDefault();
  closeMenu();
  // projects live in the 3D layer or in the swipe rail: travel to their scene, then to the card
  const card = el.closest<HTMLElement>('[data-panel]');
  const scene = card && document.querySelector<HTMLElement>(`[data-shot="panel:${card.id}"]`);
  const rail = document.getElementById('work-rail');
  const inRail = !!(scene && !panels3d);
  if (inRail) rail?.scrollTo({ left: scene.offsetLeft - (rail.clientWidth - scene.offsetWidth) / 2 });
  const to = inRail ? document.getElementById('work')! : scene ?? el;
  const mid = scene || inRail ? (to.offsetHeight - innerHeight) / 2 : -64;
  if (lenis) lenis.scrollTo(id === '#top' ? 0 : to, { offset: id === '#top' ? 0 : mid, duration: 1.8 });
  else if (id === '#top') window.scrollTo({ top: 0 });
  else to.scrollIntoView({ block: scene ? 'center' : 'start' });
  history.replaceState(null, '', id);
  const focusTarget = id === '#top' ? document.getElementById('hero-name') : el;
  if (focusTarget) { focusTarget.setAttribute('tabindex', '-1'); focusTarget.focus({ preventScroll: true }); }
});

const sections = links
  .map((a) => document.querySelector<HTMLElement>(a.getAttribute('href')!))
  .filter((s): s is HTMLElement => !!s);
function updateNav() {
  const y = scrollY();
  nav.classList.toggle('solid', y > innerHeight * 0.6);
  const max = document.documentElement.scrollHeight - innerHeight;
  nav.style.setProperty('--progress', String(max > 0 ? Math.min(1, y / max) : 0));
  let current = -1;
  sections.forEach((s, i) => { if (s.getBoundingClientRect().top <= innerHeight * 0.4) current = i; });
  links.forEach((a, i) => (i === current ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
}
if (lenis) lenis.on('scroll', updateNav); else addEventListener('scroll', updateNav, { passive: true });
updateNav();

// ------------------------------------------------------------ reveals: visible by default, animated in only with motion
if (!reduced) {
  gsap.utils.toArray<HTMLElement>('[data-reveal]').forEach((el) => {
    if (el.getBoundingClientRect().top < innerHeight) return;
    gsap.fromTo(el, { autoAlpha: 0, y: 16 }, {
      autoAlpha: 1, y: 0, duration: 1.2, ease: 'expo.out',
      scrollTrigger: { trigger: el, start: 'top 90%', once: true },
    });
  });
}

// ------------------------------------------------------------ headlines rise line by line, the rest follows
const splits: SplitText[] = [];
if (!reduced) {
  document.fonts.ready.then(() => {
    gsap.utils.toArray<HTMLElement>('.caption, .work-head, .contact-in, .section-head').forEach((block) => {
      const head = block.querySelector<HTMLElement>('.display');
      if (!head) return;
      const rest = Array.from(block.children).filter((c) => c !== head);
      const when = { trigger: block, start: 'top 82%', end: 'bottom 8%', toggleActions: 'play none none reverse' };
      splits.push(SplitText.create(head, {
        type: 'lines', mask: 'lines', linesClass: 'ln', autoSplit: true,
        onSplit: (self) => gsap.from(self.lines, { yPercent: 115, duration: 1.2, ease: 'expo.out', stagger: 0.11, scrollTrigger: when }),
      }));
      if (rest.length && !block.matches('.section-head')) {
        gsap.from(rest, { autoAlpha: 0, y: 22, duration: 1, ease: 'expo.out', stagger: 0.08, delay: 0.25, scrollTrigger: when });
      }
    });
    ScrollTrigger.refresh();
  });
  // printing must never catch text mid-animation
  addEventListener('beforeprint', () => {
    splits.forEach((x) => x.revert());
    ScrollTrigger.getAll().forEach((t) => t.animation?.progress(1));
  });
}

// ------------------------------------------------------------ diagrams: mark the strokes that draw themselves in
document.querySelectorAll('.panel .fig svg').forEach((svg) => {
  let n = 0;
  svg.querySelectorAll<SVGGeometryElement>('path, rect, circle, ellipse').forEach((el) => {
    if (el.matches('.f-flow, .f-belt-move, .f-pinch, .f-tag-in, .f-ext rect')) return;
    el.setAttribute('pathLength', '1');
    el.classList.add('ink');
    el.style.setProperty('--n', String(n++));
  });
});

// ------------------------------------------------------------ project rail: swipe, buttons, dots
function initRail() {
  const rail = document.getElementById('work-rail');
  const navEl = document.getElementById('rail-nav');
  if (!rail || !navEl || panels3d) return;
  const cards = Array.from(rail.children) as HTMLElement[];
  const dots = Array.from(navEl.querySelectorAll('i'));
  const [prev, next] = Array.from(navEl.querySelectorAll<HTMLButtonElement>('button'));
  let current = -1;
  const centre = (c: HTMLElement) => c.offsetLeft - (rail.clientWidth - c.offsetWidth) / 2;
  const go = (i: number) => rail.scrollTo({ left: centre(cards[i]), behavior: reduced ? 'auto' : 'smooth' });
  const update = () => {
    let best = 0;
    cards.forEach((c, i) => { if (Math.abs(centre(c) - rail.scrollLeft) < Math.abs(centre(cards[best]) - rail.scrollLeft)) best = i; });
    if (best === current) return;
    current = best;
    cards.forEach((c, i) => c.querySelector('.panel')?.classList.toggle('drawn', i === best));
    dots.forEach((d, i) => d.classList.toggle('on', i === best));
    prev.disabled = best === 0;
    next.disabled = best === cards.length - 1;
  };
  rail.addEventListener('scroll', update, { passive: true });
  prev.addEventListener('click', () => go(Math.max(0, current - 1)));
  next.addEventListener('click', () => go(Math.min(cards.length - 1, current + 1)));
  new IntersectionObserver((en, io) => {
    if (!en[en.length - 1].isIntersecting) return;
    io.disconnect();
    update();
    // one small nudge shows that the rail moves sideways
    if (!reduced && rail.scrollLeft < 4) {
      rail.style.scrollSnapType = 'none';
      gsap.timeline({ onComplete: () => { rail.style.scrollSnapType = ''; }, delay: 0.5 })
        .to(rail, { scrollLeft: 72, duration: 0.55, ease: 'power2.out' })
        .to(rail, { scrollLeft: 0, duration: 0.7, ease: 'power3.inOut' });
    }
  }, { threshold: 0.6 }).observe(rail);
}

// ------------------------------------------------------------ world
const canvas = document.getElementById('world-canvas') as HTMLCanvasElement;
const cssLayer = document.getElementById('world-css') as HTMLElement;
const overlay = document.getElementById('world-ann') as unknown as SVGSVGElement;
const worldEl = canvas.parentElement!;
const introEls = Array.from(document.querySelectorAll<HTMLElement>('[data-intro]'));
let introDone = false;

function introText() {
  if (introDone) return;
  introDone = true;
  if (reduced) return;
  gsap.fromTo(introEls, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 1.6, ease: 'expo.out', stagger: 0.12, delay: 0.5 });
}
function fallback() {
  root.classList.add('no-webgl');
  root.classList.remove('panels-3d');
  introText();
}
function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

// project screens live inside the 3D world on wide screens; elsewhere they stay in the page flow
const webgl = hasWebGL();
const panels3d = webgl && innerWidth >= 1000 && innerHeight >= 560;
root.classList.toggle('panels-3d', panels3d);
initRail();

if (webgl) {
  if (!reduced) gsap.set(introEls, { autoAlpha: 0 });
  setTimeout(introText, 2600); // never hold the name hostage to a slow model download
  import('./world/world').then(({ createWorld }) => {
    const world = createWorld({
      canvas, cssLayer, overlay, reduced, panels3d, scrollY,
      onReady: () => { worldEl.classList.add('ready'); introText(); },
      onFail: fallback,
    });
    // dim the world behind the long reading sections
    const reading = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => (en.intersectionRatio > 0.5 ? reading.add(en.target) : reading.delete(en.target)));
      worldEl.classList.toggle('dim', reading.size > 0);
    }, { threshold: [0, 0.5, 1] });
    ['skills', 'profile'].forEach((id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    const remeasure = () => world.measure();
    document.fonts?.ready.then(remeasure);
    addEventListener('load', remeasure);
    ScrollTrigger.addEventListener('refresh', remeasure);
    document.addEventListener('visibilitychange', () => world.setActive(!document.hidden));
    addEventListener('pagehide', () => world.dispose(), { once: true });
    initLab();
  }).catch(fallback);
} else {
  fallback();
}

// ------------------------------------------------------------ lab: drives the same arm in the world
interface LabApi {
  setTarget(x: number, y: number, z: number, pitch: number): { ok: boolean; branch?: string; pitch: number; D: number; candidates: unknown[] };
  setJoints(q1: number, q2: number, q3: number, q4: number): { x: number; y: number; z: number; pitch: number };
  setEffective(on: boolean): void;
  runSequence(onStep: (label: string, ok: boolean) => void): void;
}
function initLab() {
  const api = (window as unknown as { __labApi?: LabApi }).__labApi;
  const panel = document.getElementById('lab-panel');
  if (!api || !panel) return;
  const status = panel.querySelector<HTMLElement>('#lab-status')!;
  const ikIn = panel.querySelector<HTMLElement>('#lab-ik-inputs')!;
  const fkIn = panel.querySelector<HTMLElement>('#lab-fk-inputs')!;
  let mode: 'ik' | 'fk' = 'ik';
  const val = (fs: HTMLElement, k: string) => Number(fs.querySelector<HTMLInputElement>(`[data-k="${k}"]`)!.value);
  const sync = (inp: HTMLInputElement) => {
    const out = inp.parentElement!.querySelector('output')!;
    const v = Number(inp.value), u = out.dataset.unit || '';
    out.textContent = `${v < 0 ? '−' : ''}${Math.abs(v)}${u === '°' ? '°' : ' ' + u}`;
  };
  const fmt = (v: number) => `${v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
  function apply() {
    api!.setEffective(false);
    if (mode === 'ik') {
      const s = api!.setTarget(val(ikIn, 'x'), val(ikIn, 'y'), val(ikIn, 'z'), val(ikIn, 'pitch'));
      status.dataset.state = s.ok ? 'ok' : 'warn';
      status.textContent = s.ok
        ? `Solved on the ${s.branch} branch at pitch ${fmt(s.pitch)}°.`
        : s.candidates.length ? 'Reachable, but no elbow branch stays within the joint limits.' : `Out of reach: D = ${s.D.toFixed(3)}, outside [−1, 1].`;
    } else {
      const p = api!.setJoints(val(fkIn, 'q1'), val(fkIn, 'q2'), val(fkIn, 'q3'), val(fkIn, 'q4'));
      status.dataset.state = 'ok';
      status.textContent = `Forward kinematics: gripper tip at (${fmt(p.x)}, ${fmt(p.y)}, ${fmt(p.z)}) mm, pitch ${fmt(p.pitch)}°.`;
    }
  }
  panel.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((inp) => {
    sync(inp);
    inp.addEventListener('input', () => { sync(inp); apply(); });
  });
  panel.querySelectorAll<HTMLInputElement>('input[name="lab-mode"]').forEach((r) => r.addEventListener('change', () => {
    mode = r.value as 'ik' | 'fk';
    ikIn.hidden = mode !== 'ik';
    fkIn.hidden = mode !== 'fk';
    apply();
  }));
  // the ring in the scene and the sliders are the same control
  document.addEventListener('lab-drag', (e) => {
    const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
    if (mode !== 'ik') panel.querySelector<HTMLInputElement>('input[name="lab-mode"][value="ik"]')!.click();
    ([['x', x], ['y', y]] as const).forEach(([k, v]) => {
      const inp = ikIn.querySelector<HTMLInputElement>(`[data-k="${k}"]`)!;
      inp.value = String(Math.round(v)); // the range input clamps to its limits
      sync(inp);
    });
    apply();
  });
  const runBtn = panel.querySelector<HTMLButtonElement>('#lab-run')!;
  runBtn.addEventListener('click', () => {
    runBtn.disabled = true;
    api!.runSequence((label, ok) => {
      status.dataset.state = ok ? 'ok' : 'warn';
      if (label === 'Sequence complete') {
        status.textContent = 'Sequence complete: picked at (150, 50), placed at (120, −40), using the thesis 40 mm effective wrist.';
        runBtn.disabled = false;
      } else status.textContent = `${label}${ok ? '' : ', no solution'}.`;
    });
  });
  // take control as soon as the lab scene is reached
  new IntersectionObserver((en) => { if (en[0].isIntersecting) apply(); }, { threshold: 0.5 }).observe(document.getElementById('lab')!);
}

// ------------------------------------------------------------ dialogs (case studies, workcell)
let workcellReady = false;
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement;
  const opener = t.closest<HTMLElement>('[data-open]');
  if (opener) {
    const d = document.getElementById(opener.dataset.open!) as HTMLDialogElement | null;
    if (!d) return;
    d.showModal();
    lenis?.stop();
    if (d.id === 'workcell-dialog' && !workcellReady) {
      workcellReady = true;
      import('./lab/workcell').then(({ createWorkcell }) => createWorkcell());
    }
    return;
  }
  if (t.closest('[data-close]')) t.closest('dialog')?.close();
  else if (t.tagName === 'DIALOG') (t as HTMLDialogElement).close(); // click on the backdrop
});
document.querySelectorAll('dialog').forEach((d) => d.addEventListener('close', () => lenis?.start()));

// ------------------------------------------------------------ capability map, copy, print
initCapabilityMap(reduced);

document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((b) => {
  const label = b.querySelector('span') || b;
  const orig = label.textContent;
  b.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(b.dataset.copy!); ok = true; } catch { ok = false; }
    if (!ok) {
      const m = document.querySelector('.contact-mail');
      if (m) {
        const r = document.createRange(); r.selectNodeContents(m);
        const s = getSelection(); s?.removeAllRanges(); s?.addRange(r);
      }
    }
    label.textContent = ok ? 'Copied' : 'Address selected, press Ctrl+C';
    setTimeout(() => { label.textContent = orig; }, 2000);
  });
});
document.querySelectorAll('[data-print]').forEach((b) => b.addEventListener('click', () => print()));
