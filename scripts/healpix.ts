/** Interleaves the bits of x (even places) and y (odd places). */
function interleave(x: number, y: number): number {
  let out = 0;
  for (let bit = 0; x >> bit || y >> bit; bit++) out += (((x >> bit) & 1) + 2 * ((y >> bit) & 1)) * 4 ** bit;
  return out;
}

/** HEALPix pixel number, nested ordering, for a direction in radians (Górski et al. 2005). */
export function nestPixel(nside: number, lonRad: number, latRad: number): number {
  const z = Math.sin(latRad);
  const za = Math.abs(z);
  const quarter = (((lonRad / (Math.PI / 2)) % 4) + 4) % 4 % 4; // 0 to 4 around the sky
  let face: number;
  let ix: number;
  let iy: number;
  if (za <= 2 / 3) {
    const a = nside * (0.5 + quarter);
    const b = nside * z * 0.75;
    const jp = Math.floor(a - b);
    const jm = Math.floor(a + b);
    const ifp = Math.floor(jp / nside);
    const ifm = Math.floor(jm / nside);
    face = ifp === ifm ? (ifp % 4) + 4 : ifp < ifm ? ifp % 4 : (ifm % 4) + 8;
    ix = jm % nside;
    iy = nside - (jp % nside) - 1;
  } else {
    const ntt = Math.min(3, Math.floor(quarter));
    const tp = quarter - ntt;
    const tmp = nside * Math.sqrt(3 * (1 - za));
    const jp = Math.min(nside - 1, Math.floor(tp * tmp));
    const jm = Math.min(nside - 1, Math.floor((1 - tp) * tmp));
    face = z >= 0 ? ntt : ntt + 8;
    ix = z >= 0 ? nside - jm - 1 : jp;
    iy = z >= 0 ? nside - jp - 1 : jm;
  }
  return face * nside * nside + interleave(ix, iy);
}
