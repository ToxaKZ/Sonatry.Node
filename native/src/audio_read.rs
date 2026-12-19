use napi::bindgen_prelude::Buffer;
use napi_derive::napi;

#[napi(object)]
pub struct AudioRead {
    pub pcm: Buffer,
    pub receipt: String,
}
