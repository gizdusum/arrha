// arrha.app enhancement: the night river behind the page, and feedback on the waitlist form.
// The page works without this file. It never intercepts the form: the submit stays a plain HTML
// POST to /api/waitlist, and the service's redirect (?joined=1, ?error=<code>) drives the state.
// Under prefers-reduced-motion the river is one still frame and nothing moves.
(function () {
  "use strict";

  const root = document.documentElement;
  root.classList.add("js");

  const BG = "#050b12";
  const WATER = "150,180,205";
  const LIGHTS = ["242,165,65", "255,214,150", "79,179,169"];
  const ROWS = 70;
  // A ripple ring falls off as exp(-(distance from its front)^2 / 900): past this many pixels
  // from the front it moves a line by less than a ten-thousandth of a pixel, so it is skipped.
  const REACH = 90;
  const MAX_DPR = 2;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  ready(function () {
    const hero = document.querySelector(".hero");
    const field = document.querySelector(".field");
    const email = document.getElementById("email");
    const consent = document.querySelector('.consent input[type="checkbox"]');
    const river = createRiver(hero);
    if (field && email) enhanceForm(field, email, consent, river);
  });

  // ------------------------------------------------------------------ form feedback

  function enhanceForm(field, email, consent, river) {
    const looksValid = function (v) {
      return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
    };
    const below = function (el, spread, offset) {
      const r = el.getBoundingClientRect();
      return [r.left + r.width * (0.5 - spread / 2 + Math.random() * spread), r.bottom + offset];
    };
    const sync = function () {
      field.classList.toggle("valid", looksValid(email.value));
    };

    email.addEventListener("focus", function () {
      const p = below(field, 0.6, 30);
      river.drop(p[0], p[1], 1);
    });
    email.addEventListener("input", function () {
      sync();
      field.classList.remove("done");
      const p = below(field, 0.6, 30);
      river.drop(p[0], p[1], 0.5);
    });
    if (consent) {
      consent.addEventListener("change", function () {
        const r = consent.getBoundingClientRect();
        river.drop(r.left, r.bottom + 20, 0.8);
      });
    }
    sync(); // the browser may have filled the field already

    // Back from a successful sign-up: the field shows the done state and a big ripple spreads.
    // With the message as the target the form skips the intro, so the ripple can come early;
    // otherwise it waits for the form to rise into view.
    if (new URLSearchParams(window.location.search).get("joined") === "1") {
      field.classList.add("done");
      window.setTimeout(
        function () {
          const p = below(field, 0, 40);
          river.drop(p[0], p[1], 2.2);
        },
        motion.matches ? 0 : document.querySelector(".note:target") ? 400 : 2000,
      );
    }
  }

  // ------------------------------------------------------------------ the river

  function createRiver(hero) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d", { alpha: false });
    const none = { drop: function () {} };
    if (!ctx) return none;
    canvas.className = "river";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);

    let W = 0;
    let H = 0;
    let lights = [];
    let lightsW = -1;
    let drops = [];
    let frameId = 0;
    // Pointer, eased towards its target; `wake` fades after the pointer stops.
    let mx = 0.5;
    let my = 0.6;
    let tx = 0.5;
    let ty = 0.6;
    let wake = 0;
    let lastPx = "";

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Only a width change moves the shore lights: on a phone the toolbar showing or hiding
      // changes the height alone, and the lights should stay where they are.
      if (W !== lightsW) placeLights();
      if (motion.matches) draw(0);
    }

    function placeLights() {
      lightsW = W;
      const n = Math.max(6, Math.round(W / 120));
      lights = [];
      for (let i = 0; i < n; i++) {
        lights.push({
          x: (i + Math.random() * 0.8) / n,
          c: LIGHTS[i % LIGHTS.length],
          s: 0.4 + Math.random() * 0.6,
          ph: Math.random() * 6.283,
        });
      }
    }

    function draw(t) {
      const now = performance.now() / 1000;
      const par = mx - 0.5;
      const hz = H * (0.3 + (my - 0.5) * 0.04);

      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, W, H);
      const sky = ctx.createLinearGradient(0, 0, 0, hz);
      sky.addColorStop(0, BG);
      sky.addColorStop(1, "rgba(" + WATER + ",0.035)");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, hz);

      // The far shore and its lights.
      const shore = function (x) {
        return hz - 6 - 8 * Math.sin(x * 0.004 + 1.3) - 5 * Math.sin(x * 0.013) - par * 6;
      };
      ctx.fillStyle = "rgba(0,0,0,.35)";
      ctx.beginPath();
      ctx.moveTo(0, hz);
      for (let x = 0; x <= W; x += 24) ctx.lineTo(x, shore(x));
      ctx.lineTo(W, hz);
      ctx.closePath();
      ctx.fill();
      for (const L of lights) {
        const lx = (L.x - par * 0.03) * W;
        const ly = hz - 8 - 6 * Math.sin(lx * 0.004 + 1.3);
        const a = 0.55 * L.s * (0.8 + 0.2 * Math.sin(t * 1.7 + L.ph));
        ctx.fillStyle = "rgba(" + L.c + "," + a.toFixed(3) + ")";
        ctx.beginPath();
        ctx.arc(lx, ly, 1.2 + L.s, 0, 6.283);
        ctx.fill();
      }

      // Ripple lines, closer together towards the horizon.
      drops = drops.filter(function (D) {
        return now - D.t0 < 3;
      });
      // Each live ripple, with what every row needs from it worked out once per frame.
      const rings = drops.map(function (D) {
        const age = now - D.t0;
        const front = age * 140;
        return {
          x: D.x,
          y: D.y,
          front: front,
          gain: D.s * 6 * (1 - age / 3),
          outer: front + REACH,
          inner: Math.max(0, front - REACH),
          x0: 0,
          x1: 0,
          h0: 0,
          ey2: 0,
        };
      });
      const near = [];
      const wakeOn = wake > 0.005;
      const px = mx * W;
      const py = my * H;
      for (let r = 0; r < ROWS; r++) {
        const d = r / ROWS;
        const p = d * d;
        const y0 = hz + 4 + p * (H - hz);
        const amp = 0.6 + p * 7;
        const k = 0.012 / (0.3 + p);
        const speed = 0.6 + p * 0.6;
        ctx.strokeStyle = "rgba(" + WATER + "," + (0.025 + p * 0.06).toFixed(3) + ")";
        ctx.lineWidth = 0.6 + p * 0.8;
        // The ripples whose ring crosses this row, and the stretch of the row each one touches
        // (between its inner and outer edge).
        near.length = 0;
        for (const R of rings) {
          const ey = (y0 - R.y) * 1.8;
          if (Math.abs(ey) >= R.outer) continue;
          const half = Math.sqrt(R.outer * R.outer - ey * ey);
          R.x0 = R.x - half;
          R.x1 = R.x + half;
          R.h0 = Math.abs(ey) < R.inner ? Math.sqrt(R.inner * R.inner - ey * ey) : 0;
          R.ey2 = ey * ey;
          near.push(R);
        }
        ctx.beginPath();
        for (let x = 0; x <= W; x += 10) {
          const sh = x + par * p * 120;
          let y = y0 + amp * Math.sin(sh * k + t * speed + r * 1.7);
          y += amp * 0.5 * Math.sin(sh * 0.031 - t * 0.9 + r);
          if (wakeOn) {
            const dx = x - px;
            const dy = y0 - py;
            const dist = Math.sqrt(dx * dx + dy * dy);
            y += wake * 10 * Math.exp((-dist * dist) / 18000) * Math.sin(dist * 0.06 - t * 3);
          }
          for (const R of near) {
            if (x < R.x0 || x > R.x1) continue;
            const ex = x - R.x;
            if (R.h0 && Math.abs(ex) < R.h0) continue; // inside the ring, already calm
            const dd = Math.sqrt(ex * ex + R.ey2);
            const u = dd - R.front;
            y += R.gain * Math.exp((-u * u) / 900) * Math.sin(dd * 0.09);
          }
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      // Reflections of the shore lights, wobbling and stretching towards the viewer.
      for (const L of lights) {
        const bx = (L.x - par * 0.03) * W;
        for (let j = 0; j < 26; j++) {
          const d = j / 26;
          const p = d * d;
          const y = hz + 6 + p * (H - hz) * 0.85;
          const wob = Math.sin(t * 1.3 + j * 0.9 + L.ph) * (2 + p * 16) + par * p * 72;
          const len = (3 + p * 26) * (0.6 + 0.4 * Math.sin(t * 2 + j + L.ph));
          ctx.fillStyle = "rgba(" + L.c + "," + ((1 - d) * 0.16 * L.s).toFixed(3) + ")";
          ctx.fillRect(bx + wob - len / 2, y, len, 1 + p * 1.5);
        }
      }
    }

    function frame(ms) {
      frameId = 0;
      mx += (tx - mx) * 0.04;
      my += (ty - my) * 0.04;
      wake *= 0.985;
      // Very subtle parallax on the text block, written only when it changes.
      const v = ((mx - 0.5) * -10).toFixed(1) + "px " + ((my - 0.5) * -6).toFixed(1) + "px";
      if (v !== lastPx && hero) {
        lastPx = v;
        const xy = v.split(" ");
        hero.style.setProperty("--px", xy[0]);
        hero.style.setProperty("--py", xy[1]);
      }
      draw(ms / 1000);
      start();
    }

    function start() {
      if (!frameId && !motion.matches && !document.hidden) frameId = requestAnimationFrame(frame);
    }
    function stop() {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
    }

    function setMotion() {
      stop();
      if (motion.matches) {
        mx = tx = 0.5;
        my = ty = 0.6;
        wake = 0;
        drops = [];
        if (hero) {
          hero.style.removeProperty("--px");
          hero.style.removeProperty("--py");
        }
        lastPx = "";
        draw(0);
      } else {
        start();
      }
    }

    window.addEventListener(
      "pointermove",
      function (e) {
        if (motion.matches || !W || !H) return;
        tx = e.clientX / W;
        ty = e.clientY / H;
        wake = Math.min(1, wake + 0.08);
      },
      { passive: true },
    );
    let resizePending = false;
    window.addEventListener("resize", function () {
      if (resizePending) return;
      resizePending = true;
      requestAnimationFrame(function () {
        resizePending = false;
        resize();
      });
    });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) stop();
      else start();
    });
    // Safari before 14 has only the older addListener on MediaQueryList.
    if (typeof motion.addEventListener === "function") motion.addEventListener("change", setMotion);
    else if (typeof motion.addListener === "function") motion.addListener(setMotion);

    resize();
    setMotion();

    return {
      drop: function (x, y, strength) {
        if (motion.matches) return;
        drops.push({ x: x, y: y, t0: performance.now() / 1000, s: strength });
        if (drops.length > 12) drops.shift();
      },
    };
  }
})();
