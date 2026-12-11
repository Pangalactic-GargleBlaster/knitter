// One shared WebGPU device for the whole app.

let devicePromise: Promise<GPUDevice | null> | null = null;

/** The GPU device, or null if this browser/device has no WebGPU. */
export function getGpuDevice(): Promise<GPUDevice | null> {
  devicePromise ??= requestDevice();
  return devicePromise;
}

async function requestDevice(): Promise<GPUDevice | null> {
  if (!('gpu' in navigator)) return null;
  const adapter = await navigator.gpu.requestAdapter();
  if (!adapter) return null;

  const device = await adapter.requestDevice();
  device.addEventListener('uncapturederror', (e) => {
    console.error('WebGPU error:', (e as GPUUncapturedErrorEvent).error.message);
  });
  device.lost.then((info) => {
    console.warn('WebGPU device lost:', info.message);
    // The next caller gets a fresh device. (Textures made on the old one are gone.)
    devicePromise = null;
  });
  return device;
}
