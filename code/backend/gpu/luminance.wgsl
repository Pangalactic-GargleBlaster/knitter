// Photo (sRGB) -> linear luminance, one thread per pixel.
// Runs once when a photo is loaded; everything else reads this single-channel texture.
// The luminance texture is a bit bigger than the photo (padded to a multiple of 64 so
// every mip level halves exactly); the padding stays 0 and cells.wgsl accounts for it.

@group(0) @binding(0) var photo: texture_2d<f32>;
@group(0) @binding(1) var luminance: texture_storage_2d<r32float, write>;

fn srgbToLinear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(photo);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let p = textureLoad(photo, vec2i(id.xy), 0);
  let y = dot(srgbToLinear(p.rgb), vec3f(0.2126, 0.7152, 0.0722));
  // Transparent pixels (PNGs) count as white.
  textureStore(luminance, vec2i(id.xy), vec4f(mix(1.0, y, p.a), 0.0, 0.0, 1.0));
}
