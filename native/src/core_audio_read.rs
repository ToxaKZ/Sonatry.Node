use napi::bindgen_prelude::Float32Array;
use napi_derive::napi;

#[napi(object)]
pub struct CoreAudioRead {
    pub samples: Float32Array,
    pub receipt: String,
}
