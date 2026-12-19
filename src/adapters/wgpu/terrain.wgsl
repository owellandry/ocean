struct Camera {
    view_proj: mat4x4<f32>,
    eye: vec4<f32>,
    sun: vec4<f32>,
    sky: vec4<f32>,
}

@group(0) @binding(0)
var<uniform> camera: Camera;

struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) world: vec3<f32>,
    @location(1) color: vec3<f32>,
    @location(2) @interpolate(flat) normal: vec3<f32>,
}

@vertex
fn vs_main(
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
) -> VsOut {
    var out: VsOut;
    out.clip = camera.view_proj * vec4<f32>(position, 1.0);
    out.world = position;
    out.color = color;
    out.normal = normal;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let n = normalize(in.normal);
    let sun = normalize(camera.sun.xyz);
    let ndotl = clamp(dot(n, sun), 0.0, 1.0);
    // Half-Lambert keeps the shadow side of a facet readable.
    let light = 0.42 + 0.7 * (ndotl * 0.5 + 0.5);
    let warm = mix(vec3<f32>(0.78, 0.86, 1.0), vec3<f32>(1.06, 1.0, 0.9), ndotl);
    var rgb = in.color * light * warm;
    let dist = distance(in.world, camera.eye.xyz);
    let fog = smoothstep(52.0, 125.0, dist);
    rgb = mix(rgb, camera.sky.rgb, fog);
    return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
