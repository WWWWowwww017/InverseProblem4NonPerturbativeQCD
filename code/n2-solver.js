/* Real-time IEEE 754 float64 solver for the axial-vector three-particle N+2
 * finite-element Tikhonov inverse problem (arXiv:2610.40111).
 *
 * Uses exact H1 tridiagonal Cholesky factorization, composite 48-point
 * Gauss-Legendre quadrature on q^2 in [-300, -6] GeV^2, and Householder-QR +
 * one-sided Jacobi thin SVD to evaluate the Schur complement and boundary-
 * constrained normal equations without catastrophic cancellation across
 * alpha in [1e-19, 1e-12].
 */
(function (root) {
  "use strict";

  const PI = Math.PI;
  const PARAMETER_KEYS = ["m_pi", "m_rho", "Gamma_rho", "M_a1", "Gamma_a1", "alpha", "Lambda"];

  const ALPHA_STAR = 3.740370153984301e-16;
  const LEVELS = {
    m_pi: [0.12, 0.13, 0.135, 0.14, 0.145, 0.15, 0.16],
    m_rho: [0.76, 0.765, 0.77, 0.775, 0.78, 0.785, 0.79],
    Gamma_rho: [0.134, 0.141, 0.145, 0.149, 0.153, 0.157, 0.164],
    M_a1: [1.1, 1.15, 1.18, 1.202, 1.23, 1.27, 1.32],
    Gamma_a1: [0.3, 0.35, 0.38, 0.422, 0.46, 0.5, 0.56],
    alpha: [
      ALPHA_STAR * 1e-3,
      ALPHA_STAR * 1e-2,
      ALPHA_STAR * 1e-1,
      ALPHA_STAR,
      ALPHA_STAR * 1e1,
      ALPHA_STAR * 1e2,
      ALPHA_STAR * 1e3,
    ],
    Lambda: [4.5, 5.0, 5.5, 6.0, 7.0, 8.0, 10.0],
  };

  const BASELINE = {
    m_pi: 0.14,
    m_rho: 0.775,
    Gamma_rho: 0.149,
    M_a1: 1.202,
    Gamma_a1: 0.422,
    alpha: ALPHA_STAR,
    Lambda: 6.0,
  };

  const BASELINE_INDICES = {
    m_pi: 3,
    m_rho: 3,
    Gamma_rho: 3,
    M_a1: 3,
    Gamma_a1: 3,
    alpha: 3,
    Lambda: 3,
  };

  const FIXED = {
    sigma0: -400.0,
    q2_min: -300.0,
    q2_max: -6.0,
    moment_n: 0,
    mu: 2.0,
    mu2: 4.0,
    alpha_s: 0.299,
    hx: 0.01,
    hy: 0.01,
  };

  // 12-point Gauss-Legendre nodes and weights on [-1, 1]
  const GL12_X = [
    -0.9815606342467192, -0.9041172563704748, -0.7699026741943047,
    -0.5873179542866175, -0.3678314989981802, -0.1252334085114689,
    0.1252334085114689, 0.3678314989981802, 0.5873179542866175,
    0.7699026741943047, 0.9041172563704748, 0.9815606342467192,
  ];
  const GL12_W = [
    0.04717533638651202, 0.10693932599531888, 0.1600783285433461,
    0.20316742672306565, 0.23349253653835464, 0.2491470458134027,
    0.2491470458134027, 0.23349253653835464, 0.20316742672306565,
    0.1600783285433461, 0.10693932599531888, 0.04717533638651202,
  ];
  const GL_BREAKS = [-300.0, -100.0, -36.0, -14.0, -6.0];

  const Y_NODES = [];
  const Y_SQRT_W = [];
  for (let p = 0; p < GL_BREAKS.length - 1; p += 1) {
    const a = GL_BREAKS[p];
    const b = GL_BREAKS[p + 1];
    const mid = 0.5 * (a + b);
    const half = 0.5 * (b - a);
    for (let k = 0; k < GL12_X.length; k += 1) {
      Y_NODES.push(mid + half * GL12_X[k]);
      Y_SQRT_W.push(Math.sqrt(half * GL12_W[k]));
    }
  }
  const M_QUAD = Y_NODES.length; // 48

  // OPE constants (moment_n = 0, mu = 2 GeV, alpha_s = 0.299)
  const CONDS_GG = 0.07;
  const CONDS_D5 = -1.321e-4;
  const CONDS_4Q = 2.0 * 2.082e-3;
  const CONDS_G2_4Q = (2.0 + 0.74 * 0.74) * 7.42e-3;
  const RHO_PERT = (1.0 / (4.0 * PI * PI)) * (1.0 + FIXED.alpha_s / PI);
  const RHO_D6 = (50.0 / (243.0 * PI * PI)) * CONDS_G2_4Q;
  const C_Y2 = -1.651e-4 + CONDS_GG / (12.0 * PI);
  const C_Y3_CONST = (1.0 / 9.0) * CONDS_D5 - (4.0 / 81.0) * CONDS_4Q - (105.0 / (243.0 * PI * PI)) * CONDS_G2_4Q;

  function piQcd(y) {
    const logTerm = Math.log(-y / FIXED.mu2);
    const invY2 = 1.0 / (y * y);
    const invY3 = invY2 / y;
    return -RHO_PERT * logTerm + C_Y2 * invY2 + (C_Y3_CONST - RHO_D6 * logTerm) * invY3;
  }

  function j3Func(z, Lambda) {
    const z2 = z * z;
    return Math.log(Lambda / (Lambda - z)) / (z2 * z) - 1.0 / (Lambda * z2) - 1.0 / (2.0 * Lambda * Lambda * z);
  }

  function aphi1(yy, x1, x2, sigma0) {
    const dx = x2 - x1;
    return (
      (1.0 / (yy - sigma0)) *
      ((x2 - yy) * Math.log1p(dx / (x1 - yy)) - (x2 - sigma0) * Math.log1p(dx / (x1 - sigma0)))
    );
  }

  function aphin(yy, x1, x2, sigma0) {
    const dx = x2 - x1;
    return (
      (1.0 / (yy - sigma0)) *
      ((yy - x1) * Math.log1p(dx / (x1 - yy)) + (x1 - sigma0) * Math.log1p(dx / (x1 - sigma0)))
    );
  }

  function tridiagCholesky(n, hx) {
    const dDiag = (8.0 * hx) / 12.0 + 2.0 / hx;
    const dEnd = (4.0 * hx) / 12.0 + 1.0 / hx;
    const off = (2.0 * hx) / 12.0 - 1.0 / hx;
    const ld = new Float64Array(n);
    const le = new Float64Array(n - 1);
    ld[0] = Math.sqrt(dEnd);
    for (let i = 0; i < n - 1; i += 1) {
      const l = off / ld[i];
      le[i] = l;
      const diagNext = i === n - 2 ? dEnd : dDiag;
      ld[i + 1] = Math.sqrt(diagNext - l * l);
    }
    return { ld, le };
  }

  function solveLInPlace(ld, le, vec, offset, n) {
    vec[offset] /= ld[0];
    for (let i = 1; i < n; i += 1) {
      vec[offset + i] = (vec[offset + i] - le[i - 1] * vec[offset + i - 1]) / ld[i];
    }
  }

  function solveLT(ld, le, rhs) {
    const n = ld.length;
    const out = new Float64Array(n);
    out[n - 1] = rhs[n - 1] / ld[n - 1];
    for (let i = n - 2; i >= 0; i -= 1) {
      out[i] = (rhs[i] - le[i] * out[i + 1]) / ld[i];
    }
    return out;
  }

  // Thin Householder QR of column-major A (n x m, n >= m)
  // Returns { Q1 (n x m col-major), R (m x m col-major) }
  function thinHouseholderQR(A, n, m) {
    const M = new Float64Array(A); // working copy (n x m col-major)
    const R = new Float64Array(m * m);
    const betas = new Float64Array(m);
    const vStore = new Array(m);

    for (let j = 0; j < m; j += 1) {
      const colOff = j * n;
      let norm2 = 0.0;
      for (let i = j; i < n; i += 1) {
        const val = M[colOff + i];
        norm2 += val * val;
      }
      const norm = Math.sqrt(norm2);
      const vLen = n - j;
      const v = new Float64Array(vLen);

      if (norm === 0.0) {
        betas[j] = 0.0;
        vStore[j] = v;
        continue;
      }

      const x0 = M[colOff + j];
      const sign = x0 >= 0.0 ? 1.0 : -1.0;
      const rjj = -sign * norm;
      R[j * m + j] = rjj;

      v[0] = x0 - rjj;
      let vNorm2 = v[0] * v[0];
      for (let i = 1; i < vLen; i += 1) {
        const val = M[colOff + j + i];
        v[i] = val;
        vNorm2 += val * val;
      }
      const beta = 2.0 / vNorm2;
      betas[j] = beta;
      vStore[j] = v;

      // Apply reflector to remaining columns k = j+1 .. m-1
      for (let k = j + 1; k < m; k += 1) {
        const kOff = k * n;
        let dot = 0.0;
        for (let i = 0; i < vLen; i += 1) {
          dot += v[i] * M[kOff + j + i];
        }
        const scale = beta * dot;
        for (let i = 0; i < vLen; i += 1) {
          M[kOff + j + i] -= scale * v[i];
        }
        R[k * m + j] = M[kOff + j];
      }
      // Copy upper triangle of column j (rows 0..j-1) already written in prior steps
    }

    // Reconstruct thin Q1 (n x m col-major) from Householder reflectors backward
    const Q1 = new Float64Array(n * m);
    for (let k = 0; k < m; k += 1) {
      Q1[k * n + k] = 1.0;
    }
    for (let j = m - 1; j >= 0; j -= 1) {
      const beta = betas[j];
      if (beta === 0.0) continue;
      const v = vStore[j];
      const vLen = v.length;
      for (let k = j; k < m; k += 1) {
        const kOff = k * n;
        let dot = 0.0;
        for (let i = 0; i < vLen; i += 1) {
          dot += v[i] * Q1[kOff + j + i];
        }
        const scale = beta * dot;
        for (let i = 0; i < vLen; i += 1) {
          Q1[kOff + j + i] -= scale * v[i];
        }
      }
    }
    return { Q1, R };
  }

  // One-sided Jacobi SVD on square column-major R (m x m): R = Vtilde * diag(s) * U^T
  function jacobiSVD(R, m) {
    const W = new Float64Array(R);
    const U = new Float64Array(m * m);
    for (let i = 0; i < m; i += 1) U[i * m + i] = 1.0;

    const maxSweeps = 30;
    const tol = 1e-15;
    for (let sweep = 0; sweep < maxSweeps; sweep += 1) {
      let converged = true;
      for (let p = 0; p < m - 1; p += 1) {
        const pOff = p * m;
        for (let q = p + 1; q < m; q += 1) {
          const qOff = q * m;
          let a = 0.0;
          let b = 0.0;
          let c = 0.0;
          for (let i = 0; i < m; i += 1) {
            const wp = W[pOff + i];
            const wq = W[qOff + i];
            a += wp * wp;
            b += wq * wq;
            c += wp * wq;
          }
          if (a === 0.0 || b === 0.0) continue;
          const denom = Math.sqrt(a * b);
          if (Math.abs(c) <= tol * denom) continue;
          converged = false;

          const zeta = (b - a) / (2.0 * c);
          const t =
            zeta === 0.0
              ? 1.0
              : (zeta > 0.0 ? 1.0 : -1.0) / (Math.abs(zeta) + Math.sqrt(1.0 + zeta * zeta));
          const cs = 1.0 / Math.sqrt(1.0 + t * t);
          const sn = cs * t;

          for (let i = 0; i < m; i += 1) {
            const wp = W[pOff + i];
            const wq = W[qOff + i];
            W[pOff + i] = cs * wp - sn * wq;
            W[qOff + i] = sn * wp + cs * wq;

            const up = U[pOff + i];
            const uq = U[qOff + i];
            U[pOff + i] = cs * up - sn * uq;
            U[qOff + i] = sn * up + cs * uq;
          }
        }
      }
      if (converged) break;
    }

    const norms = new Float64Array(m);
    const order = new Array(m);
    for (let k = 0; k < m; k += 1) {
      const kOff = k * m;
      let sum2 = 0.0;
      for (let i = 0; i < m; i += 1) {
        const val = W[kOff + i];
        sum2 += val * val;
      }
      norms[k] = Math.sqrt(sum2);
      order[k] = k;
    }
    order.sort((i, j) => norms[j] - norms[i]);

    const sMax = norms[order[0]] || 1.0;
    const cutoff = 1e-15 * sMax;
    let r = 0;
    while (r < m && norms[order[r]] > cutoff) r += 1;

    const s = new Float64Array(r);
    const Vtilde = new Float64Array(m * r);
    const Ur = new Float64Array(m * r);
    for (let k = 0; k < r; k += 1) {
      const src = order[k];
      const sk = norms[src];
      s[k] = sk;
      const srcOff = src * m;
      const dstOff = k * m;
      const invS = 1.0 / sk;
      for (let i = 0; i < m; i += 1) {
        Vtilde[dstOff + i] = W[srcOff + i] * invS;
        Ur[dstOff + i] = U[srcOff + i];
      }
    }
    return { Vtilde, Ur, s, r };
  }

  function projectOut(U, m, r, vec) {
    // Returns { coeffs (r), perp (m) } with two-pass MGS orthogonality
    const coeffs = new Float64Array(r);
    const perp = new Float64Array(vec);
    for (let pass = 0; pass < 2; pass += 1) {
      for (let k = 0; k < r; k += 1) {
        const kOff = k * m;
        let dot = 0.0;
        for (let i = 0; i < m; i += 1) dot += U[kOff + i] * perp[i];
        coeffs[k] += dot;
        for (let i = 0; i < m; i += 1) perp[i] -= dot * U[kOff + i];
      }
    }
    return { coeffs, perp };
  }

  // Exact rho_pi phase-space integral matching generate_particle_spectra.m (500-pt trapz)
  function rhoPhaseSpace(s, mRho, gammaRho, mPi) {
    const lower = 4.0 * mPi * mPi;
    const sqrtS = Math.sqrt(s);
    const upper = (sqrtS - mPi) * (sqrtS - mPi);
    if (upper <= lower) return 0.0;

    const nPts = 500;
    const ds = (upper - lower) / (nPts - 1);
    const mPi2 = mPi * mPi;
    const mPi4 = mPi2 * mPi2;
    const mRho2 = mRho * mRho;
    const mG = mRho * gammaRho;
    const mG2 = mG * mG;
    const prefactor = mG / (16.0 * PI * PI * s);

    let sum = 0.0;
    for (let i = 0; i < nPts; i += 1) {
      const s1 = lower + i * ds;
      const lam = s * s + s1 * s1 + mPi4 - 2.0 * s * s1 - 2.0 * s1 * mPi2 - 2.0 * s * mPi2;
      let val = 0.0;
      if (lam > 0.0) {
        const thr = Math.sqrt(s1) + mPi;
        if (s > thr * thr) {
          const diff = s1 - mRho2;
          val = (prefactor * Math.sqrt(lam)) / (diff * diff + mG2);
        }
      }
      sum += i === 0 || i === nPts - 1 ? 0.5 * val : val;
    }
    return sum * ds;
  }

  function solve2x2(a00, a01, a10, a11, b0, b1) {
    const det = a00 * a11 - a01 * a10;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-300) {
      throw new Error("Singular 2x2 system in N+2 solver");
    }
    return [(a11 * b0 - a01 * b1) / det, (a00 * b1 - a10 * b0) / det];
  }

  const ctxCache = new Map();
  const rhoCache = new Map();
  const solutionCache = new Map();

  function buildContext(mPi, Lambda) {
    const key = `${mPi.toFixed(6)}|${Lambda.toFixed(4)}`;
    if (ctxCache.has(key)) return ctxCache.get(key);

    const hx = FIXED.hx;
    const sigma0 = FIXED.sigma0;
    const tMin = (3.0 * mPi) * (3.0 * mPi);
    const n = Math.floor((Lambda - tMin) / hx + 1e-9) + 1;
    const x = new Float64Array(n);
    for (let i = 0; i < n; i += 1) x[i] = tMin + i * hx;

    const wx = new Float64Array(n);
    wx[0] = 0.5 * hx;
    wx[n - 1] = 0.5 * hx;
    for (let i = 1; i < n - 1; i += 1) wx[i] = hx;

    const rhoOpe = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      const xi = x[i];
      rhoOpe[i] = RHO_PERT + RHO_D6 / (xi * xi * xi);
    }

    const { ld, le } = tridiagCholesky(n, hx);

    // Build BT = L^{-1} F^T (n x M_QUAD, col-major)
    const invHx = 1.0 / hx;
    const BT = new Float64Array(n * M_QUAD);
    for (let q = 0; q < M_QUAD; q += 1) {
      const yy = Y_NODES[q];
      const sw = Y_SQRT_W[q] * invHx;
      const qOff = q * n;
      BT[qOff] = sw * aphi1(yy, x[0], x[1], sigma0);
      for (let j = 1; j < n - 1; j += 1) {
        BT[qOff + j] = sw * (aphin(yy, x[j - 1], x[j], sigma0) + aphi1(yy, x[j], x[j + 1], sigma0));
      }
      BT[qOff + n - 1] = sw * aphin(yy, x[n - 2], x[n - 1], sigma0);
      solveLInPlace(ld, le, BT, qOff, n);
    }

    const { Q1, R } = thinHouseholderQR(BT, n, M_QUAD);
    const { Vtilde, Ur, s, r } = jacobiSVD(R, M_QUAD);

    // V = Q1 * Vtilde (n x r, col-major)
    const V = new Float64Array(n * r);
    for (let k = 0; k < r; k += 1) {
      const vOff = k * n;
      const tOff = k * M_QUAD;
      for (let p = 0; p < M_QUAD; p += 1) {
        const coeff = Vtilde[tOff + p];
        if (coeff === 0.0) continue;
        const qOff = p * n;
        for (let i = 0; i < n; i += 1) {
          V[vOff + i] += coeff * Q1[qOff + i];
        }
      }
    }

    // Weighted g_delta and phi0 on GL nodes
    const piS0 = piQcd(sigma0);
    const j3S0 = j3Func(sigma0, Lambda);
    const mPi2 = mPi * mPi;
    const gW = new Float64Array(M_QUAD);
    const phi0W = new Float64Array(M_QUAD);
    for (let q = 0; q < M_QUAD; q += 1) {
      const yy = Y_NODES[q];
      const sw = Y_SQRT_W[q];
      const gVal =
        (piQcd(yy) -
          piS0 +
          RHO_PERT * Math.log((Lambda - yy) / (Lambda - sigma0)) -
          RHO_D6 * (j3Func(yy, Lambda) - j3S0)) /
        (yy - sigma0);
      gW[q] = sw * gVal;
      phi0W[q] = sw / ((mPi2 - sigma0) * (mPi2 - yy));
    }

    const gProj = projectOut(Ur, M_QUAD, r, gW);
    const p0Proj = projectOut(Ur, M_QUAD, r, phi0W);

    // Boundary vectors Y_e = L^{-1} [e1, en] projected onto V and V^perp
    const yE0 = new Float64Array(n);
    yE0[0] = 1.0;
    solveLInPlace(ld, le, yE0, 0, n);
    const yE1 = new Float64Array(n);
    yE1[n - 1] = 1.0;
    solveLInPlace(ld, le, yE1, 0, n);

    const e0Proj = projectOut(V, n, r, yE0);
    const e1Proj = projectOut(V, n, r, yE1);

    // Precompute Cauchy matrix entries 1/(x_j - y_q) * (wx_j / (x_j - sigma0)) for fast phi1
    const cauchyW = new Float64Array(M_QUAD * n); // row-major (q * n + j)
    for (let q = 0; q < M_QUAD; q += 1) {
      const yy = Y_NODES[q];
      const sw = Y_SQRT_W[q];
      const rowOff = q * n;
      for (let j = 0; j < n; j += 1) {
        cauchyW[rowOff + j] = (sw * wx[j]) / ((x[j] - sigma0) * (x[j] - yy));
      }
    }

    const ctx = {
      n,
      x,
      xArr: Array.from(x),
      rhoOpe,
      rhoOpeArr: Array.from(rhoOpe),
      ld,
      le,
      V,
      Ur,
      s,
      r,
      gU: gProj.coeffs,
      gPerp: gProj.perp,
      p0U: p0Proj.coeffs,
      p0Perp: p0Proj.perp,
      cE0: e0Proj.coeffs,
      yE0Perp: e0Proj.perp,
      cE1: e1Proj.coeffs,
      yE1Perp: e1Proj.perp,
      cauchyW,
    };
    ctxCache.set(key, ctx);
    return ctx;
  }

  function getRhoKernel(ctx, mPi, mRho, gammaRho, Lambda) {
    const key = `${mPi.toFixed(6)}|${mRho.toFixed(6)}|${gammaRho.toFixed(6)}|${Lambda.toFixed(4)}`;
    if (rhoCache.has(key)) return rhoCache.get(key);
    const n = ctx.n;
    const x = ctx.x;
    const rhoK = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      rhoK[i] = rhoPhaseSpace(x[i], mRho, gammaRho, mPi);
    }
    rhoCache.set(key, rhoK);
    return rhoK;
  }

  function solveParameters(params, indices) {
    const mPi = Number(params.m_pi);
    const mRho = Number(params.m_rho);
    const gammaRho = Number(params.Gamma_rho);
    const Ma1 = Number(params.M_a1);
    const GammaA1 = Number(params.Gamma_a1);
    const alpha = Number(params.alpha);
    const Lambda = Number(params.Lambda);

    const cacheKey = indices
      ? PARAMETER_KEYS.map((k) => `${k}=${indices[k]}`).join("|")
      : `${mPi}|${mRho}|${gammaRho}|${Ma1}|${GammaA1}|${alpha}|${Lambda}`;
    if (solutionCache.has(cacheKey)) return solutionCache.get(cacheKey);

    const ctx = buildContext(mPi, Lambda);
    const n = ctx.n;
    const r = ctx.r;
    const x = ctx.x;
    const s = ctx.s;

    const rhoK = getRhoKernel(ctx, mPi, mRho, gammaRho, Lambda);
    const rhoM = rhoPhaseSpace(Ma1 * Ma1, mRho, gammaRho, mPi);
    const bw = new Float64Array(n);
    const Ma1_2 = Ma1 * Ma1;
    const invPi = 1.0 / PI;
    for (let i = 0; i < n; i += 1) {
      const gs = rhoM > 0.0 ? GammaA1 * (rhoK[i] / rhoM) : 0.0;
      const dx = x[i] - Ma1_2;
      const mg = Ma1 * gs;
      const denom = dx * dx + mg * mg;
      bw[i] = denom > 0.0 ? (invPi * mg) / denom : 0.0;
    }

    // Weighted phi1 = sqrt(w) * Phi1(y)
    const phi1W = new Float64Array(M_QUAD);
    const cauchyW = ctx.cauchyW;
    for (let q = 0; q < M_QUAD; q += 1) {
      const rowOff = q * n;
      let sum = 0.0;
      for (let j = 0; j < n; j += 1) {
        sum += cauchyW[rowOff + j] * bw[j];
      }
      phi1W[q] = sum;
    }

    const p1Proj = projectOut(ctx.Ur, M_QUAD, r, phi1W);
    const p0U = ctx.p0U;
    const p1U = p1Proj.coeffs;
    const p0Perp = ctx.p0Perp;
    const p1Perp = p1Proj.perp;
    const gU = ctx.gU;
    const gPerp = ctx.gPerp;

    // Zero-cancellation 2x2 Schur matrix S and RHS columns [g, e1, en]
    let s00 = 0.0;
    let s01 = 0.0;
    let s11 = 0.0;
    let rhsG0 = 0.0;
    let rhsG1 = 0.0;

    for (let q = 0; q < M_QUAD; q += 1) {
      const a0 = p0Perp[q];
      const a1 = p1Perp[q];
      const gq = gPerp[q];
      s00 += a0 * a0;
      s01 += a0 * a1;
      s11 += a1 * a1;
      rhsG0 += a0 * gq;
      rhsG1 += a1 * gq;
    }

    const wSchur = new Float64Array(r);
    const wFilt = new Float64Array(r);
    let acpCinvE0_0 = 0.0;
    let acpCinvE0_1 = 0.0;
    let acpCinvE1_0 = 0.0;
    let acpCinvE1_1 = 0.0;

    for (let k = 0; k < r; k += 1) {
      const sk = s[k];
      const denom = alpha + sk * sk;
      const ws = alpha / denom;
      const wf = sk / denom;
      wSchur[k] = ws;
      wFilt[k] = wf;

      const u0 = p0U[k];
      const u1 = p1U[k];
      s00 += ws * u0 * u0;
      s01 += ws * u0 * u1;
      s11 += ws * u1 * u1;
      rhsG0 += ws * u0 * gU[k];
      rhsG1 += ws * u1 * gU[k];

      acpCinvE0_0 += wf * u0 * ctx.cE0[k];
      acpCinvE0_1 += wf * u1 * ctx.cE0[k];
      acpCinvE1_0 += wf * u0 * ctx.cE1[k];
      acpCinvE1_1 += wf * u1 * ctx.cE1[k];
    }

    const endBw = bw[n - 1];
    const [xp0_0, xp1_0] = solve2x2(s00, s01, s01, s11, rhsG0, rhsG1);
    const [xp0_1, xp1_1] = solve2x2(s00, s01, s01, s11, -acpCinvE0_0, -acpCinvE0_1);
    const [xp0_2, xp1_2] = solve2x2(s00, s01, s01, s11, -acpCinvE1_0, endBw - acpCinvE1_1);

    // Back-substitute continuum columns (e1, en columns scaled by alpha for O(1) conditioning)
    const ltXc0 = new Float64Array(n);
    const ltAlphaXe0 = new Float64Array(ctx.yE0Perp);
    const ltAlphaXe1 = new Float64Array(ctx.yE1Perp);
    const V = ctx.V;

    for (let k = 0; k < r; k += 1) {
      const sk = s[k];
      const u0 = p0U[k];
      const u1 = p1U[k];
      const c0 = wFilt[k] * (gU[k] - u0 * xp0_0 - u1 * xp1_0);
      const ce0 = wSchur[k] * (ctx.cE0[k] - sk * (u0 * xp0_1 + u1 * xp1_1));
      const ce1 = wSchur[k] * (ctx.cE1[k] - sk * (u0 * xp0_2 + u1 * xp1_2));
      const vOff = k * n;
      for (let i = 0; i < n; i += 1) {
        const vi = V[vOff + i];
        ltXc0[i] += c0 * vi;
        ltAlphaXe0[i] += ce0 * vi;
        ltAlphaXe1[i] += ce1 * vi;
      }
    }

    const xc0 = solveLT(ctx.ld, ctx.le, ltXc0);
    const alphaXe0 = solveLT(ctx.ld, ctx.le, ltAlphaXe0);
    const alphaXe1 = solveLT(ctx.ld, ctx.le, ltAlphaXe1);

    const aXp0_1 = alpha * xp0_1;
    const aXp1_1 = alpha * xp1_1;
    const aXp0_2 = alpha * xp0_2;
    const aXp1_2 = alpha * xp1_2;

    const cm00 = alphaXe0[0];
    const cm01 = alphaXe1[0];
    const cm10 = endBw * aXp1_1 + alphaXe0[n - 1];
    const cm11 = endBw * aXp1_2 + alphaXe1[n - 1];
    const bRhs0 = xc0[0];
    const bRhs1 = endBw * xp1_0 + xc0[n - 1] - ctx.rhoOpe[n - 1];

    const [bt0, bt1] = solve2x2(cm00, cm01, cm10, cm11, bRhs0, bRhs1);

    const pi0 = xp0_0 - aXp0_1 * bt0 - aXp0_2 * bt1;
    const pi1 = xp1_0 - aXp1_1 * bt0 - aXp1_2 * bt1;

    const continuum = new Array(n);
    const resonance = new Array(n);
    const total = new Array(n);
    const rhoPiArr = new Array(n);
    const bwArr = new Array(n);
    for (let i = 0; i < n; i += 1) {
      const cVal = xc0[i] - alphaXe0[i] * bt0 - alphaXe1[i] * bt1;
      const rVal = pi1 * bw[i];
      const tVal = cVal + rVal;
      if (!Number.isFinite(tVal)) throw new Error("Non-finite N+2 spectrum solution");
      continuum[i] = cVal;
      resonance[i] = rVal;
      total[i] = tVal;
      rhoPiArr[i] = rhoK[i];
      bwArr[i] = bw[i];
    }

    const fPiMeV = Math.sqrt(Math.max(pi0, 0.0)) * 1000.0;
    const fA1MeV = Math.sqrt(Math.max(pi1, 0.0)) * 1000.0;

    const dataset = {
      dataset_id: `live_${cacheKey}`,
      channel: "pi-rho-a1",
      combination_key: cacheKey,
      parameter_state: indices ? Object.assign({}, indices) : null,
      parameter_values: {
        m_pi: mPi,
        m_rho: mRho,
        Gamma_rho: gammaRho,
        M_a1: Ma1,
        Gamma_a1: GammaA1,
        alpha,
        Lambda,
      },
      grid: { s: ctx.xArr, unit: "GeV^2" },
      spectrum: {
        total,
        continuum,
        resonance,
        perturbative_reference: ctx.rhoOpeArr,
        rho_pi_kernel: rhoPiArr,
        a1_lineshape: bwArr,
        unit: "dimensionless",
      },
      pion_pole: {
        mass_GeV: mPi,
        mass_squared_GeV2: mPi * mPi,
        residue_f_pi_MeV: fPiMeV,
        signed_residue_GeV2: pi0,
      },
      a1: {
        mass_GeV: Ma1,
        width_GeV: GammaA1,
        residue_f_a1_MeV: fA1MeV,
        signed_residue_GeV2: pi1,
      },
      diagnostics: {
        alpha,
        f_pi_MeV: fPiMeV,
        f_a1_MeV: fA1MeV,
        boundary_total_minus_ope: total[n - 1] - ctx.rhoOpe[n - 1],
        continuum_first: continuum[0],
        continuum_last: continuum[n - 1],
        resonance_last: resonance[n - 1],
        grid_points: n,
        svd_rank: r,
      },
    };

    if (solutionCache.size > 256) {
      const oldestKey = solutionCache.keys().next().value;
      solutionCache.delete(oldestKey);
    }
    solutionCache.set(cacheKey, dataset);
    return dataset;
  }

  function solveByIndices(indexObj) {
    const params = {};
    const cleanIdx = {};
    for (let i = 0; i < PARAMETER_KEYS.length; i += 1) {
      const k = PARAMETER_KEYS[i];
      const levels = LEVELS[k];
      const idx = Math.max(0, Math.min(levels.length - 1, Number(indexObj[k] ?? BASELINE_INDICES[k])));
      cleanIdx[k] = idx;
      params[k] = levels[idx];
    }
    return solveParameters(params, cleanIdx);
  }

  const scans = {};
  for (let i = 0; i < PARAMETER_KEYS.length; i += 1) {
    const k = PARAMETER_KEYS[i];
    scans[k] = {
      parameter: k,
      values: LEVELS[k].slice(),
      count: LEVELS[k].length,
    };
  }

  const api = {
    schema_version: "4.0.0-realtime-7level",
    parameter_keys: PARAMETER_KEYS.slice(),
    levels: LEVELS,
    scans,
    baseline_parameters: Object.assign({}, BASELINE),
    baseline_indices: Object.assign({}, BASELINE_INDICES),
    fixed_parameters: Object.assign({}, FIXED),
    method: {
      name: "Application N+2 finite-element Tikhonov inverse problem",
      quasi_optimal_alpha: ALPHA_STAR,
      interaction: {
        mode: "realtime-full-cartesian",
        levels_per_parameter: 7,
        combination_count: Math.pow(7, 7),
      },
    },
    solveParameters,
    solveByIndices,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.QCD_N2_SOLVER = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
