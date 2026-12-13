// ============================================================================
// 1. Base64 Tensor Unpackers (IEEE-754 Bit-Exact with Python v6_portable.py)
// ============================================================================

function decodeBase64Bytes(b64) {
  if (!b64) return new Uint8Array(0);
  if (typeof Buffer !== "undefined") {
    const buf = Buffer.from(b64, "base64");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function tensorBytes(encoded, width) {
  const bytes = decodeBase64Bytes(encoded);
  if (bytes.byteLength % width !== 0) throw new Error("Truncated ModelTrace tensor.");
  return bytes;
}

function unpackF64(val) {
  if (val && typeof val === "object" && typeof val.f32 === "string") {
    const bytes = tensorBytes(val.f32, 4);
    const n = bytes.byteLength >>> 2;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const out = new Float64Array(n);
    for (let i = 0; i < n; i += 1) out[i] = view.getFloat32(i * 4, true);
    return out;
  }
  const bytes = tensorBytes(val, 8);
  const n = bytes.byteLength >>> 3;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 1) out[i] = view.getFloat64(i * 8, true);
  return out;
}

function unpackI32(b64) {
  const bytes = tensorBytes(b64, 4);
  const n = bytes.byteLength >>> 2;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Int32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = view.getInt32(i * 4, true);
  return out;
}

function unpackEvents(pair) {
  const indices = unpackI32(pair.wi);
  const weights = unpackF64(pair.wv);
  if (indices.length !== weights.length || !weights.every(Number.isFinite))
    throw new Error("Invalid ModelTrace event weights.");
  const events = new Map();
  for (let i = 0; i < indices.length; i += 1) events.set(indices[i], weights[i]);
  return events;
}

function unpackMatI16(obj) {
  const rows = Number(obj.shape[0]);
  const cols = Number(obj.shape[1]);
  const width = Number(obj.bits || 16) === 8 ? 1 : 2;
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(cols) || rows < 0 || cols < 0 ||
      rows * cols * width > (obj.data?.length ?? 0)) throw new Error("Invalid matrix dimensions.");
  const data = new Float64Array(rows * cols);
  if (rows === 0 || cols === 0) return { rows, cols, data };
  const sBytes = decodeBase64Bytes(obj.scales);
  const sView = new DataView(sBytes.buffer, sBytes.byteOffset, sBytes.byteLength);
  const qBytes = decodeBase64Bytes(obj.data);
  const qView = new DataView(qBytes.buffer, qBytes.byteOffset, qBytes.byteLength);
  const isI8 = width === 1;
  for (let r = 0; r < rows; r += 1) {
    const sc = sView.getFloat32(r * 4, true);
    if (!Number.isFinite(sc)) throw new Error("Invalid ModelTrace matrix scale.");
    const rowOff = r * cols;
    if (isI8) {
      for (let c = 0; c < cols; c += 1) {
        data[rowOff + c] = qView.getInt8(rowOff + c) * sc;
      }
    } else {
      for (let c = 0; c < cols; c += 1) {
        data[rowOff + c] = qView.getInt16((rowOff + c) * 2, true) * sc;
      }
    }
  }
  return { rows, cols, data };
}

const DECODED_BANK_CACHE = new WeakMap();

