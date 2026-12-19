use napi::bindgen_prelude::Float32Array;
use napi_derive::napi;

#[napi(object)]
pub struct AudioFrame {
    pub start_sample: f64,
    pub sample_rate: u32,
    pub channels: u16,
    pub samples: Float32Array,
}
