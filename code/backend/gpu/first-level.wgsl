// Photo (sRGB, rgba8) -> mip level 1 of the linear-RGB pyramid, one thread per output texel.
// Each output texel is the average of a 2x2 block of photo pixels, in linear light.
//
// The pyramid is padded so every level halves exactly (see image-processor.ts). Photo
// pixels beyond the photo's edge count as 0 here; cells.wgsl divides that back out.
// (Level 0 isn't stored: cells.wgsl reads it straight from the photo.)

@group(0) @binding(0) var photo: texture_2d<f32>;
@group(0) @binding(1) var halved: texture_storage_2d<rgba16float, write>;

fn srgbToLinear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

/** One photo pixel in linear RGB; transparent pixels (PNGs) count as white, outside = 0. */
fn photoPixel(p: vec2i, size: vec2i) -> vec3f {
  if (p.x >= size.x || p.y >= size.y) {
    return vec3f(0.0);
  }
  let c = textureLoad(photo, p, 0);
  return mix(vec3f(1.0), srgbToLinear(c.rgb), c.a);
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let outSize = textureDimensions(halved);
  if (id.x >= outSize.x || id.y >= outSize.y) {
    return;
  }
  let size = vec2i(textureDimensions(photo));
  let base = vec2i(id.xy) * 2;
  let sum = photoPixel(base, size)
          + photoPixel(base + vec2i(1, 0), size)
          + photoPixel(base + vec2i(0, 1), size)
          + photoPixel(base + vec2i(1, 1), size);
  textureStore(halved, vec2i(id.xy), vec4f(sum * 0.25, 1.0));
}
