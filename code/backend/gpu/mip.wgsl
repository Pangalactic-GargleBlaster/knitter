// One pyramid level -> the next (exactly half size): each output texel is the average of a
// 2x2 block, in linear RGB. Runs once per level when a photo is loaded.

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var halved: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(halved);
  if (id.x >= size.x || id.y >= size.y) {
    return;
  }
  let base = vec2i(id.xy) * 2;
  let sum = textureLoad(source, base, 0).rgb
          + textureLoad(source, base + vec2i(1, 0), 0).rgb
          + textureLoad(source, base + vec2i(0, 1), 0).rgb
          + textureLoad(source, base + vec2i(1, 1), 0).rgb;
  textureStore(halved, vec2i(id.xy), vec4f(sum * 0.25, 1.0));
}