export function decodePortableBank(portable) {
  const cached = DECODED_BANK_CACHE.get(portable);
  if (cached) return cached;

  const M = Number(portable.M);
  const arB0 = unpackF64(portable.ar_b0);
  const arA0 = unpackF64(portable.ar_a0);
  const splines = {};
  for (const [k, sp] of Object.entries(portable.psi_splines)) {
    splines[Number(k)] = {
      xMax: Number(sp.x_max),
      y: unpackF64(sp.y),
      dy: unpackF64(sp.dy),
    };
  }

  const pvs = portable.pvs.map((pv) => {
    const qShared = pv.Q ? unpackMatI16(pv.Q) : null;
    return {
      mu0: unpackF64(pv.mu0),
      sc: unpackF64(pv.sc),
      uCot: unpackF64(pv.u_cot),
      dampC: Number(pv.damp_c),
      W1: unpackMatI16(pv.W1),
      Q1: qShared || unpackMatI16(pv.Q1),
      b1: unpackF64(pv.b1),
      r1: Number(pv.r1),
      W3: unpackMatI16(pv.W3),
      Q3: qShared || unpackMatI16(pv.Q3),
      b3: unpackF64(pv.b3),
      r3: Number(pv.r3),
    };
  });

  const vmfs = portable.vmfs.map((vm) => {
    const r = Number(vm.r);
    const openEst = {};
    for (const [ok, ov] of Object.entries(vm.open_est)) openEst[ok] = unpackF64(ov);
    return {
      r,
      spline: splines[r],
      mu0: unpackF64(vm.mu0),
      sc: unpackF64(vm.sc),
      PProj: unpackMatI16(vm.P_proj),
      offsetSub: unpackF64(vm.offset_sub),
      MUnitBase: unpackF64(vm.M_unit_base),
      kappaC: unpackF64(vm.kappa_c),
      rhoC: unpackF64(vm.rho_c),
      rhoSib: unpackF64(vm.rho_sib),
      effN: unpackF64(vm.eff_n),
      openEst,
    };
  });

  const kr = portable.kr_mm;
  const krMm = {
    nLm: Number(kr.n_lm),
    bw: Number(kr.bw),
    mu: unpackF64(kr.mu),
    sd: unpackF64(kr.sd),
    PKrr: unpackMatI16(kr.P_krr),
    ZLm: unpackMatI16(kr.Z_lm),
    alphaRbf: unpackF64(kr.alpha_rbf),
    alphaLap: unpackF64(kr.alpha_lap),
    HRbf: unpackMatI16(kr.H_rbf),
    HLap: unpackMatI16(kr.H_lap),
  };

  // Kernel scores index one coefficient per landmark and model, with both
  // kernels sharing the same projected landmarks and normalization features.
  const { nLm, bw, mu, sd, PKrr, ZLm, HRbf, HLap } = krMm;
  if (!Number.isSafeInteger(nLm) || nLm <= 0 || !Number.isFinite(bw) || bw <= 0 ||
      !mu.length || sd.includes(0) || !PKrr.rows || PKrr.cols !== mu.length ||
      ZLm.rows !== nLm || ZLm.cols !== PKrr.rows ||
      [HRbf, HLap].some((matrix) => matrix.rows !== nLm || matrix.cols !== nLm)) {
    throw new Error("Invalid ModelTrace kernel dimensions.");
  }

  const ref = portable.ref_et;
  const refEt = {
    muC: unpackF64(ref.mu_c),
    scC: unpackF64(ref.sc_c),
    muG: unpackF64(ref.mu_g),
    scG: unpackF64(ref.sc_g),
    pairs: ref.pairs.map((pm) => {
      return {
        a: Number(pm.a),
        b: Number(pm.b),
        w1: unpackF64(pm.w1),
        m1: unpackF64(pm.m1),
        wMap: unpackEvents(pm),
        emid: Number(pm.emid),
        w2: unpackF64(pm.w2),
        m2: unpackF64(pm.m2),
        muA: unpackF64(pm.mu_a),
        muB: unpackF64(pm.mu_b),
        var2: unpackF64(pm.var2),
        rel: Number(pm.rel),
      };
    }),
  };

  const sb4 = portable.sref_b4;
  const srefB4 = {
    scalers: sb4.scalers.map((s) => {
      const mu = unpackF64(s.mu);
      const sc = unpackF64(s.sc);
      if (s.rc !== undefined) {
        const rc = Number(s.rc);
        return {
          mu,
          sc,
          uc: rc > 0 ? unpackF64(s.uc) : new Float64Array(0),
          dmps: rc > 0 ? unpackF64(s.dmp) : new Float64Array(0),
          rc,
        };
      }
      const dmpVal = Number(s.dmp);
      return {
        mu,
        sc,
        uc: dmpVal > 0.0 ? unpackF64(s.uc) : new Float64Array(0),
        dmps: dmpVal > 0.0 ? Float64Array.of(dmpVal) : new Float64Array(0),
        rc: dmpVal > 0.0 ? 1 : 0,
      };
    }),
    pairs: sb4.pairs.map((pm) => {
      return {
        a: Number(pm.a),
        b: Number(pm.b),
        ws: pm.ws.map((w) => unpackF64(w)),
        mids: pm.mids.map((m) => unpackF64(m)),
        wMap: unpackEvents(pm),
        emidS: Number(pm.emid_s),
        bias: Number(pm.bias),
        rel: Number(pm.rel),
        vmfMid: Number(pm.vmf_mid || 0.0),
      };
    }),
  };

  const tau1 = Number(portable.tau_1);
  const tau3 = Number(portable.tau_3);
  const tau2 = portable.tau_2 !== undefined ? Number(portable.tau_2) : 0.5 * (tau1 + tau3);

  const decoded = {
    M,
    presentSources: portable.present_sources.slice(),
    hazard: unpackF64(portable.hazard),
    arB0,
    arA0,
    rvCoefs: unpackF64(portable.rv_coefs),
    rvShared: unpackF64(portable.rv_shared),
    pvs,
    vmfs,
    krMm,
    refEt,
    srefB4,
    theta1: unpackF64(portable.theta_1),
    theta3: unpackF64(portable.theta_3),
    tau1,
    tau2,
    tau3,
  };
  // The v6 scorer indexes these channels and coefficients directly. Missing
  // entries otherwise propagate as NaN and can leave the input order as a rank.
  const vectors = [
    [arB0, 355], [arA0, 20], [decoded.hazard, 355],
    [decoded.rvCoefs, M * 355], [decoded.rvShared, 355],
    [decoded.theta1, 13], [decoded.theta3, 13],
    [mu, PKrr.cols], [sd, PKrr.cols],
    [krMm.alphaRbf, nLm * M], [krMm.alphaLap, nLm * M],
  ];
  const pairs = M * (M - 1) / 2;
  for (const pv of pvs) {
    vectors.push([pv.b1, pairs], [pv.b3, pairs], [pv.sc, pv.mu0.length]);
    if (!pv.mu0.length || pv.W1.rows !== pairs || pv.W3.rows !== pairs ||
        pv.Q1.cols !== pv.mu0.length || pv.Q3.cols !== pv.mu0.length ||
        pv.Q1.rows !== pv.W1.cols || pv.Q3.rows !== pv.W3.cols ||
        ![pv.r1, pv.r3, pv.dampC].every(Number.isFinite)) {
      throw new Error("Invalid ModelTrace pairwise parameters.");
    }
  }
  for (const vm of vmfs) {
    // Two-reply estimates interpolate the one- and three-reply vectors.
    for (const key of ["kap1", "ln1", "kh1", "lnh1", "kap3", "ln3", "kh3", "lnh3"]) {
      vectors.push([vm.openEst[key], M]);
    }
    vectors.push([vm.sc, vm.mu0.length], [vm.offsetSub, vm.r], [vm.MUnitBase, M * vm.r],
      [vm.kappaC, M], [vm.rhoC, M], [vm.rhoSib, M], [vm.effN, M]);
  }
  if (pvs.length !== 5 || vmfs.length !== 6 ||
      vmfs.some((vm) => !vm.mu0.length || vm.PProj.rows !== vm.r || vm.PProj.cols !== vm.mu0.length || !vm.spline || !vm.spline.y.length || vm.spline.y.length !== vm.spline.dy.length) ||
      ![tau1, tau2, tau3].every(Number.isFinite) ||
      vectors.some(([values, size]) => values?.length !== size || !values.every(Number.isFinite))) {
    throw new Error("Invalid ModelTrace v6 parameters.");
  }
  DECODED_BANK_CACHE.set(portable, decoded);
  return decoded;
}

// Validate with the same decoder used for scoring, before cache replacement.
export function validateModelTraceBank(bank) {
  if (!bank.models.every((m) => m.counts?.length === 355)) throw new Error("Missing model counts.");
  decodePortableBank(bank.v6_portable);
}
