// "how abu dhabi must feel like..." : pure function of time. window.seek(t) paints frame t.
// Plan: docs/shotlist.md. 64 BPM, 1 beat = 0.9375 s. Eight low-poly 3-D postcards, hard cuts on the grid.
import * as M from './lib/motion.js';
import * as G from './lib/gl.js';
import * as SETS from './sets/world.js';

const { W, H, TS, prog, E, font, hash01 } = M;
const UI = 'UI', DISPLAY = 'Display';

// [startBeat, endBeat, set builder]
const SHOTS = [
  [0, 2, 'skylineSet'], [2, 4, 'mosqueSet'], [4, 5.5, 'streetSet'], [5.5, 7, 'louvreSet'],
  [7, 8.5, 'yasSet'], [8.5, 10.5, 'desertSet'], [10.5, 12, 'palaceSet'], [12, 16.2, 'dhowSet'],
];

// Accents only where the picture earns one: the reel is ambient, cuts ride the music itself.
const HITS = [
  [7.4, 'race car passes the lens', 'whoosh', { len: 0.6, from: 300, to: 2600 }],
  [12, 'into the final shot', 'swell', { len: 1.4 }],
  [13.6, 'sign-off', 'bell', { pitch: 'D6' }],
];

const S = {};

// caption, like the reference: lower-case white with a dark outline, on from frame 0, shot 1 only
function caption(ctx, str, y, size) {
  ctx.save();
  ctx.font = font(size, 600, UI); ctx.textAlign = 'center'; ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.16; ctx.strokeStyle = 'rgba(10,10,14,0.92)';
  ctx.strokeText(str, W / 2, y);
  ctx.fillStyle = '#ffffff'; ctx.fillText(str, W / 2, y);
  ctx.restore();
}

function signOff(ctx, u) {
  const a = E.outCubic(prog(u, 13.6, 14.3));
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.textAlign = 'center';
  ctx.direction = 'rtl';
  ctx.font = font(150, 900, DISPLAY); ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 24;
  ctx.fillText('أبوظبي', W / 2, H * 0.47 + (1 - a) * 20);
  ctx.direction = 'ltr';
  ctx.font = font(44, 600, UI); ctx.letterSpacing = '18px';
  ctx.fillText('ABU DHABI', W / 2 + 9, H * 0.47 + 110 + (1 - a) * 20);
  ctx.letterSpacing = '0px';
  ctx.restore();
}

M.film({
  fonts: [font(100, 900, DISPLAY), font(40, 600, UI)],
  hits: HITS,
  samples: 4,
  async init(ctx) {
    await G.initGL({ scale: 2 / 3, exposure: 1.0 });
    for (const [, , name] of SHOTS) S[name] = SETS[name]();
    // arabic glyph warm-up so the face is ready on the first frame that needs it
    await document.fonts.load(font(150, 900, DISPLAY), 'أبوظبي');
  },
  draw(ctx, u, t) {
    const shot = SHOTS.find(([a, b]) => u >= a && u < b) || SHOTS[SHOTS.length - 1];
    const [a, b, name] = shot;
    const lt = t - TS(a);
    G.renderSet(ctx, S[name], t, u, { lt });
    if (name === 'skylineSet') caption(ctx, 'how abu dhabi must feel like...', H * 0.3, 68);
    if (name === 'dhowSet') {
      // the reference's ending: the last shot sinks toward black under the sign-off
      const k = E.inOutSine(prog(u, 13.2, 15.6));
      ctx.fillStyle = `rgba(6,6,14,${0.72 * k})`; ctx.fillRect(0, 0, W, H);
      signOff(ctx, u);
    }
    void b;
  },
  // film grain + soft vignette, applied after the motion-blur average
  post(ctx, u, t) {
    const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.32)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const f = Math.floor(t * 30);
    ctx.globalAlpha = 0.05;
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = hash01(i, f) > 0.5 ? '#fff' : '#000';
      ctx.fillRect(hash01(i * 3 + 1, f) * W, hash01(i * 7 + 2, f) * H, 3, 3);
    }
    ctx.globalAlpha = 1;
    void u;
  },
});
