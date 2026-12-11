// GPU work on the photo. When a photo is loaded we build, on the GPU:
//   1. a single-channel luminance (grayscale) texture, and
//   2. its mip pyramid (half, quarter, ... size copies),
// so any later question like "how bright is each stitch cell?" is one small, fast kernel.

import luminanceShader from './gpu/luminance.wgsl?raw';
import mipShader from './gpu/mip.wgsl?raw';
import cellsShader from './gpu/cells.wgsl?raw';

/** A rectangle of the photo, in the photo's own pixels. */
export interface ImageRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Photos are scaled down to at most this many pixels on the long side (plenty for knitting). */
const MAX_TEXTURE_SIZE = 4096;
const WORKGROUP = 8;
/**
 * Mip levels 0..6. The grayscale texture is padded to a multiple of 2^6 = 64 so every level
 * is exactly half the previous one. Deeper levels would only help grids with fewer than
 * ~4 cells per side, which are cheap anyway.
 */
const MIP_LEVELS = 7;
const PAD_TO = 1 << (MIP_LEVELS - 1);

interface Pipelines {
  luminance: GPUComputePipeline;
  luminanceLayout: GPUBindGroupLayout;
  mip: GPUComputePipeline;
  mipLayout: GPUBindGroupLayout;
  cells: GPUComputePipeline;
  cellsLayout: GPUBindGroupLayout;
}

const pipelineCache = new WeakMap<GPUDevice, Pipelines>();

function getPipelines(device: GPUDevice): Pipelines {
  let p = pipelineCache.get(device);
  if (p) return p;

  const compute = GPUShaderStage.COMPUTE;
  const lumStorage: GPUStorageTextureBindingLayout = { access: 'write-only', format: 'r32float' };

  const luminanceLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'float' } },
      { binding: 1, visibility: compute, storageTexture: lumStorage },
    ],
  });
  const mipLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: compute, storageTexture: lumStorage },
    ],
  });
  const cellsLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: compute, buffer: { type: 'uniform' } },
      { binding: 2, visibility: compute, buffer: { type: 'storage' } },
    ],
  });

  const pipeline = (code: string, layout: GPUBindGroupLayout, label: string) =>
    device.createComputePipeline({
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' },
    });

  p = {
    luminance: pipeline(luminanceShader, luminanceLayout, 'luminance'),
    luminanceLayout,
    mip: pipeline(mipShader, mipLayout, 'mip'),
    mipLayout,
    cells: pipeline(cellsShader, cellsLayout, 'cells'),
    cellsLayout,
  };
  pipelineCache.set(device, p);
  return p;
}

const groups = (n: number) => Math.ceil(n / WORKGROUP);

export class ImageProcessor {
  private readonly params: GPUBuffer;
  private cellsBuffer: GPUBuffer | null = null;
  private readbackBuffer: GPUBuffer | null = null;
  private busy = false;

  private constructor(
    private readonly device: GPUDevice,
    private readonly pipelines: Pipelines,
    /** Grayscale photo with its mip pyramid. */
    private readonly luminance: GPUTexture,
    /** The photo's size in texels (the texture itself is padded beyond this). */
    private readonly width: number,
    private readonly height: number,
    /** Texture texels per photo pixel (< 1 if the photo was scaled down). */
    private readonly texelsPerPixel: number,
  ) {
    this.params = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** Upload the photo and build the grayscale mip pyramid on the GPU. */
  static async create(device: GPUDevice, image: HTMLImageElement): Promise<ImageProcessor> {
    const pipelines = getPipelines(device);
    const maxSize = Math.min(MAX_TEXTURE_SIZE, device.limits.maxTextureDimension2D);
    const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));

