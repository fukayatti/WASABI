// WASABI Binary IPC & Frontend Controller

const canvasOriginal = document.getElementById('canvas-original');
const canvasProcessed = document.getElementById('canvas-processed');
const ctxOrig = canvasOriginal.getContext('2d');
const ctxProc = canvasProcessed.getContext('2d');

const filterSelect = document.getElementById('filter-select');
const filterParam = document.getElementById('filter-param');
const paramVal = document.getElementById('param-val');
const paramGroup = document.getElementById('param-group');
const paramLabel = document.getElementById('param-label');

const btnGenerate = document.getElementById('btn-generate');
const btnGenerateGradient = document.getElementById('btn-generate-gradient');
const imageUpload = document.getElementById('image-upload');

const statIpc = document.getElementById('stat-ipc');
const statResolution = document.getElementById('stat-resolution');
const statPayload = document.getElementById('stat-payload');

const btnBenchmark = document.getElementById('btn-benchmark');
const benchmarkResults = document.getElementById('benchmark-results');
const benchAvg = document.getElementById('bench-avg');
const benchThroughput = document.getElementById('bench-throughput');

// Global image state
let currentWidth = 0;
let currentHeight = 0;
let originalImageData = null;
let isProcessing = false;

// WASABI Client SDK
const wasabi = {
  /**
   * Invokes a command in the WASI backend.
   * @param {string} funcName Name of the function to invoke.
   * @param {object} args Object containing arguments.
   * @param {Uint8Array} [binaryPayload] Optional trailing raw binary payload.
   * @returns {Promise<{metadata: object, data: Uint8Array}>}
   */
  async call(funcName, args = {}, binaryPayload = null) {
    // 1. Construct the JSON request header
    const header = JSON.stringify({ func: funcName, ...args });
    const headerBytes = new TextEncoder().encode(header);
    const headerLen = headerBytes.length;
    
    // 2. Allocate flat packet: [header_len: u32] [json_header] [binary_payload]
    const packetSize = 4 + headerLen + (binaryPayload ? binaryPayload.length : 0);
    const packet = new Uint8Array(packetSize);
    const view = new DataView(packet.buffer);
    
    view.setUint32(0, headerLen, true);
    packet.set(headerBytes, 4);
    if (binaryPayload) {
      packet.set(binaryPayload, 4 + headerLen);
    }
    
    // 3. Dispatch via custom protocol fetch
    const response = await fetch('/api/run', {
      method: 'POST',
      body: packet
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`WASABI IPC HTTP error: ${errorText}`);
    }
    
    const responseBuf = await response.arrayBuffer();
    
    // 4. Unpack response: [resp_header_len: u32] [json_header] [resp_binary_payload]
    const respView = new DataView(responseBuf);
    const respHeaderLen = respView.getUint32(0, true);
    
    const respHeaderBytes = new Uint8Array(responseBuf, 4, respHeaderLen);
    const respHeader = JSON.parse(new TextDecoder().decode(respHeaderBytes));
    
    if (!respHeader.success) {
      throw new Error(respHeader.error || "Unknown WASI processing error");
    }
    
    const respBinary = new Uint8Array(responseBuf, 4 + respHeaderLen);
    
    return {
      metadata: respHeader,
      data: respBinary
    };
  }
};

// Filter configuration metadata
const filterConfigs = {
  "0": { name: "Greyscale", min: 0, max: 0, default: 0, label: "No parameter" },
  "1": { name: "Brightness", min: -150, max: 150, default: 0, label: "Brightness Shift" },
  "2": { name: "Invert Colors", min: 0, max: 0, default: 0, label: "No parameter" },
  "3": { name: "Threshold (B&W)", min: 0, max: 255, default: 128, label: "Threshold Limit" },
  "4": { name: "Sepia Tone", min: 0, max: 0, default: 0, label: "No parameter" }
};

// Initialize filter UI on selection change
filterSelect.addEventListener('change', () => {
  const config = filterConfigs[filterSelect.value];
  if (config.min === 0 && config.max === 0) {
    paramGroup.classList.add('hidden');
  } else {
    paramGroup.classList.remove('hidden');
    filterParam.min = config.min;
    filterParam.max = config.max;
    filterParam.value = config.default;
    paramVal.textContent = config.default;
    paramLabel.firstChild.textContent = `${config.label}: `;
  }
  triggerProcess();
});

filterParam.addEventListener('input', () => {
  paramVal.textContent = filterParam.value;
  triggerProcess();
});

// Button triggers
btnGenerate.addEventListener('click', () => createDefaultPattern(false));
btnGenerateGradient.addEventListener('click', () => createDefaultPattern(true));

imageUpload.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  
  const reader = new FileReader();
  reader.onload = (event) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 800;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      
      canvasOriginal.width = w;
      canvasOriginal.height = h;
      canvasProcessed.width = w;
      canvasProcessed.height = h;
      
      ctxOrig.drawImage(img, 0, 0, w, h);
      
      currentWidth = w;
      currentHeight = h;
      originalImageData = ctxOrig.getImageData(0, 0, w, h);
      
      updateMetaStats();
      triggerProcess();
    };
    img.src = event.target.result;
  };
  reader.readAsDataURL(file);
});

