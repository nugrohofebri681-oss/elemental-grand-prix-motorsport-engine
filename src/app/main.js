'use strict';
/* Production studio (Phase A): world generation, inspection camera, autonomous test race, occlusion inspector. */
(function (EGP) {
  const { HW, HH, ZS } = EGP.proj;
  const PX = (x, y) => (x - y) * HW, PY = (x, y, z) => (x + y) * HH - z * ZS;
  const $ = id => document.getElementById(id);

  const App = {
    world: null, sim: null, renderer: null, cam: new EGP.Camera(), director: null,
    playing: true, speed: 1, acc: 0, quality: 1, autoQ: true, ftAvg: 16, qHold: 0, res: 720, hud: true, followIdx: 0, animT: 0, frozen: false,
    build(islandId, seed, raceSeed) {
      const t0 = performance.now();
      const cfg = EGP.islands[islandId];
      this.world = new EGP.World(cfg, seed);
      this.sim = new EGP.RaceSim(this.world, { seed: raceSeed, startAt: 3 });
      this.renderer = new EGP.Renderer(this.world, $('cv'), { maxLevel: 32 });
      this.renderer.init();
      this.director = new EGP.Director(this.world, this.sim);
      this.buildMs = performance.now() - t0;
      this.acc = 0;
      this.populateCars();
      msg(`${cfg.name}: island seed ${seed}, race seed ${raceSeed} — built in ${this.buildMs.toFixed(0)} ms. Track ${this.world.circ.validation.lengthMetres} m, ${this.world.circ.validation.ok ? 'geometry valid' : 'ISSUES: ' + this.world.circ.validation.issues.join('; ')}.`);
    },
    populateCars() {
      const sel = $('sCar'); sel.innerHTML = '';
      this.sim.cars.forEach((c, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `#${c.team.num} ${c.team.driver} (${c.team.element})`; sel.appendChild(o); });
    },
    setRes() {
      const base = this.res === 1080 ? [1920, 1080] : [1280, 720], q = this.quality;
      const cv = $('cv'); cv.width = Math.round(base[0] * q); cv.height = Math.round(base[1] * q);
    },
    carItem(c, alpha) {
      const p = this.sim.pose(c, alpha);
      const ter = this.world.terrain, gz = ter.heightAt(p.x, p.y), onGround = Math.abs(p.z - gz) < 0.3;
      p.zg = onGround ? Math.max(gz, p.z - 0.02) : p.z; p.shade = onGround ? this.renderer.ter.shadowAt(p.x, p.y) : 0; p.light = 1; p.rain = false;
      const ch = Math.cos(p.heading), sh = Math.sin(p.heading); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const [lx, ly] of [[0.43, 0.16], [0.43, -0.16], [-0.42, 0.16], [-0.42, -0.16]]) { const x = p.x + ch * lx - sh * ly, y = p.y + sh * lx + ch * ly; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const box = { x0, x1, y0, y1, z0: p.z, z1: p.z + 0.17 };
      const sb = [PX(x0, y1) - 2, PY(x0, y0, box.z1) - 2, PX(x1, y0) + 2, PY(x1, y1, box.z0) + 3];
      return { dyn: true, team: c.team, pose: p, box, sb, key: (x0 + x1 + y0 + y1) / 2, car: c };
    },
    cars(alpha) { return this.sim.cars.map(c => this.carItem(c, alpha)); },
    frame(now) {
      const rdt = Math.min(0.1, (now - (this.last || now)) / 1000); this.last = now;
      // auto quality: rAF intervals include rasterisation, so they are the honest frame cost on this machine
      if (this.autoQ && rdt > 0) {
        this.ftAvg += (rdt * 1000 - this.ftAvg) * 0.05; if (this.qHold > 0) this.qHold--;
        const steps = [0.5, 0.75, 1], qi = steps.indexOf(this.quality);
        if (!this.qHold && this.ftAvg > 38 && qi > 0) { this.quality = steps[qi - 1]; this.setRes(); this.qHold = 90; this.ftAvg = 30; }
        else if (!this.qHold && this.ftAvg < 19 && qi < 2) { this.quality = steps[qi + 1]; this.setRes(); this.qHold = 240; this.ftAvg = 24; }
      }
      if (this.playing && !this.frozen) {
        this.acc += rdt * this.speed; let n = 0;
        while (this.acc >= this.sim.dt && n < 2000) { this.sim.step(); this.acc -= this.sim.dt; n++; }
        this.animT += rdt;
      }
      const alpha = this.playing && !this.frozen ? this.acc / this.sim.dt : 1;
      const mode = $('sCam').value;
      if (mode === 'follow') { const c = this.sim.cars[this.followIdx]; this.cam.set(PX(c.x, c.y) + PX(Math.cos(c.heading), Math.sin(c.heading)) * c.v * 0.3, PY(c.x, c.y, c.z) + (Math.cos(c.heading) + Math.sin(c.heading)) * HH * c.v * 0.3, this.cam.tz); }
      else if (mode === 'director') this.director.update(this.cam, rdt * this.speed, alpha);
      this.cam.update(rdt);
      const cars = this.cars(alpha);
      this.renderer.render(this.cam, cars, { time: this.animT });
      if (this.hud) this.drawHud();
      this.fps = this.fps ? this.fps * 0.95 + (1 / Math.max(1e-3, rdt)) * 0.05 : 60;
      if (now - (this.lastStat || 0) > 300) { this.status(); this.lastStat = now; }
      requestAnimationFrame(t => this.frame(t));
    },
    drawHud() {
      const g = $('cv').getContext('2d'), W = $('cv').width, k = W / 1280, sim = this.sim;
      g.setTransform(k, 0, 0, k, 0, 0);
      // title chip
      g.fillStyle = 'rgba(10,16,26,0.78)'; roundRect(g, 20, 18, 270, 40, 6); g.fill();
      g.fillStyle = '#ffd25a'; g.fillRect(20, 18, 5, 40);
      g.fillStyle = '#fff'; g.font = '600 15px system-ui, sans-serif'; g.fillText('ELEMENTAL GRAND PRIX', 36, 36);
      g.fillStyle = '#9fb3c8'; g.font = '12px system-ui, sans-serif'; g.fillText(`ROUND ${String(this.world.cfg.round).padStart(2, "0")} · ${this.world.cfg.name.toUpperCase()}`, 36, 51);
      // lap + tower (from simulation data)
      const st = sim.standings(), lead = st[0];
      g.fillStyle = 'rgba(10,16,26,0.78)'; roundRect(g, 20, 66, 170, 28 + st.length * 21, 6); g.fill();
      g.fillStyle = '#fff'; g.font = '600 12px system-ui, sans-serif';
      g.fillText(sim.t < sim.startAt ? 'GRID — START IN ' + Math.ceil(sim.startAt - sim.t) : `LAP ${Math.min(sim.laps, Math.max(1, lead.laps + 1))}`, 30, 84);
      const L = this.world.circ.L, byPos = sim.cars.slice().sort((a, b) => a.pos - b.pos);
      byPos.forEach((c, i) => {
        const y = 100 + i * 21;
        g.fillStyle = 'rgba(255,255,255,0.08)'; if (i % 2) g.fillRect(24, y - 14, 162, 20);
        g.fillStyle = '#cfd8e3'; g.font = '600 11px system-ui, sans-serif'; g.fillText(String(i + 1), 30, y);
        g.fillStyle = c.team.c1; g.fillRect(46, y - 11, 4, 14);
        g.fillStyle = '#fff'; g.font = '600 12px system-ui, sans-serif'; g.fillText(c.team.short, 56, y);
        if (i > 0) { const gap = (byPos[0].s - c.s) / Math.max(1, c.v || 1); g.fillStyle = '#9fb3c8'; g.font = '11px system-ui, sans-serif'; g.fillText('+' + Math.min(99, gap).toFixed(1), 140, y); }
      });
    },
    status() {
      const r = this.renderer.stats, sim = this.sim, w = this.world;
      $('st').textContent =
        `fps ${this.fps.toFixed(0)}  canvas ${$('cv').width}x${$('cv').height}\n` +
        `zoom ${this.cam.zoom.toFixed(2)}  tile level ${r.level}\n` +
        `tiles ${r.tiles} (queue ${r.queue})  sprites ${r.sprites}\n` +
        `ms terrain ${r.terrain} sort ${r.sort} draw ${r.draw}\n` +
        `drawn objects ${r.items}  car edges ${r.dynEdges}\n` +
        `sim t ${sim.t.toFixed(1)}s  step ${sim.stepN}\n` +
        `overlaps ${sim.stats.overlaps}  maxStep ${sim.stats.maxStep.toFixed(3)}\n` +
        `statics ${w.statics.length}  occluder cells ${w.occluders.length}\n` +
        `sim hash ${sim.hash()}`;
      $('bPlay').textContent = this.playing ? '⏸ Pause' : '▶ Play';
    },
    // ---------- test / inspection hooks ----------
    freezeCar(i, s, d) {
      const c = this.sim.cars[i], m = this.world.circ.main; c.s = s; c.d = d; this.sim.place(c);
      const f = m.frame(s + 0.05, d), f0 = m.frame(s, d); c.heading = Math.atan2(f.y - f0.y, f.x - f0.x); c.px = c.x; c.py = c.y; c.pz = c.z; c.ph = c.heading;
    },
    lookAt(x, y, z, zoom) { this.cam.set(PX(x, y), PY(x, y, z), zoom, true); },
    renderNow(opts) {
      const o = Object.assign({ time: this.animT, budget: 0 }, opts || {});
      for (let i = 0; i < 4; i++) { this.renderer.render(this.cam, this.cars(1), o); if (!this.renderer.ter.queue.size) break; this.renderer.ter.process(1e9); }
      if (this.hud && !o.onlyCar && o.onlyCar !== 0 && o.hideCar === undefined) this.drawHud();
    },
    // fraction of car i's own pixels that are visible in the final frame (0 = fully hidden)
    measureVisible(i) {
      const cv = $('cv'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
      const grab = () => g.getImageData(0, 0, W, H).data;
      this.renderNow(); const A = grab();
      this.renderNow({ hideCar: i }); const B = grab();
      this.renderNow({ onlyCar: i }); const M = grab();
      let tot = 0, vis = 0;
      for (let p = 0; p < M.length; p += 4) {
        if (M[p + 3] < 200) continue; tot++;
        if (Math.abs(A[p] - B[p]) + Math.abs(A[p + 1] - B[p + 1]) + Math.abs(A[p + 2] - B[p + 2]) > 12) vis++;
      }
      this.renderNow();
      return { total: tot, visible: vis, fraction: tot ? vis / tot : 0 };
    },
  };
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  const msg = t => { $('msg').textContent = t || ''; };

  function wireUI() {
    const cv = $('cv');
    $('bPlay').onclick = () => { App.playing = !App.playing; App.status(); };
    $('bGen').onclick = () => { App.build($('sIsland').value, +$('iSeed').value | 0, +$('iRace').value | 0); };
    $('bRestart').onclick = () => { App.sim = new EGP.RaceSim(App.world, { seed: +$('iRace').value | 0, startAt: 3 }); App.director = new EGP.Director(App.world, App.sim); App.populateCars(); msg('Race restarted from the grid (same seeds -> identical race).'); };
    $('sSpeed').onchange = e => App.speed = +e.target.value;
    $('sQ').onchange = e => { App.autoQ = e.target.value === 'auto'; if (!App.autoQ) App.quality = +e.target.value; App.setRes(); };
    $('sRes').onchange = e => { App.res = +e.target.value; App.setRes(); };
    $('sCar').onchange = e => { App.followIdx = +e.target.value; $('sCam').value = 'follow'; };
    $('sCam').onchange = e => { if (e.target.value === 'follow') App.cam.set(App.cam.x, App.cam.y, 3.2); };
    for (const [id, key] of [['cBoxes', 'boxes'], ['cXray', 'xray'], ['cTrack', 'track'], ['cTiles', 'tiles']]) $(id).onchange = e => App.renderer.debug[key] = e.target.checked;
    $('cHud').onchange = e => App.hud = e.target.checked;
    $('bShot').onclick = () => { const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `egp-${App.world.cfg.id}-${Date.now()}.png`; a.click(); };
    $('bOcc').onclick = () => { const i = App.followIdx, r = App.measureVisible(i); msg(`Car #${App.sim.cars[i].team.num}: ${(r.fraction * 100).toFixed(1)}% of its ${r.total} pixels visible.`); };
    // inspection camera: drag to pan, wheel to zoom at cursor
    let drag = null;
    cv.onmousedown = e => { drag = [e.clientX, e.clientY, App.cam.tx, App.cam.ty]; if ($('sCam').value !== 'free') $('sCam').value = 'free'; cv.style.cursor = 'grabbing'; };
    window.onmouseup = () => { drag = null; cv.style.cursor = 'grab'; };
    window.onmousemove = e => {
      if (!drag) return; const r = cv.getBoundingClientRect(), s = (cv.width / r.width), sc = (cv.width / 1280) * App.cam.zoom;
      App.cam.tx = drag[2] - (e.clientX - drag[0]) * s / sc; App.cam.ty = drag[3] - (e.clientY - drag[1]) * s / sc; App.cam.x = App.cam.tx; App.cam.y = App.cam.ty;
    };
    cv.onwheel = e => {
      e.preventDefault(); if ($('sCam').value === 'director') $('sCam').value = 'free';
      const r = cv.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * cv.width, my = (e.clientY - r.top) / r.height * cv.height;
      const sc = (cv.width / 1280) * App.cam.tz, wx = App.cam.tx + (mx - cv.width / 2) / sc, wy = App.cam.ty + (my - cv.height / 2) / sc;
      const nz = Math.min(34, Math.max(0.3, App.cam.tz * Math.exp(-e.deltaY * 0.0015))), nsc = (cv.width / 1280) * nz;
      App.cam.tz = nz; if ($('sCam').value === 'free') { App.cam.tx = wx - (mx - cv.width / 2) / nsc; App.cam.ty = wy - (my - cv.height / 2) / nsc; }
    };
    window.onkeydown = e => {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'h' || e.key === 'H') document.body.classList.toggle('clean');
      if (e.key === ' ') { App.playing = !App.playing; e.preventDefault(); }
      if (e.key === 'f' || e.key === 'F') { if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); else document.exitFullscreen(); }
      if (e.key === 'd' || e.key === 'D') { $('cBoxes').checked = !$('cBoxes').checked; $('cBoxes').onchange({ target: $('cBoxes') }); }
      if (e.key === 'c' || e.key === 'C') $('sCam').value = 'director';
      if (/^[0-9]$/.test(e.key)) { const i = (+e.key + 9) % 10; App.followIdx = i; $('sCar').value = i; $('sCam').value = 'follow'; App.cam.tz = Math.max(App.cam.tz, 2.8); }
    };
  }

  window.addEventListener('load', () => {
    const sel = $('sIsland'); for (const id in EGP.islands) { if (EGP.islands[id].hidden) continue; const o = document.createElement('option'); o.value = id; o.textContent = `R${String(EGP.islands[id].round).padStart(2, '0')} ${EGP.islands[id].name}`; sel.appendChild(o); }
    wireUI(); App.setRes();
    const q = new URLSearchParams(location.search);
    App.build(q.get('island') || 'coral-bay', +(q.get('seed') || 1), +(q.get('race') || 7));
    if (q.get('cam')) $('sCam').value = q.get('cam');
    App.cam.set(0, 760, 0.44, true);
    window.EGP_APP = App;
    requestAnimationFrame(t => App.frame(t));
  });
})(globalThis.EGP);