    // Big photos are scaled down while copying (the browser does this on the GPU too).
    let source: ImageBitmap | OffscreenCanvas;
    if (scale < 1) {
      source = new OffscreenCanvas(width, height);
      const ctx = source.getContext('2d')!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, width, height);
    } else {
      source = await createImageBitmap(image);
    }

    const photo = device.createTexture({
      size: [width, height],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    device.queue.copyExternalImageToTexture({ source }, { texture: photo }, [width, height]);
    if (source instanceof ImageBitmap) source.close();

    // New textures start as all zeros, so the padding stays 0.
    const paddedWidth = Math.ceil(width / PAD_TO) * PAD_TO;
    const paddedHeight = Math.ceil(height / PAD_TO) * PAD_TO;
    const luminance = device.createTexture({
      size: [paddedWidth, paddedHeight],
      format: 'r32float',
      mipLevelCount: MIP_LEVELS,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
    const level = (n: number) => luminance.createView({ baseMipLevel: n, mipLevelCount: 1 });

    const encoder = device.createCommandEncoder({ label: 'load photo' });

    // 1. Color -> grayscale
    let pass = encoder.beginComputePass();
    pass.setPipeline(pipelines.luminance);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipelines.luminanceLayout,
        entries: [
          { binding: 0, resource: photo.createView() },
          { binding: 1, resource: level(0) },
        ],
      }),
    );
    pass.dispatchWorkgroups(groups(width), groups(height));
    pass.end();

    // 2. Mip pyramid, one level at a time
    for (let n = 1; n < MIP_LEVELS; n++) {
      pass = encoder.beginComputePass();
      pass.setPipeline(pipelines.mip);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipelines.mipLayout,
          entries: [
            { binding: 0, resource: level(n - 1) },
            { binding: 1, resource: level(n) },
          ],
        }),
      );
      pass.dispatchWorkgroups(groups(paddedWidth >> n), groups(paddedHeight >> n));
      pass.end();
    }

    device.queue.submit([encoder.finish()]);
    await device.queue.onSubmittedWorkDone();
    photo.destroy(); // only the grayscale pyramid is kept

    return new ImageProcessor(device, pipelines, luminance, width, height, width / image.naturalWidth);
  }

  /**
   * Average brightness (0-255) of each cell of a columns x rows grid laid over `region`.
   * Row by row, top row first; -1 for cells entirely outside the photo.
   */
  async sampleCells(region: ImageRegion, columns: number, rows: number): Promise<Float32Array> {
    if (this.busy) throw new Error('sampleCells is already running');
    this.busy = true;
    try {
      const { device, pipelines } = this;
      const s = this.texelsPerPixel;
      const cellW = (region.w * s) / columns;
      const cellH = (region.h * s) / rows;
      // Read from the level where a cell is ~8-16 texels across: accurate, and bounded work.
      const level = Math.min(
        this.luminance.mipLevelCount - 1,
        Math.max(0, Math.floor(Math.log2(Math.min(cellW, cellH) / 8))),
      );

      // Matches `Params` in cells.wgsl.
      const params = new ArrayBuffer(48);
      new Float32Array(params, 0, 6).set([region.x * s, region.y * s, cellW, cellH, this.width, this.height]);
      new Uint32Array(params, 24, 3).set([columns, rows, level]);
      device.queue.writeBuffer(this.params, 0, params);

      const bytes = columns * rows * 4;
      this.ensureBuffers(bytes);

      const encoder = device.createCommandEncoder({ label: 'sample cells' });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipelines.cells);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipelines.cellsLayout,
          entries: [
            { binding: 0, resource: this.luminance.createView() },
            { binding: 1, resource: { buffer: this.params } },
            { binding: 2, resource: { buffer: this.cellsBuffer!, size: bytes } },
          ],
        }),
      );
      pass.dispatchWorkgroups(groups(columns), groups(rows));
      pass.end();
      encoder.copyBufferToBuffer(this.cellsBuffer!, 0, this.readbackBuffer!, 0, bytes);
      device.queue.submit([encoder.finish()]);

      await this.readbackBuffer!.mapAsync(GPUMapMode.READ, 0, bytes);
      const result = new Float32Array(this.readbackBuffer!.getMappedRange(0, bytes).slice(0));
      this.readbackBuffer!.unmap();
      return result;
    } finally {
      this.busy = false;
    }
  }

  destroy() {
    this.luminance.destroy();
    this.params.destroy();
    this.cellsBuffer?.destroy();
    this.readbackBuffer?.destroy();
  }

  private ensureBuffers(bytes: number) {
    if (this.cellsBuffer && this.cellsBuffer.size >= bytes) return;
    this.cellsBuffer?.destroy();
    this.readbackBuffer?.destroy();
    this.cellsBuffer = this.device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    this.readbackBuffer = this.device.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
  }
}
