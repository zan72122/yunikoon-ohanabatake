(function () {
  "use strict";

  // ---------------------------------------------------------------------------
  // Query parameters & environment flags
  // ---------------------------------------------------------------------------
  var params = new URLSearchParams(window.location.search);
  var SCREENSHOT_MODE = params.get("screenshot") === "1";
  var REDUCED_PARAM = params.get("reducedMotion") === "1";

  var rawP = params.get("p");
  var HAS_EXPLICIT_P = rawP !== null && rawP !== "" && !isNaN(parseFloat(rawP));
  var INITIAL_P = HAS_EXPLICIT_P ? clamp01(parseFloat(rawP)) : 0;

  var mqlReduced = window.matchMedia
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };
  var mqlCoarse = window.matchMedia
    ? window.matchMedia("(pointer: coarse)")
    : { matches: false };

  function isReducedMotion() {
    return REDUCED_PARAM || Boolean(mqlReduced && mqlReduced.matches);
  }

  function isPointerParallaxEnabled() {
    return (
      !SCREENSHOT_MODE &&
      !isReducedMotion() &&
      !(mqlCoarse && mqlCoarse.matches)
    );
  }

  // ---------------------------------------------------------------------------
  // DOM references
  // ---------------------------------------------------------------------------
  var els = {
    loader: document.getElementById("loader"),
    hud: document.getElementById("hud"),
    btnRestart: document.getElementById("btn-restart"),
    btnSound: document.getElementById("btn-sound"),
    spacer: document.getElementById("scroll-spacer"),

    scenes: [
      document.getElementById("scene-1"),
      document.getElementById("scene-2"),
      document.getElementById("scene-3"),
      document.getElementById("scene-4"),
    ],

    s1Scene: document.getElementById("s1-scene"),
    s1Copy: document.getElementById("s1-copy"),
    s1Mid: document.getElementById("s1-mid"),
    s1Near: document.getElementById("s1-near"),

    s2Scene: document.getElementById("s2-scene"),
    s2Mid: document.getElementById("s2-mid"),
    s2Near: document.getElementById("s2-near"),
    s2Copy: document.getElementById("s2-copy"),

    s3Scene: document.getElementById("s3-scene"),
    s3Mid: document.getElementById("s3-mid"),
    s3Near: document.getElementById("s3-near"),
    s3Copy: document.getElementById("s3-copy"),

    s4Scene: document.getElementById("s4-scene"),
    s4Mid: document.getElementById("s4-mid"),
    s4Near: document.getElementById("s4-near"),
    s4Copy: document.getElementById("s4-copy"),

    fxT12: document.getElementById("fx-t12"),
    t12Veil: document.getElementById("t12-veil"),
    t12Reeds: document.getElementById("t12-reeds"),

    fxT23: document.getElementById("fx-t23"),
    t23Curtain: document.getElementById("t23-curtain"),

    fxT34: document.getElementById("fx-t34"),
    doorBackingWrapLeft: document.getElementById("door-backing-wrap-left"),
    doorBackingWrapRight: document.getElementById("door-backing-wrap-right"),
    doorLeft: document.getElementById("door-left"),
    doorRight: document.getElementById("door-right"),
    doorBackingLeft: document.getElementById("door-backing-left"),
    doorBackingRight: document.getElementById("door-backing-right"),
  };

  var qaTextNodes = Array.prototype.slice.call(
    document.querySelectorAll("[data-qa-label]")
  );

  // ---------------------------------------------------------------------------
  // Anchor metadata (from layer_inspection.json)
  // ---------------------------------------------------------------------------
  var ANCHORS = {
    all: { top: true, bottom: true, left: true, right: true },
    bottomRight: { top: false, bottom: true, left: false, right: true },
    bottomLeftRight: { top: false, bottom: true, left: true, right: true },
    bottomOnly: { top: false, bottom: true, left: false, right: false },
    floating: { top: false, bottom: false, left: false, right: false },
  };

  // ---------------------------------------------------------------------------
  // Math & easing helpers
  // ---------------------------------------------------------------------------
  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function clamp01(v) {
    return v < 0 ? 0 : v > 1 ? 1 : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function invLerp(a, b, v) {
    return clamp01((v - a) / (b - a));
  }

  function easeInQuad(t) {
    return t * t;
  }

  function easeOutQuad(t) {
    return 1 - (1 - t) * (1 - t);
  }

  function easeInCubic(t) {
    return t * t * t;
  }

  function easeOutCubic(t) {
    var u = 1 - t;
    return 1 - u * u * u;
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function easeInOutSine(t) {
    return -(Math.cos(Math.PI * t) - 1) / 2;
  }

  /**
   * Clamp inward translation on anchored edges so cut borders never enter the frame.
   * Outward movement (away from an unanchored edge) stays completely free.
   * tx, ty are percentages of the shared 16:9 container.
   */
  function clampToAnchors(tx, ty, scale, anchor) {
    var halfExtra = Math.max(0, ((scale - 1) * 100) * 0.5 - 0.5);
    var cx = tx;
    var cy = ty;

    if (anchor.left && cx > halfExtra) cx = halfExtra;
    if (anchor.right && cx < -halfExtra) cx = -halfExtra;
    if (anchor.top && cy > halfExtra) cy = halfExtra;
    if (anchor.bottom && cy < -halfExtra) cy = -halfExtra;

    return { x: cx, y: cy };
  }

  function setLayerTransform(el, tx, ty, scale, anchor) {
    var c = anchor ? clampToAnchors(tx, ty, scale, anchor) : { x: tx, y: ty };
    el.style.transform =
      "translate3d(" +
      c.x.toFixed(3) +
      "%, " +
      c.y.toFixed(3) +
      "%, 0) scale(" +
      scale.toFixed(4) +
      ")";
  }

  function setVisible(el, visible) {
    el.style.visibility = visible ? "visible" : "hidden";
  }

  function setCopyState(el, opacity, offsetYpx) {
    if (opacity <= 0.005) {
      el.style.visibility = "hidden";
      el.style.opacity = "0";
      return;
    }
    el.style.visibility = "visible";
    el.style.opacity = opacity.toFixed(3);
    el.style.transform =
      "translate3d(0, " + offsetYpx.toFixed(2) + "px, 0)";
  }

  // ---------------------------------------------------------------------------
  // Pure, reversible render(p, ptrX, ptrY)
  // ---------------------------------------------------------------------------
  // Scene boundaries:
  //   Scene 1: [0.00, 0.25)  |  T1->2: [0.20, 0.30] (swap @ 0.25)
  //   Scene 2: [0.25, 0.50)  |  T2->3: [0.45, 0.55] (swap @ 0.50)
  //   Scene 3: [0.50, 0.75)  |  T3->4: [0.70, 0.80] (swap @ 0.75)
  //   Scene 4: [0.75, 1.00]
  function render(rawProgress, rawPtrX, rawPtrY) {
    var p = clamp01(rawProgress);
    var reduced = isReducedMotion();
    var ptrX = reduced || !isPointerParallaxEnabled() ? 0 : rawPtrX;
    var ptrY = reduced || !isPointerParallaxEnabled() ? 0 : rawPtrY;

    // Determine single active scene (strictly mutually exclusive: zero ghosting)
    var activeIdx = p < 0.25 ? 0 : p < 0.5 ? 1 : p < 0.75 ? 2 : 3;

    for (var i = 0; i < 4; i++) {
      setVisible(els.scenes[i], i === activeIdx);
    }

    // Fixed HUD chrome: completely hidden at p=0, appears only after scrolling starts
    var hudAlpha = invLerp(0.02, 0.055, p);
    if (hudAlpha <= 0.001) {
      els.hud.style.opacity = "0";
      els.hud.style.visibility = "hidden";
      els.hud.classList.remove("is-visible");
    } else {
      els.hud.style.opacity = hudAlpha.toFixed(3);
      els.hud.style.visibility = "visible";
      els.hud.classList.add("is-visible");
    }
    if (activeIdx === 3) {
      els.hud.classList.add("is-night");
    } else {
      els.hud.classList.remove("is-night");
    }

    // -------------------------------------------------------------------------
    // Reduced Motion: clean still composition for each scene, zero parallax
    // -------------------------------------------------------------------------
    if (reduced) {
      setVisible(els.fxT12, false);
      setVisible(els.fxT23, false);
      setVisible(els.fxT34, false);

      if (activeIdx === 0) {
        setLayerTransform(els.s1Scene, 0, 0, 1.15, ANCHORS.all);
        setLayerTransform(els.s1Mid, 0, 0, 1.08, ANCHORS.bottomRight);
        setLayerTransform(els.s1Near, 0, 0, 1.12, ANCHORS.all);
        els.s1Copy.style.visibility = "visible";
        els.s1Copy.style.opacity = "1";
        els.s1Copy.style.transform = "translate3d(-50%, 0, 0)";
      } else {
        els.s1Copy.style.visibility = "hidden";
        els.s1Copy.style.opacity = "0";
      }

      if (activeIdx === 1) {
        setLayerTransform(els.s2Scene, 0, 0, 1.15, ANCHORS.all);
        setLayerTransform(els.s2Mid, 0, 0, 1.04, ANCHORS.floating);
        setLayerTransform(els.s2Near, 0, 0, 1.12, ANCHORS.bottomLeftRight);
        setCopyState(els.s2Copy, 1, 0);
      } else {
        setCopyState(els.s2Copy, 0, 0);
      }

      if (activeIdx === 2) {
        setLayerTransform(els.s3Scene, 0, 0, 1.15, ANCHORS.all);
        setLayerTransform(els.s3Mid, 0, 0, 1.1, ANCHORS.bottomRight);
        setLayerTransform(els.s3Near, 0, 0, 1.14, ANCHORS.all);
        setCopyState(els.s3Copy, 1, 0);
      } else {
        setCopyState(els.s3Copy, 0, 0);
      }

      if (activeIdx === 3) {
        setLayerTransform(els.s4Scene, 0, 0, 1.15, ANCHORS.all);
        setLayerTransform(els.s4Mid, 0, 0, 1.08, ANCHORS.bottomOnly);
        setVisible(els.s4Near, true);
        setLayerTransform(els.s4Near, 0, 0, 1.1, ANCHORS.all);
        setCopyState(els.s4Copy, 1, 0);
      } else {
        setCopyState(els.s4Copy, 0, 0);
      }

      updateQATextBoxes();
      return;
    }

    // -------------------------------------------------------------------------
    // Scene 1: Cover / Rainbow Meadow  (p in [0.00, 0.25))
    // -------------------------------------------------------------------------
    if (activeIdx === 0) {
      var u1 = invLerp(0.0, 0.2, p);
      var out1 = invLerp(0.2, 0.25, p);
      var eOut1 = easeInCubic(out1);

      setLayerTransform(
        els.s1Scene,
        -u1 * 1.4 + ptrX * 0.5,
        -u1 * 1.5 + eOut1 * 1.4 + ptrY * 0.4,
        1.15 + u1 * 0.03 + eOut1 * 0.16,
        ANCHORS.all
      );

      setLayerTransform(
        els.s1Mid,
        -u1 * 2.0 + eOut1 * 9.0 + ptrX * 0.9,
        -u1 * 2.1 + eOut1 * 7.0 + ptrY * 0.65,
        1.08 + u1 * 0.04 + eOut1 * 0.24,
        ANCHORS.bottomRight
      );

      setLayerTransform(
        els.s1Near,
        -u1 * 2.8 + ptrX * 1.45,
        -u1 * 3.0 + ptrY * 1.1,
        1.12 + u1 * 0.07 + eOut1 * 0.48,
        ANCHORS.all
      );

      // Giant cover title sandwiched between s1-scene and s1-mid/s1-near
      var s1CopyAlpha = 1 - invLerp(0.145, 0.2, p);
      if (s1CopyAlpha <= 0.005) {
        els.s1Copy.style.visibility = "hidden";
        els.s1Copy.style.opacity = "0";
      } else {
        var coverDriftY = -u1 * 3.0 + ptrY * 0.55;
        var coverScale = 1 + u1 * 0.03 + eOut1 * 0.08;
        els.s1Copy.style.visibility = "visible";
        els.s1Copy.style.opacity = s1CopyAlpha.toFixed(3);
        els.s1Copy.style.transform =
          "translate3d(calc(-50% + " +
          (ptrX * 0.65).toFixed(2) +
          "%), " +
          coverDriftY.toFixed(3) +
          "%, 0) scale(" +
          coverScale.toFixed(4) +
          ")";
      }
    } else {
      els.s1Copy.style.visibility = "hidden";
      els.s1Copy.style.opacity = "0";
    }

    // -------------------------------------------------------------------------
    // Scene 2: Pond  (p in [0.25, 0.50))
    // -------------------------------------------------------------------------
    if (activeIdx === 1) {
      var in2 = invLerp(0.25, 0.31, p);
      var eIn2 = easeOutCubic(in2);
      var u2 = invLerp(0.3, 0.45, p);
      var out2 = invLerp(0.45, 0.5, p);
      var eOut2 = easeInQuad(out2);

      setLayerTransform(
        els.s2Scene,
        1.8 - u2 * 3.4 - eOut2 * 3.6 + ptrX * 0.5,
        0.8 - u2 * 1.4 + ptrY * 0.4,
        1.15 + (1 - eIn2) * 0.12,
        ANCHORS.all
      );

      // s2-mid is a floating island (x 3..44%, y 51..97%): deliberately small motion
      setLayerTransform(
        els.s2Mid,
        1.2 - u2 * 2.2 - eOut2 * 2.8 + ptrX * 0.6,
        0.5 - u2 * 0.9 + ptrY * 0.4,
        1.04 + (1 - eIn2) * 0.08,
        ANCHORS.floating
      );

      // s2-near reeds emerge close to camera after pass-through, then settle
      setLayerTransform(
        els.s2Near,
        2.8 - u2 * 5.6 - eOut2 * 2.8 + ptrX * 1.35,
        (1 - eIn2) * 9.5 + 0.8 - u2 * 2.2 + ptrY * 1.0,
        1.12 + (1 - eIn2) * 0.34,
        ANCHORS.bottomLeftRight
      );

      var s2InAlpha = invLerp(0.295, 0.33, p);
      var s2OutAlpha = 1 - invLerp(0.44, 0.468, p);
      var s2Alpha = Math.min(s2InAlpha, s2OutAlpha);
      setCopyState(els.s2Copy, s2Alpha, (1 - s2InAlpha) * 10 - u2 * 6);
    } else {
      setCopyState(els.s2Copy, 0, 0);
    }

    // -------------------------------------------------------------------------
    // Scene 3: Flower Hill  (p in [0.50, 0.75))
    // -------------------------------------------------------------------------
    if (activeIdx === 2) {
      var in3 = invLerp(0.5, 0.56, p);
      var eIn3 = easeOutQuad(in3);
      var u3 = invLerp(0.55, 0.7, p);
      var out3 = invLerp(0.7, 0.75, p);

      setLayerTransform(
        els.s3Scene,
        (1 - eIn3) * 4.0 + 1.8 - u3 * 3.6 - out3 * 1.2 + ptrX * 0.5,
        0.6 - u3 * 1.2 + ptrY * 0.4,
        1.15,
        ANCHORS.all
      );

      setLayerTransform(
        els.s3Mid,
        (1 - eIn3) * 6.0 + 2.0 - u3 * 4.4 - out3 * 1.2 + ptrX * 0.85,
        1.0 - u3 * 1.8 + ptrY * 0.6,
        1.1,
        ANCHORS.bottomRight
      );

      setLayerTransform(
        els.s3Near,
        (1 - eIn3) * 4.5 + 2.4 - u3 * 5.8 - out3 * 1.6 + ptrX * 1.45,
        1.1 - u3 * 2.2 + ptrY * 1.05,
        1.14,
        ANCHORS.all
      );

      var s3InAlpha = invLerp(0.54, 0.575, p);
      var s3OutAlpha = 1 - invLerp(0.69, 0.715, p);
      var s3Alpha = Math.min(s3InAlpha, s3OutAlpha);
      setCopyState(els.s3Copy, s3Alpha, (1 - s3InAlpha) * 10 - u3 * 6);
    } else {
      setCopyState(els.s3Copy, 0, 0);
    }

    // -------------------------------------------------------------------------
    // Scene 4: Starry Night Finale  (p in [0.75, 1.00])
    // -------------------------------------------------------------------------
    if (activeIdx === 3) {
      var u4 = invLerp(0.8, 1.0, p);

      setLayerTransform(
        els.s4Scene,
        ptrX * 0.45,
        1.2 - u4 * 2.4 + ptrY * 0.4,
        1.15 + u4 * 0.03,
        ANCHORS.all
      );

      setLayerTransform(
        els.s4Mid,
        ptrX * 0.75,
        1.6 - u4 * 3.2 + ptrY * 0.55,
        1.08 + u4 * 0.02,
        ANCHORS.bottomOnly
      );

      // Hand off seamlessly from symmetric door leaves at p = 0.80
      if (p < 0.8) {
        setVisible(els.s4Near, false);
      } else {
        setVisible(els.s4Near, true);
        setLayerTransform(
          els.s4Near,
          ptrX * 1.3,
          -u4 * 2.5 + ptrY * 0.95,
          1.1 + u4 * 0.06,
          ANCHORS.all
        );
      }

      var s4InAlpha = invLerp(0.785, 0.84, p);
      setCopyState(els.s4Copy, s4InAlpha, (1 - s4InAlpha) * 10 - u4 * 4);
    } else {
      setCopyState(els.s4Copy, 0, 0);
    }

    // -------------------------------------------------------------------------
    // Transition 1 -> 2: Forward Zoom Through Scene 2 Reeds  (p in (0.20, 0.30))
    // -------------------------------------------------------------------------
    if (p > 0.2 && p < 0.3) {
      var t12 = (p - 0.2) / 0.1;
      setVisible(els.fxT12, true);

      // Opaque sage-watercolor pass-through veil seals the swap at t12 = 0.50
      var veilAlpha;
      if (t12 < 0.45) {
        veilAlpha = easeInOutSine(invLerp(0.22, 0.45, t12));
      } else if (t12 <= 0.55) {
        veilAlpha = 1;
      } else {
        veilAlpha = 1 - easeInOutSine(invLerp(0.55, 0.82, t12));
      }
      els.t12Veil.style.opacity = veilAlpha.toFixed(3);

      // Looming s2-near reeds zooming forward past the camera on entry half
      if (t12 > 0.02 && t12 < 0.56) {
        var rProg = invLerp(0.02, 0.52, t12);
        var rIn = invLerp(0.02, 0.2, t12);
        var rOut = 1 - invLerp(0.46, 0.56, t12);
        var reedAlpha = Math.min(rIn, rOut);
        var reedScale = lerp(1.04, 1.68, easeInQuad(rProg));
        var reedTy = lerp(16, -6, easeOutQuad(rProg));
        els.t12Reeds.style.visibility = "visible";
        els.t12Reeds.style.opacity = reedAlpha.toFixed(3);
        els.t12Reeds.style.transform =
          "translate3d(0%, " +
          reedTy.toFixed(3) +
          "%, 0) scale(" +
          reedScale.toFixed(4) +
          ")";
      } else {
        els.t12Reeds.style.visibility = "hidden";
        els.t12Reeds.style.opacity = "0";
      }
    } else {
      setVisible(els.fxT12, false);
    }

    // -------------------------------------------------------------------------
    // Transition 2 -> 3: One-Directional Tracking Curtain  (p in (0.45, 0.55))
    // -------------------------------------------------------------------------
    if (p > 0.45 && p < 0.55) {
      var t23 = (p - 0.45) / 0.1;
      var xVw = lerp(104, -148, easeInOutSine(t23));
      setVisible(els.fxT23, true);
      els.t23Curtain.style.transform =
        "translate3d(" + xVw.toFixed(3) + "vw, 0, 0)";
    } else {
      setVisible(els.fxT23, false);
    }

    // -------------------------------------------------------------------------
    // Transition 3 -> 4: Symmetric Flowering Branch Doors  (p in (0.70, 0.80))
    // -------------------------------------------------------------------------
    if (p > 0.7 && p < 0.8) {
      var t34 = (p - 0.7) / 0.1;
      setVisible(els.fxT34, true);

      var doorX;
      var doorScale;
      var backingOpacity;

      if (t34 < 0.44) {
        // Closing inward from off-screen
        var c = easeInOutCubic(t34 / 0.44);
        doorX = lerp(-30, 52, c);
        doorScale = lerp(1.06, 1.1, c);
        backingOpacity = invLerp(0.0, 0.12, t34);
      } else if (t34 <= 0.56) {
        // Fully closed: solid twilight overlap completely covers screen for swap @ 0.50
        doorX = 52;
        doorScale = 1.1;
        backingOpacity = 1;
      } else {
        // Opening outward directly into Scene 4's s4-near resting frame
        var o = easeInOutCubic((t34 - 0.56) / 0.44);
        doorX = lerp(52, 0, o);
        doorScale = 1.1;
        backingOpacity = 1 - invLerp(0.76, 0.98, o);
      }

      var leftTf =
        "translate3d(" +
        doorX.toFixed(3) +
        "%, 0%, 0) scale(" +
        doorScale.toFixed(4) +
        ")";
      var rightTf =
        "translate3d(" +
        (-doorX).toFixed(3) +
        "%, 0%, 0) scale(" +
        doorScale.toFixed(4) +
        ")";

      els.doorBackingWrapLeft.style.transform = leftTf;
      els.doorBackingWrapRight.style.transform = rightTf;
      els.doorLeft.style.transform = leftTf;
      els.doorRight.style.transform = rightTf;
      els.doorBackingLeft.style.opacity = backingOpacity.toFixed(3);
      els.doorBackingRight.style.opacity = backingOpacity.toFixed(3);
    } else {
      setVisible(els.fxT34, false);
    }

    updateQATextBoxes();
  }

  // ---------------------------------------------------------------------------
  // QA Hook: expose visible text bounding boxes & computed typography
  // ---------------------------------------------------------------------------
  function isNodeVisiblyRendered(el) {
    var cur = el;
    while (cur && cur.nodeType === 1) {
      var cs = window.getComputedStyle(cur);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        parseFloat(cs.opacity) <= 0.05
      ) {
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  }

  function measureTightTextRect(el) {
    try {
      var range = document.createRange();
      range.selectNodeContents(el);
      var r = range.getBoundingClientRect();
      if (r && r.width > 0 && r.height > 0) {
        return r;
      }
    } catch (_err) {
      // Fallback to element box
    }
    return el.getBoundingClientRect();
  }

  function updateQATextBoxes() {
    var boxes = [];
    for (var i = 0; i < qaTextNodes.length; i++) {
      var el = qaTextNodes[i];
      if (!isNodeVisiblyRendered(el)) continue;
      var rect = measureTightTextRect(el);
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      var cs = window.getComputedStyle(el);
      boxes.push({
        label: el.getAttribute("data-qa-label"),
        color: cs.color,
        fontSize: Math.round(parseFloat(cs.fontSize) * 10) / 10,
        fontWeight: parseInt(cs.fontWeight, 10) || 400,
        x0: Math.round(rect.left * 10) / 10,
        y0: Math.round(rect.top * 10) / 10,
        x1: Math.round(rect.right * 10) / 10,
        y1: Math.round(rect.bottom * 10) / 10,
      });
    }
    window.__QA_TEXT_BOXES__ = boxes;
  }

  // ---------------------------------------------------------------------------
  // Scroll & Animation Loop
  // ---------------------------------------------------------------------------
  var targetP = INITIAL_P;
  var displayP = INITIAL_P;
  var targetPtrX = 0;
  var targetPtrY = 0;
  var displayPtrX = 0;
  var displayPtrY = 0;
  var rafId = null;
  var lastTime = 0;
  var ignoreNextScroll = false;

  function getMaxScroll() {
    var docH = document.documentElement.scrollHeight;
    var winH = window.innerHeight || document.documentElement.clientHeight || 1;
    return Math.max(1, docH - winH);
  }

  function readScrollP() {
    var y =
      window.scrollY ||
      window.pageYOffset ||
      document.documentElement.scrollTop ||
      0;
    return clamp01(y / getMaxScroll());
  }

  function scheduleTick() {
    if (rafId === null) {
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    }
  }

  function tick(now) {
    rafId = null;
    var dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    var immediate = SCREENSHOT_MODE || isReducedMotion();
    if (immediate) {
      displayP = targetP;
      displayPtrX = 0;
      displayPtrY = 0;
      render(displayP, 0, 0);
      return;
    }

    var pLerp = 1 - Math.exp(-11 * dt);
    var ptrLerp = 1 - Math.exp(-7 * dt);

    displayP += (targetP - displayP) * pLerp;
    displayPtrX += (targetPtrX - displayPtrX) * ptrLerp;
    displayPtrY += (targetPtrY - displayPtrY) * ptrLerp;

    var pDiff = Math.abs(targetP - displayP);
    var ptrDiff =
      Math.abs(targetPtrX - displayPtrX) + Math.abs(targetPtrY - displayPtrY);

    if (pDiff < 0.00004) displayP = targetP;
    if (ptrDiff < 0.0005) {
      displayPtrX = targetPtrX;
      displayPtrY = targetPtrY;
    }

    render(displayP, displayPtrX, displayPtrY);

    if (displayP !== targetP || displayPtrX !== targetPtrX || displayPtrY !== targetPtrY) {
      scheduleTick();
    }
  }

  window.addEventListener(
    "scroll",
    function () {
      if (ignoreNextScroll) {
        ignoreNextScroll = false;
        return;
      }
      if (SCREENSHOT_MODE && HAS_EXPLICIT_P) {
        return;
      }
      targetP = readScrollP();
      if (SCREENSHOT_MODE || isReducedMotion()) {
        displayP = targetP;
        render(displayP, 0, 0);
      } else {
        scheduleTick();
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "resize",
    function () {
      if (HAS_EXPLICIT_P && SCREENSHOT_MODE) {
        render(INITIAL_P, 0, 0);
      } else {
        render(displayP, displayPtrX, displayPtrY);
      }
    },
    { passive: true }
  );

  window.addEventListener(
    "pointermove",
    function (e) {
      if (!isPointerParallaxEnabled()) return;
      if (e.pointerType && e.pointerType !== "mouse") return;
      var w = window.innerWidth || 1;
      var h = window.innerHeight || 1;
      targetPtrX = clamp((e.clientX / w - 0.5) * 2, -1, 1);
      targetPtrY = clamp((e.clientY / h - 0.5) * 2, -1, 1);
      scheduleTick();
    },
    { passive: true }
  );

  window.addEventListener(
    "pointerleave",
    function () {
      if (!isPointerParallaxEnabled()) return;
      targetPtrX = 0;
      targetPtrY = 0;
      scheduleTick();
    },
    { passive: true }
  );

  if (mqlReduced && typeof mqlReduced.addEventListener === "function") {
    mqlReduced.addEventListener("change", function () {
      render(displayP, 0, 0);
    });
  }

  // ---------------------------------------------------------------------------
  // HUD Interactions: Restart & Minimal Web Audio Music-Box Toggle
  // ---------------------------------------------------------------------------
  if (els.btnRestart) {
    els.btnRestart.addEventListener("click", function () {
      if (isReducedMotion()) {
        window.scrollTo(0, 0);
        targetP = 0;
        displayP = 0;
        render(0, 0, 0);
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  }

  var audioCtx = null;
  var soundTimer = null;
  var soundOn = false;
  var noteIdx = 0;
  // Gentle C-major / pentatonic lullaby frequencies (Hz)
  var MELODY = [523.25, 659.25, 783.99, 1046.5, 880.0, 783.99, 659.25, 587.33];

  function playMusicBoxNote() {
    if (!audioCtx || audioCtx.state !== "running") return;
    var now = audioCtx.currentTime;
    var freq = MELODY[noteIdx % MELODY.length];
    noteIdx += 1;

    var osc = audioCtx.createOscillator();
    var overtone = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    var overGain = audioCtx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);

    overtone.type = "triangle";
    overtone.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.035, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.6);

    overGain.gain.setValueAtTime(0.0001, now);
    overGain.gain.exponentialRampToValueAtTime(0.008, now + 0.02);
    overGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

    osc.connect(gain);
    overtone.connect(overGain);
    overGain.connect(gain);
    gain.connect(audioCtx.destination);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 1.65);
    overtone.stop(now + 0.75);
  }

  function setSoundEnabled(enabled) {
    soundOn = enabled;
    if (els.btnSound) {
      els.btnSound.setAttribute("aria-pressed", enabled ? "true" : "false");
      els.btnSound.textContent = enabled ? "おと オン" : "おと オフ";
    }
    if (soundTimer !== null) {
      window.clearInterval(soundTimer);
      soundTimer = null;
    }
    if (!enabled) {
      if (audioCtx && typeof audioCtx.suspend === "function") {
        audioCtx.suspend().catch(function () {});
      }
      return;
    }
    var AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      if (!audioCtx) {
        audioCtx = new AudioCtor();
      }
      if (audioCtx.state === "suspended") {
        audioCtx.resume().catch(function () {});
      }
      playMusicBoxNote();
      soundTimer = window.setInterval(playMusicBoxNote, 1450);
    } catch (_err) {
      soundOn = false;
    }
  }

  if (els.btnSound) {
    els.btnSound.addEventListener("click", function () {
      setSoundEnabled(!soundOn);
    });
  }

  // ---------------------------------------------------------------------------
  // Image readiness & Loader / Screenshot readiness gate
  // ---------------------------------------------------------------------------
  function waitForImage(img) {
    if (!img) return Promise.resolve();
    return new Promise(function (resolve) {
      var settled = false;
      function done() {
        if (settled) return;
        settled = true;
        resolve();
      }
      var timer = window.setTimeout(done, 4000);
      function finish() {
        window.clearTimeout(timer);
        done();
      }
      if (img.complete && img.naturalWidth > 0) {
        if (typeof img.decode === "function") {
          img.decode().then(finish, finish);
        } else {
          finish();
        }
        return;
      }
      img.addEventListener("load", function () {
        if (typeof img.decode === "function") {
          img.decode().then(finish, finish);
        } else {
          finish();
        }
      }, { once: true });
      img.addEventListener("error", finish, { once: true });
    });
  }

  function getRequiredImagesForP(p) {
    // Always ensure Scene 1 images are ready
    var list = [els.s1Scene, els.s1Mid, els.s1Near];
    if (p >= 0.2 && p < 0.55) {
      list.push(els.s2Scene, els.s2Mid, els.s2Near, els.t12Reeds);
    }
    if (p >= 0.45 && p < 0.8) {
      list.push(els.s3Scene, els.s3Mid, els.s3Near);
    }
    if (p >= 0.7) {
      list.push(
        els.s4Scene,
        els.s4Mid,
        els.s4Near,
        els.doorLeft.querySelector("img"),
        els.doorRight.querySelector("img")
      );
    }
    return list;
  }

  function hideLoader() {
    if (els.loader) {
      els.loader.classList.add("is-hidden");
    }
  }

  function init() {
    // Initial synchronous render at INITIAL_P
    if (HAS_EXPLICIT_P) {
      targetP = INITIAL_P;
      displayP = INITIAL_P;
      if (!SCREENSHOT_MODE) {
        ignoreNextScroll = true;
        window.scrollTo(0, Math.round(INITIAL_P * getMaxScroll()));
      }
    } else {
      targetP = readScrollP();
      displayP = targetP;
    }

    render(displayP, 0, 0);

    if (SCREENSHOT_MODE) {
      hideLoader();
    }

    var fontsReady =
      document.fonts && document.fonts.ready
        ? document.fonts.ready.catch(function () {})
        : Promise.resolve();

    var imgsReady = Promise.all(
      getRequiredImagesForP(displayP).map(waitForImage)
    );

    Promise.all([fontsReady, imgsReady]).then(function () {
      hideLoader();
      render(displayP, displayPtrX, displayPtrY);

      if (SCREENSHOT_MODE) {
        // Wait two paint frames so layout and decoded textures are flushed
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(function () {
            render(INITIAL_P, 0, 0);
            document.body.id = "screenshot-ready";
          });
        });
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
