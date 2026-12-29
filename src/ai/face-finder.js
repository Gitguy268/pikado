/**
 * Finds faces in an image, on this computer.
 *
 * YuNet (MIT, 0.2 MB, src/vendor/yunet/) runs in ONNX Runtime's WebAssembly build
 * (MIT). Both load on first use, so nobody pays for them until they press Find
 * Face. The image goes nowhere: only the runtime and the model are fetched, and
 * both are served with the app.
 */
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import modelUrl from '../vendor/yunet/face_detection_yunet_2023mar.onnx?url';

/** Side of the square the model takes. */
const SIZE = 640;
const MIN_SCORE = 0.6;

let loading = null;

/** The model as a function from pixels to raw outputs. A failed load is retried next time. */
function loadModel() {
  loading ??= (async () => {
    const ort = await import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = { wasm: wasmUrl };
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(modelUrl, { executionProviders: ['wasm'] });
    return (input) => session.run({ input: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) });
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

/**
 * Raw model outputs to faces, in model pixels. The arithmetic is OpenCV's
 * FaceDetectorYN: one prior per cell, offsets in cells, sizes as exponents.
 */
function decode(out) {
  const faces = [];
  for (const stride of [8, 16, 32]) {
    const cols = SIZE / stride;
    const cls = out[`cls_${stride}`].data;
    const obj = out[`obj_${stride}`].data;
    const box = out[`bbox_${stride}`].data;
    const kps = out[`kps_${stride}`].data;
    for (let i = 0; i < cols * cols; i++) {
      const score = Math.sqrt(Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i])));
      if (score < MIN_SCORE) continue;
      const col = i % cols;
      const row = (i - col) / cols;
      const width = Math.exp(box[i * 4 + 2]) * stride;
      const height = Math.exp(box[i * 4 + 3]) * stride;
      faces.push({
        x: (col + box[i * 4]) * stride - width / 2,
        y: (row + box[i * 4 + 1]) * stride - height / 2,
        width,
        height,
        score,
        // Eye, eye, nose, mouth corner, mouth corner; the image's left first.
        landmarks: [0, 1, 2, 3, 4].map((k) => ({
          x: (col + kps[i * 10 + k * 2]) * stride,
          y: (row + kps[i * 10 + k * 2 + 1]) * stride,
        })),
      });
    }
  }
  return dedupe(faces);
}

/** Keep the surest of every group of boxes that cover the same face. */
function dedupe(faces) {
  const kept = [];
  for (const f of faces.sort((a, b) => b.score - a.score)) {
    const same = kept.some((k) => {
      const w = Math.min(f.x + f.width, k.x + k.width) - Math.max(f.x, k.x);
      const h = Math.min(f.y + f.height, k.y + k.height) - Math.max(f.y, k.y);
      if (w <= 0 || h <= 0) return false;
      const a = f.width * f.height;
      const b = k.width * k.height;
      return (w * h) / (a + b - w * h) > 0.3 || (w * h) / Math.min(a, b) > 0.6;
    });
    if (!same) kept.push(f);
  }
  return kept;
}

/** Evenly spaced starts of tiles that cover `length` with at least a quarter overlap. */
function starts(length, tile) {
  if (length <= tile) return [0];
  const n = Math.ceil((length - tile) / (tile * 0.75));
  return Array.from({ length: n + 1 }, (_, i) => Math.round((i * (length - tile)) / n));
}

/**
 * Every face in a canvas or image, largest first, in its own pixels.
 *
 * The model sees 640 px, so a large photo is also searched in overlapping
 * tiles; otherwise the small faces in a group photo are missed.
 */
export async function findFaces(image) {
  const run = await loadModel();
  const { width, height } = image;
  const longest = Math.max(width, height);
  const areas = [{ x: 0, y: 0, size: longest }];
  if (longest > 1280) {
    // shortcut: at most about 16 tiles, so faces under 1% of a very large photo are missed; use more tiles if that matters.
    const size = Math.max(1280, Math.ceil(longest / 3));
    for (const y of starts(height, size)) for (const x of starts(width, size)) areas.push({ x, y, size });
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  const found = [];
  for (const [n, area] of areas.entries()) {
    const scale = Math.min(1, SIZE / area.size);
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.drawImage(image, -area.x * scale, -area.y * scale, width * scale, height * scale);
    const { data } = ctx.getImageData(0, 0, SIZE, SIZE);
    const input = new Float32Array(3 * SIZE * SIZE); // blue, green, red planes, 0-255
    for (let p = 0; p < SIZE * SIZE; p++) {
      for (let c = 0; c < 3; c++) input[c * SIZE * SIZE + p] = data[p * 4 + 2 - c];
    }
    for (const f of decode(await run(input))) {
      const face = {
        x: f.x / scale + area.x,
        y: f.y / scale + area.y,
        width: f.width / scale,
        height: f.height / scale,
        score: f.score,
        landmarks: f.landmarks.map((l) => ({ x: l.x / scale + area.x, y: l.y / scale + area.y })),
      };
      // A face cut by a tile edge is seen whole in the next tile or in the full image.
      const cut = n > 0 && (
        (area.x > 0 && face.x < area.x + 2)
        || (area.y > 0 && face.y < area.y + 2)
        || (area.x + area.size < width && face.x + face.width > area.x + area.size - 2)
        || (area.y + area.size < height && face.y + face.height > area.y + area.size - 2));
      if (!cut) found.push(face);
    }
  }
  return dedupe(found).sort((a, b) => b.width * b.height - a.width * a.height);
}
