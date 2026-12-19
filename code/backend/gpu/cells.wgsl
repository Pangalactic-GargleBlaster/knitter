// Average color and brightness of every stitch cell, one thread per cell.
//
// Each cell is a rectangle of the photo. We read it from the level where the cell is about
// 32-64 texels wide, so the work per cell stays bounded however big the photo is, and average
// with exact area weights (texels cut by the cell's edge count partially). Averaging is
// done in linear light; brightness is the luminance of the average color.
//
// Level 0 is the photo itself (sRGB, rgba8); levels 1+ are the linear-RGB pyramid, whose
// own mip 0 is level 1.
//
// Output: 4 numbers per cell, row by row, top row first:
//   brightness (perceptual, sRGB-encoded luminance 0-255; -1 = cell entirely off the photo),
//   then the average color's R, G, B (sRGB 0-255).

struct Params {
  origin: vec2f,    // top-left corner of the grid, in level-0 texels
  cellSize: vec2f,  // size of one cell, in level-0 texels
  imageSize: vec2f, // the photo's size in level-0 texels (the pyramid is padded beyond it)
  grid: vec2u,      // columns, rows
  level: u32,       // level to read
}

@group(0) @binding(0) var photo: texture_2d<f32>;
@group(0) @binding(1) var pyramid: texture_2d<f32>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var<storage, read_write> cells: array<f32>;

fn srgbToLinear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

fn linearToSrgb(c: vec3f) -> vec3f {
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

/** One texel of the chosen level, in linear RGB. */
fn levelTexel(p: vec2i) -> vec3f {
  if (params.level == 0u) {
    let c = textureLoad(photo, p, 0);
    return mix(vec3f(1.0), srgbToLinear(c.rgb), c.a); // transparent (PNG) counts as white
  }
  return textureLoad(pyramid, p, i32(params.level) - 1).rgb;
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= params.grid.x || id.y >= params.grid.y) {
    return;
  }
  let first = (id.y * params.grid.x + id.x) * 4u;

  // Each level halves exactly, so a level-L texel covers a block x block square of level 0.
  let block = f32(1u << params.level);

  // The cell's rectangle, cut to the photo, in texels of the chosen level.
  let start0 = params.origin + vec2f(id.xy) * params.cellSize;
  let lo = clamp(start0, vec2f(0.0), params.imageSize) / block;
  let hi = clamp(start0 + params.cellSize, vec2f(0.0), params.imageSize) / block;
  if (hi.x <= lo.x || hi.y <= lo.y) {
    cells[first] = -1.0;
    cells[first + 1u] = 0.0;
    cells[first + 2u] = 0.0;
    cells[first + 3u] = 0.0;
    return;
  }

  // Texels along the photo's right/bottom edge are partly padding (zeros); dividing by the
  // part that is photo gives the average of just the photo.
  let photoInLevel = params.imageSize / block;

  var sum = vec3f(0.0);
  var weight = 0.0;
  let firstTexel = vec2i(floor(lo));
  let endTexel = vec2i(ceil(hi));
  for (var y = firstTexel.y; y < endTexel.y; y++) {
    let wy = min(hi.y, f32(y + 1)) - max(lo.y, f32(y));
    let coverY = min(1.0, photoInLevel.y - f32(y));
    for (var x = firstTexel.x; x < endTexel.x; x++) {
      let wx = min(hi.x, f32(x + 1)) - max(lo.x, f32(x));
      let coverX = min(1.0, photoInLevel.x - f32(x));
      sum += levelTexel(vec2i(x, y)) / (coverX * coverY) * (wx * wy);
      weight += wx * wy;
    }
  }
  let color = clamp(sum / weight, vec3f(0.0), vec3f(1.0));
  let luminance = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  let srgb = linearToSrgb(color) * 255.0;
  cells[first] = linearToSrgb(vec3f(luminance)).x * 255.0;
  cells[first + 1u] = srgb.r;
  cells[first + 2u] = srgb.g;
  cells[first + 3u] = srgb.b;
}