// Run single IPC processing
async function runIpc() {
  if (!originalImageData) return null;
  
  const width = currentWidth;
  const height = currentHeight;
  const filterType = parseInt(filterSelect.value, 10);
  const param = parseFloat(filterParam.value);
  
  // Pack target image buffer: [width: u32, height: u32, pixels: RGBA]
  const pixelBytes = originalImageData.data;
  const imageBuf = new Uint8Array(8 + pixelBytes.length);
  const view = new DataView(imageBuf.buffer);
  view.setUint32(0, width, true);
  view.setUint32(4, height, true);
  imageBuf.set(pixelBytes, 8);
  
  const startTime = performance.now();
  
  try {
    // Invoke general wasabi client SDK
    const res = await wasabi.call(
      "apply_filter", 
      { filter_type: filterType, param: param }, 
      imageBuf
    );
    
    const endTime = performance.now();
    const duration = endTime - startTime;
    
    // Unpack output buffer: [width: u32, height: u32, pixels: RGBA]
    const outBuf = res.data;
    const outView = new DataView(outBuf.buffer, outBuf.byteOffset, outBuf.byteLength);
    const outWidth = outView.getUint32(0, true);
    const outHeight = outView.getUint32(4, true);
    
    // Extract output pixels (skipping width and height u32 headers)
    const outPixelBytes = new Uint8ClampedArray(outBuf.buffer, outBuf.byteOffset + 8, outBuf.byteLength - 8);
    const outImageData = new ImageData(outPixelBytes, outWidth, outHeight);
    
    return {
      imageData: outImageData,
      duration: duration
    };
  } catch (err) {
    console.error("WASABI IPC failed:", err);
    return null;
  }
}

// Trigger processing, enforcing single concurrent execution
async function triggerProcess() {
  if (isProcessing) return;
  isProcessing = true;
  
  const result = await runIpc();
  if (result) {
    ctxProc.putImageData(result.imageData, 0, 0);
    statIpc.textContent = `${result.duration.toFixed(2)} ms`;
  }
  
  isProcessing = false;
}

// Update static metadata labels
function updateMetaStats() {
  statResolution.textContent = `${currentWidth} x ${currentHeight}`;
  const bytes = 8 + currentWidth * currentHeight * 4;
  statPayload.textContent = `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Draw dynamic test image
function createDefaultPattern(isGradient) {
  const w = 600;
  const h = 600;
  
  canvasOriginal.width = w;
  canvasOriginal.height = h;
  canvasProcessed.width = w;
  canvasProcessed.height = h;
  
  if (isGradient) {
    const grad = ctxOrig.createRadialGradient(w/2, h/2, 50, w/2, h/2, w/2);
    grad.addColorStop(0, '#ec4899');
    grad.addColorStop(0.3, '#8b5cf6');
    grad.addColorStop(0.7, '#06b6d4');
    grad.addColorStop(1, '#0b0c10');
    ctxOrig.fillStyle = grad;
    ctxOrig.fillRect(0, 0, w, h);
  } else {
    ctxOrig.fillStyle = '#11131c';
    ctxOrig.fillRect(0, 0, w, h);
    
    const size = 30;
    for (let x = 0; x < w; x += size) {
      for (let y = 0; y < h; y += size) {
        ctxOrig.fillStyle = `hsl(${(x + y) / 4 % 360}, 75%, 50%)`;
        ctxOrig.beginPath();
        ctxOrig.arc(x + size/2, y + size/2, (size/2) * 0.8, 0, Math.PI * 2);
        ctxOrig.fill();
      }
    }
  }
  
  currentWidth = w;
  currentHeight = h;
  originalImageData = ctxOrig.getImageData(0, 0, w, h);
  
  updateMetaStats();
  triggerProcess();
}

// Benchmark
btnBenchmark.addEventListener('click', async () => {
  if (!originalImageData) return;
  
  btnBenchmark.disabled = true;
  btnBenchmark.textContent = "⚡ Benchmarking...";
  benchmarkResults.classList.add('hidden');
  
  const runs = 100;
  let totalDuration = 0;
  let successCount = 0;
  
  await runIpc();
  
  for (let i = 0; i < runs; i++) {
    const res = await runIpc();
    if (res) {
      totalDuration += res.duration;
      successCount++;
    }
  }
  
  btnBenchmark.disabled = false;
  btnBenchmark.textContent = "🚀 Run Speed Test (100 runs)";
  
  if (successCount > 0) {
    const avg = totalDuration / successCount;
    benchAvg.textContent = `${avg.toFixed(2)} ms`;
    
    const payloadBytes = 8 + currentWidth * currentHeight * 4;
    const totalBytesProcessed = payloadBytes * successCount;
    const totalSeconds = totalDuration / 1000;
    const mbPerSec = (totalBytesProcessed / (1024 * 1024)) / totalSeconds;
    
    benchThroughput.textContent = `${mbPerSec.toFixed(2)} MB/s`;
    benchmarkResults.classList.remove('hidden');
  }
});

// Startup: Generate default grid pattern
createDefaultPattern(false);
