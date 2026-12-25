(() => {
  const canvas = document.getElementById('light');
  const buttons = [...document.querySelectorAll('.cues button')];
  const motionButton = document.getElementById('motion');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const names = buttons.map((b) => b.dataset.cue);
  const RIG = 7; // overhead fixtures
  const LAMPS = RIG + 6; // plus six floor uplights

  // Every fixture has one permanent position. A cue only changes where it
  // points, its colour and how bright it is; a fixture at zero power is off.
  // Overhead positions, left to right. The fourth, dead centre, is theatre only.
  const HANG = [.08, .248, .416, .50, .584, .752, .92];
  // Per fixture: aim x, spread, red, green, blue, power.
  const focus = {
    theatre: [
      [.46, .11, .16, .24, 1.0, .95],
      [.34, .07, .55, .16, .80, .55],
      [.416, .045, .80, .86, 1.0, 0],
      [.50, .085, 1.0, .76, .48, 1.2],
      [.584, .045, .50, .70, 1.0, 0],
      [.66, .07, .95, .20, .30, .55],
      [.54, .11, 1.0, .50, .14, .85],
    ],
    corporate: HANG.map((x, i) => {
      if (i === 3) return [x, .06, 1.0, .76, .48, 0];
      const cool = [0, 2, 5].includes(i);
      return [x, .045, cool ? .80 : .50, cool ? .86 : .70, 1.0, .72];
    }),
  };
  // Each lamp as drawn: source x, source y, target x, target y, spread, rgb, power.
  // Positions are fractions of the screen, with y = 0 at the bottom.
  const cues = {};
  Object.entries(focus).forEach(([name, list]) => {
    cues[name] = list.map(([aimX, ...rest], i) => [HANG[i], 1.1, aimX, .24, ...rest]);
  });
  // Floor uplights never move. The environmental cue only switches them on.
  const uplights = [.075, .265, .405, .595, .735, .925].map((x, i) => {
    const c = i % 2 ? [.95, .22, .50] : [.05, .85, .66];
    return [x, .22, x, 1.0, .075, c[0], c[1], c[2], .95];
  });

  let cue = 'theatre';
  const lamps = cues.theatre.map((l) => l.slice());
  let tilt = 0; // 0: overhead lamps on the stage, 1: heads turned up at the viewer
  let glow = 0; // floor uplight level
  const DURATION = 3.2; // seconds, the same for every change of cue
  let progress = 1;
  let from = null;
  let auto = !reduced.matches;
  let paused = reduced.matches;
  let nextCue = 0;

  const aim = { x: .5, y: .5, tx: .5, ty: .5, on: 0, want: 0 };
  let release = 0;
  const setCue = (name) => {
if (name !== cue) {
      from = { lamps: lamps.map((l) => l.slice()), tilt, glow };
      // The cursor light gets out of the way so the change of cue reads cleanly.
      aim.want = 0;
      clearTimeout(release);
      progress = 0;
      // Heads turned fully away are invisible, so preset them for the new cue
      // now. Only fixtures that cue uses will appear as they tilt back.
      if (tilt > .95 && name !== 'environmental') {
        from.lamps = cues[name].map((l, i) => {
          const lamp = l.slice();
          [lamp[2], lamp[3]] = cues.corporate[i].slice(2, 4); // start from the reset position
          return lamp;
        });
      }
    }
    cue = name;
    document.body.dataset.cue = name;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cue === name)));
    request();
  };
  buttons.forEach((b) => b.addEventListener('click', () => { auto = false; setCue(b.dataset.cue); }));

  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
  let frame = 0;
  let draw = () => {};
  function request() { if (!frame) frame = requestAnimationFrame(draw); }
  if (!gl) { canvas.hidden = true; return; }

  const vertex = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';
  const fragment = `
    precision highp float;
    uniform vec2 res;
    uniform float time, floorY, glow, spot, tilt;
    uniform vec2 aim;
    uniform vec4 path[${LAMPS}];
    uniform vec4 tint[${LAMPS}];
    uniform float spread[${LAMPS}];

    float beam(vec2 p, vec2 a, vec2 b, float s) {
      vec2 d = normalize(b - a);
      float along = dot(p - a, d);
      if (along <= 0.) return 0.;
      float across = abs(dot(p - a, vec2(-d.y, d.x)));
      float w = .006 + along * s;
      float x = across / w;
      return (exp(-x * x * 2.2) * .85 + exp(-x * x * .35) * .15) / (.75 + along * .7) * smoothstep(0., .04, along);
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / res;
      float asp = res.x / res.y;
      float wide = clamp(asp, .75, 1.6);
      vec2 p = vec2(uv.x * asp, uv.y);
      float below = smoothstep(floorY + .004, floorY - .004, uv.y);

      // Slow, broad haze so the beams have air to travel through.
      float haze = 1. + .13 * sin(p.x * 5. + time * .23 + sin(p.y * 4. - time * .17) * 2.)
                      + .09 * sin(p.y * 9. - time * .29 + p.x * 3.);

      // Three tall walls that the environmental cue grazes with light.
      float wall = 0.;
      for (int i = 0; i < 3; i++) {
        float cx = (.17 + float(i) * .33) * asp;
        float top = i == 1 ? .86 : .74;
        float inside = step(abs(p.x - cx), asp * .095) * step(floorY, uv.y) * step(uv.y, top);
        wall = max(wall, inside);
      }

      vec3 col = vec3(.008, .009, .022);
      for (int i = 0; i < ${LAMPS}; i++) {
        vec2 a = vec2(path[i].x * asp, path[i].y);
        vec2 b = vec2(path[i].z * asp, path[i].w);
        float s = spread[i] * wide;
        float rig = i < ${RIG} ? 1. : 0.;
        float t = tilt * rig;
        // Tilting toward the viewer: the beam alone wafts out, widens and fades.
        // It keeps its origin above the screen, so no fixture is ever drawn.
        b.x += sign(path[i].x - .5) * .32 * asp * t;
        s *= 1. + 2.6 * t;
        float fade = 1. - smoothstep(.12, .95, t);
        float air = beam(p, a, b, s) * haze * mix(1., fade, rig);
        if (i >= ${RIG}) air *= .45 + wall * 1.15;
        float lit = air * (1. - below);
        // Where a downward beam meets the floor it leaves a pool.
        float down = step(b.y + .2, a.y);
        float hit = mix(b.x, a.x, (floorY - b.y) / max(a.y - b.y, .001));
        vec2 q = vec2((p.x - hit) / (s * 1.35), (uv.y - floorY + .012) / .028);
        lit += exp(-dot(q, q)) * down * .7 * mix(1., .25, below) * (1. - t) * (1. - t);
        // A dim reflection for lamps that stand on the floor.
        vec2 m = vec2(p.x, 2. * floorY - p.y);
        lit += beam(m, a, b, s * 1.5) * below * (1. - down) * .25 * exp((uv.y - floorY) * 9.);
        col += tint[i].rgb * tint[i].a * lit;

      }

      // Follow spot, steered by the visitor.
      vec2 from = vec2(.5 * asp, 1.15);
      vec2 to = vec2(aim.x * asp, aim.y);
      vec2 r = p - to;
      col += vec3(1., .92, .82) * spot * (beam(p, from, to, .06) * haze * .35 * smoothstep(to.y - .08, to.y + .08, p.y)
             + exp(-dot(r, r) * 130.) * .3);

      col += glow * wall * vec3(.012, .014, .028);
      col += exp(-abs(uv.y - floorY) * 420.) * .035;
      col = 1. - exp(-col * 1.25);
      col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5) / 255.;
      gl_FragColor = vec4(col, 1.);
    }`;

  const shader = (type, source) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  let uniforms;
  const setup = () => {
    const program = gl.createProgram();
    gl.attachShader(program, shader(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, shader(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    uniforms = {};
    ['res', 'time', 'floorY', 'glow', 'tilt', 'spot', 'aim', 'path', 'tint', 'spread'].forEach((n) => {
      uniforms[n] = gl.getUniformLocation(program, n);
    });
    return true;
  };
  if (!setup()) { canvas.hidden = true; return; }

  let floorY = .24;
  const resize = () => {
    const scale = Math.min(window.devicePixelRatio || 1, 1.5) * .75;
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    // The stage floor sits just above the cue buttons.
    const top = document.querySelector('.cues').getBoundingClientRect().top + window.scrollY;
    floorY = Math.min(.46, Math.max(.16, 1 - (top - 46) / canvas.clientHeight));
    request();
  };

  const point = (event) => {
    if (reduced.matches || paused) return;
    // It goes out over a control, and stays out while a cue is changing.
    if (event.target.closest('button, a') || from) { aim.want = 0; return; }
    aim.tx = event.clientX / canvas.clientWidth;
    aim.ty = 1 - event.clientY / canvas.clientHeight;
    aim.want = 1;
    clearTimeout(release);
    release = setTimeout(() => { aim.want = 0; }, 1200);
  };
  window.addEventListener('pointermove', point, { passive: true });
  window.addEventListener('pointerdown', point, { passive: true });

  let last = 0;
  let clock = 0;
  draw = (now) => {
    frame = 0;
    const dt = last ? Math.min((now - last) / 1000, .05) : .016;
    last = now;
    if (!paused) {
      clock += dt;
      if (auto) {
        nextCue += dt;
        if (nextCue > 8) { nextCue = 0; setCue(names[(names.indexOf(cue) + 1) % names.length]); }
      }
    }
    const still = reduced.matches || paused;
    const floorShift = floorY - .24;
    const path = [], tint = [], spread = [];
    const outdoors = cue === 'environmental';
    const smooth = (a, b, v) => { const n = Math.min(1, Math.max(0, (v - a) / (b - a))); return n * n * (3 - 2 * n); };
    progress = still ? 1 : Math.min(1, progress + dt / DURATION);
    const ease = smooth(0, 1, progress);
    const mix = (a, b, n) => a + (b - a) * n;
    if (from) {
      // Outdoors the overhead heads reset to the corporate aim as they tilt away,
      // keeping their colour and level so no other fixture comes on.
      lamps.forEach((lamp, i) => {
        (outdoors ? cues.corporate : cues[cue])[i].forEach((v, k) => {
          if (!outdoors || k === 2 || k === 3) lamp[k] = mix(from.lamps[i][k], v, ease);
        });
      });
      tilt = mix(from.tilt, outdoors ? 1 : 0, ease);
      glow = mix(from.glow, outdoors ? 1 : 0, outdoors ? smooth(.3, 1, progress) : smooth(0, .7, progress));
      if (progress === 1) from = null;
    }
    const add = (lamp, power, i) => {
      const sway = reduced.matches ? 0 : Math.sin(clock * .35 + i * 1.7) * .014;
      const up = lamp[3] > lamp[1];
      path.push(lamp[0], up ? lamp[1] + floorShift : lamp[1], lamp[2] + (up ? 0 : sway), up ? lamp[3] : lamp[3] + floorShift);
      spread.push(lamp[4]);
      tint.push(lamp[5], lamp[6], lamp[7], lamp[8] * power);
    };
    lamps.forEach((lamp, i) => add(lamp, 1, i));
    uplights.forEach((lamp, i) => add(lamp, glow, i));
    aim.x += (aim.tx - aim.x) * Math.min(1, dt * 6);
    aim.y += (aim.ty - aim.y) * Math.min(1, dt * 6);
    aim.on += ((still ? 0 : aim.want) - aim.on) * (still ? 1 : Math.min(1, dt * (aim.want ? 4 : 12)));

    gl.uniform2f(uniforms.res, canvas.width, canvas.height);
    gl.uniform1f(uniforms.time, clock);
    gl.uniform1f(uniforms.floorY, floorY);
    gl.uniform1f(uniforms.glow, glow);
    gl.uniform1f(uniforms.tilt, tilt);
    gl.uniform1f(uniforms.spot, aim.on);
    gl.uniform2f(uniforms.aim, aim.x, aim.y);
    gl.uniform4fv(uniforms.path, path);
    gl.uniform4fv(uniforms.tint, tint);
    gl.uniform1fv(uniforms.spread, spread);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!still) request();
  };

  const applyPreference = () => {
    paused = reduced.matches;
    if (paused) auto = false;
    motionButton.hidden = reduced.matches;
    motionButton.textContent = 'Pause motion';
    request();
  };
  motionButton.addEventListener('click', () => {
    paused = !paused;
    motionButton.textContent = paused ? 'Play motion' : 'Pause motion';
    request();
  });
  reduced.addEventListener('change', applyPreference);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.hidden = true; });
  canvas.addEventListener('webglcontextrestored', () => { canvas.hidden = false; setup(); resize(); });
  window.addEventListener('resize', resize);
  document.fonts.ready.then(resize);
  applyPreference();
  resize();
})();
