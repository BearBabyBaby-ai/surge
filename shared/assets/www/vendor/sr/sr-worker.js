/* 圖片清晰放大（Real-ESRGAN，本機用顯示卡算，不上傳）。切成小塊一塊一塊算，算完拼回去。
   收：{bitmap, scale:2|4, type, alpha}；回：{p:完成比例} … {blob} 或 {err} */
importScripts('tf.min.js');
const T = 160, M = 10, N = T + 2 * M; // 每塊 160，四周多算 10 避免接縫
let net = null;
async function load() {
  await tf.setBackend('webgl').catch(() => {}); await tf.ready();
  if (tf.getBackend() !== 'webgl') throw new Error('這台裝置的顯示晶片不能做清晰放大');
  const r = await fetch('sr.bin'); if (!r.ok) throw new Error('讀不到放大用的檔案');
  const u = new Uint16Array(await r.arrayBuffer()), f = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) { const h = u[i], s = h >> 15 ? -1 : 1, e = h >> 10 & 31, m = h & 1023; f[i] = s * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * m / 1024); }
  let o = 0; const t = s => { const n = s.reduce((a, c) => a * c, 1), x = tf.tensor(f.subarray(o, o + n), s); o += n; return x; };
  const L = []; for (let i = 0; i < 34; i++) { const a = i ? 64 : 3, c = i === 33 ? 48 : 64; L.push([t([3, 3, a, c]), t([c]), i < 33 ? t([c]) : null]); }
  const gp = tf.backend().gpgpu;
  // 每層算完就等顯示晶片做完、讓出來，別的畫面才不會卡住
  return async (img, scale) => {
    const x = tf.tidy(() => tf.browser.fromPixels(img).toFloat().div(255).expandDims(0)); let y = x;
    for (const [w, b, p] of L) {
      const z = tf.tidy(() => { const c = tf.add(tf.conv2d(y, w, 1, 'same'), b); return p ? tf.prelu(c, p) : c; });
      if (y !== x) y.dispose(); y = z; await gp.createAndWaitForFence(); await new Promise(r => setTimeout(r, 0));
    }
    const out = tf.tidy(() => {
      let v = y.reshape([N, N, 3, 4, 4]).transpose([0, 3, 1, 4, 2]).reshape([1, N * 4, N * 4, 3]);
      v = tf.add(v, tf.image.resizeNearestNeighbor(x, [N * 4, N * 4]));
      if (scale === 2) v = tf.avgPool(v, 2, 2, 'valid');
      return tf.clipByValue(v, 0, 1).squeeze().slice([M * scale, M * scale, 0], [T * scale, T * scale, 3]);
    });
    x.dispose(); y.dispose(); return out;
  };
}
onmessage = async e => {
  const { bitmap: bm, scale: s, type, alpha } = e.data;
  try {
    net = net || await load();
    const W = bm.width, H = bm.height, src = new OffscreenCanvas(W + 2 * M, H + 2 * M), x = src.getContext('2d', { willReadFrequently: true });
    if (alpha) { for (const b of [24, 8, 3]) { x.filter = 'blur(' + b + 'px)'; for (let i = 0; i < 4; i++) x.drawImage(bm, M, M); } x.filter = 'none'; } // 透明邊緣先補顏色，才不會有黑邊
    else { x.drawImage(bm, 0, 0, W, 1, M, 0, W, M); x.drawImage(bm, 0, H - 1, W, 1, M, H + M, W, M); x.drawImage(bm, 0, 0, 1, H, 0, M, M, H); x.drawImage(bm, W - 1, 0, 1, H, W + M, M, M, H); }
    x.drawImage(bm, M, M);
    const out = new OffscreenCanvas(W * s, H * s), g = out.getContext('2d'); if (!g) throw new Error('記憶體不夠');
    const nx = Math.ceil(W / T), ny = Math.ceil(H / T); let n = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const d = x.getImageData(i * T, j * T, N, N), p = d.data; for (let k = 3; k < p.length; k += 4) p[k] = 255;
      const t = await net(d, s), px = await tf.browser.toPixels(t); t.dispose();
      g.putImageData(new ImageData(px, T * s, T * s), i * T * s, j * T * s);
      postMessage({ p: ++n / (nx * ny) });
    }
    if (alpha) { g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(bm, 0, 0, W * s, H * s); }
    bm.close();
    postMessage({ blob: await out.convertToBlob({ type, quality: .95 }) });
  } catch (er) { postMessage({ err: String(er && er.message || er) }); }
};
