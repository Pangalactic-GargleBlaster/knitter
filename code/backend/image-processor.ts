// GPU work on the photo. When a photo is loaded we upload it and build, on the GPU, a mip
// pyramid of it in linear RGB (half, quarter, ... size copies), so any later question like
// "what color and how bright is each stitch cell?" is one small, fast kernel.
//
// Level 0 is the uploaded photo itself (8 bits per channel); levels 1-6 are stored as
// 16-bit floats. Keeping level 0 in the photo's own format keeps memory close to what a
// grayscale-only pyramid used (about 80 MB for a 12-megapixel photo).

import firstLevelShader from './gpu/first-level.wgsl?raw';
import mipShader from './gpu/mip.wgsl?raw';
import cellsShader from './gpu/cells.wgsl?raw';

/** Each stitch cell's measurements, row by row, top row first. */
export interface CellSamples {
  /** Perceptual brightness 0-255, or -1 for cells entirely outside the photo. */
  brightness: Float32Array;
  /** Average color, sRGB 0-255: R, G, B for each cell (0, 0, 0 for cells outside the photo). */
  colors: Uint8Array;
}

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
 * Levels 0..6. The pyramid is padded to a multiple of 2^6 = 64 photo pixels so every level
 * is exactly half the previous one. Deeper levels would only help grids with fewer than
 * ~4 cells per side, which are cheap anyway.
 */
const MIP_LEVELS = 7;
const PAD_TO = 1 << (MIP_LEVELS - 1);
/** A cell is read from the coarsest level where it's at least this many texels across. */
const TEXELS_PER_CELL = 32;
/** Numbers per cell in the kernel's output: brightness, R, G, B. */
const CELL_FLOATS = 4;

interface Pipelines {
  firstLevel: GPUComputePipeline;
  firstLevelLayout: GPUBindGroupLayout;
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
  const pyramidStorage: GPUStorageTextureBindingLayout = { access: 'write-only', format: 'rgba16float' };

  const firstLevelLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'float' } },
      { binding: 1, visibility: compute, storageTexture: pyramidStorage },
    ],
  });
  const mipLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: compute, storageTexture: pyramidStorage },
    ],
  });
  const cellsLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: compute, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: compute, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: compute, buffer: { type: 'uniform' } },
      { binding: 3, visibility: compute, buffer: { type: 'storage' } },
    ],
  });

  const pipeline = (code: string, layout: GPUBindGroupLayout, label: string) =>
    device.createComputePipeline({
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module: device.createShaderModule({ label, code }), entryPoint: 'main' },
    });

  p = {
    firstLevel: pipeline(firstLevelShader, firstLevelLayout, 'first level'),
    firstLevelLayout,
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
    /** Level 0: the photo as uploaded (sRGB, 8 bits per channel). */
    private readonly photo: GPUTexture,
    /** Levels 1-6 in linear RGB; its own mip 0 is level 1. */
    private readonly pyramid: GPUTexture,
    /** The photo's size in texels (the pyramid is padded beyond this). */
    private readonly width: number,
    private readonly height: number,
    /** Texture texels per photo pixel (< 1 if the photo was scaled down). */
    private readonly texelsPerPixel: number,
  ) {
    this.params = device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** Upload the photo and build its mip pyramid on the GPU. */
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

    // Level 1 is half the padded size; the kernels write every texel, padding included (as 0).
    const paddedWidth = Math.ceil(width / PAD_TO) * PAD_TO;
    const paddedHeight = Math.ceil(height / PAD_TO) * PAD_TO;
    const pyramid = device.createTexture({
      size: [paddedWidth / 2, paddedHeight / 2],
      format: 'rgba16float',
      mipLevelCount: MIP_LEVELS - 1,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
    });
    /** View of pyramid level n (n >= 1). */
    const level = (n: number) => pyramid.createView({ baseMipLevel: n - 1, mipLevelCount: 1 });

    const encoder = device.createCommandEncoder({ label: 'load photo' });

    // 1. Photo -> level 1 (linear RGB, half size)
    let pass = encoder.beginComputePass();
    pass.setPipeline(pipelines.firstLevel);
    pass.setBindGroup(
      0,
      device.createBindGroup({
        layout: pipelines.firstLevelLayout,
        entries: [
          { binding: 0, resource: photo.createView() },
          { binding: 1, resource: level(1) },
        ],
      }),
    );
    pass.dispatchWorkgroups(groups(paddedWidth >> 1), groups(paddedHeight >> 1));
    pass.end();

    // 2. The rest of the pyramid, one level at a time
    for (let n = 2; n < MIP_LEVELS; n++) {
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

    return new ImageProcessor(device, pipelines, photo, pyramid, width, height, width / image.naturalWidth);
  }

  /** Average brightness and color of each cell of a columns x rows grid laid over `region`. */
  async sampleCells(region: ImageRegion, columns: number, rows: number): Promise<CellSamples> {
    if (this.busy) throw new Error('sampleCells is already running');
    this.busy = true;
    try {
      const { device, pipelines } = this;
      const s = this.texelsPerPixel;
      const cellW = (region.w * s) / columns;
      const cellH = (region.h * s) / rows;
      // Read from the level where a cell is ~32-64 texels across. Texels along a cell's edge
      // also hold a bit of the neighboring cells; with this many texels per cell that's under
      // ~1% of the cell, which matters for color (dark channels are very sensitive) more than
      // it did for brightness. The work stays small: about (texels per cell)^2 per cell.
      const level = Math.min(MIP_LEVELS - 1, Math.max(0, Math.floor(Math.log2(Math.min(cellW, cellH) / TEXELS_PER_CELL))));

      // Matches `Params` in cells.wgsl.
      const params = new ArrayBuffer(48);
      new Float32Array(params, 0, 6).set([region.x * s, region.y * s, cellW, cellH, this.width, this.height]);
      new Uint32Array(params, 24, 3).set([columns, rows, level]);
      device.queue.writeBuffer(this.params, 0, params);

      const count = columns * rows;
      const bytes = count * CELL_FLOATS * 4;
      this.ensureBuffers(bytes);

      const encoder = device.createCommandEncoder({ label: 'sample cells' });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipelines.cells);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: pipelines.cellsLayout,
          entries: [
            { binding: 0, resource: this.photo.createView() },
            { binding: 1, resource: this.pyramid.createView() },
            { binding: 2, resource: { buffer: this.params } },
            { binding: 3, resource: { buffer: this.cellsBuffer!, size: bytes } },
          ],
        }),
      );
      pass.dispatchWorkgroups(groups(columns), groups(rows));
      pass.end();
      encoder.copyBufferToBuffer(this.cellsBuffer!, 0, this.readbackBuffer!, 0, bytes);
      device.queue.submit([encoder.finish()]);

      await this.readbackBuffer!.mapAsync(GPUMapMode.READ, 0, bytes);
      const raw = new Float32Array(this.readbackBuffer!.getMappedRange(0, bytes));
      const brightness = new Float32Array(count);
      const colors = new Uint8Array(count * 3);
      for (let i = 0; i < count; i++) {
        const k = i * CELL_FLOATS;
        brightness[i] = raw[k];
        colors[i * 3] = Math.round(raw[k + 1]);
        colors[i * 3 + 1] = Math.round(raw[k + 2]);
        colors[i * 3 + 2] = Math.round(raw[k + 3]);
      }
      this.readbackBuffer!.unmap();
      return { brightness, colors };
    } finally {
      this.busy = false;
    }
  }

  destroy() {
    this.photo.destroy();
    this.pyramid.destroy();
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
