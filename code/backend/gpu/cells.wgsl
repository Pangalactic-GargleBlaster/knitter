// Average brightness of every stitch cell, one thread per cell.
//
// Each cell is a rectangle of the photo. We read it from the mip level where the cell is
// about 8-16 texels wide, so the work per cell stays small however big the photo is, and
// average with exact area weights (texels cut by the cell's edge count partially).
// Output is perceptual brightness 0-255 (sRGB-encoded luminance), or -1 for cells
// entirely outside the photo. Cells are stored row by row, top row first.

struct Params {
  origin: vec2f,    // top-left corner of the grid, in level-0 texels
  cellSize: vec2f,  // size of one cell, in level-0 texels
  imageSize: vec2f, // the photo's size in level-0 texels (the texture is padded beyond it)
  grid: vec2u,      // columns, rows
  level: u32,       // mip level to read
}

@group(0) @binding(0) var luminance: texture_2d<f32>;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read_write> cells: array<f32>;

fn linearToSrgb(y: f32) -> f32 {
  return select(1.055 * pow(y, 1.0 / 2.4) - 0.055, y * 12.92, y <= 0.0031308);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let index = id.y * params.grid.x + id.x;

  // Each level halves exactly, so a level-L texel covers a block x block square of level 0.
  let block = f32(1u << params.level);

  // The cell's rectangle, cut to the photo, in texels of the chosen level.
  let start0 = params.origin + vec2f(id.xy) * params.cellSize;
  let lo = clamp(start0, vec2f(0.0), params.imageSize) / block;
  let hi = clamp(start0 + params.cellSize, vec2f(0.0), params.imageSize) / block;
  if (hi.x <= lo.x || hi.y <= lo.y) {
    cells[index] = -1.0;
    return;
  }

  // Texels along the photo's right/bottom edge are partly padding (zeros); dividing by the
  // part that is photo gives the average of just the photo.
  let photoInLevel = params.imageSize / block;

  var sum = 0.0;
  var weight = 0.0;
  let firstTexel = vec2i(floor(lo));
  let endTexel = vec2i(ceil(hi));
  for (var y = firstTexel.y; y < endTexel.y; y++) {
    let wy = min(hi.y, f32(y + 1)) - max(lo.y, f32(y));
    let coverY = min(1.0, photoInLevel.y - f32(y));
    for (var x = firstTexel.x; x < endTexel.x; x++) {
      let wx = min(hi.x, f32(x + 1)) - max(lo.x, f32(x));
      let coverX = min(1.0, photoInLevel.x - f32(x));
      let value = textureLoad(luminance, vec2i(x, y), i32(params.level)).r / (coverX * coverY);
      sum += value * wx * wy;
      weight += wx * wy;
    }
  }
  cells[index] = linearToSrgb(sum / weight) * 255.0;
}
