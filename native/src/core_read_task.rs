use std::{ffi::CString, sync::Arc};

use napi::{Env, Error, Result, Status, Task, bindgen_prelude::Float32Array};

use crate::{core_audio_read::CoreAudioRead, loaded_library::LoadedLibrary};

pub struct CoreReadTask {
    pub library: Arc<LoadedLibrary>,
    pub engine_id: u64,
    pub session_id: String,
    pub capacity: usize,
}

impl Task for CoreReadTask {
    type Output = (Vec<f32>, String);
    type JsValue = CoreAudioRead;

    fn compute(&mut self) -> Result<Self::Output> {
        let read = self.library.core_read.ok_or_else(|| {
            Error::new(
                Status::GenericFailure,
                "Native Core does not provide binary audio output",
            )
        })?;
        let session = CString::new(self.session_id.as_str())
            .map_err(|_| Error::new(Status::InvalidArg, "Invalid session ID"))?;
        let mut samples = vec![0.0; self.capacity];
        // SAFETY: The live CString and owned aligned output vector are borrowed only for this call.
        let receipt = unsafe {
            self.library.take_response(read(
                self.engine_id,
                session.as_ptr(),
                samples.as_mut_ptr(),
                samples.len(),
            ))
        }?;
        let written = serde_json::from_str::<serde_json::Value>(&receipt)
            .ok()
            .filter(|value| value.get("ok").and_then(serde_json::Value::as_bool) == Some(true))
            .and_then(|value| {
                value
                    .pointer("/data/frame/sampleCount")
                    .and_then(serde_json::Value::as_u64)
            })
            .and_then(|count| usize::try_from(count).ok())
            .filter(|count| *count <= self.capacity)
            .unwrap_or_default();
        // Do not retain the read capacity in V8 when a frame is short or the queue is empty.
        samples.truncate(written);
        samples.shrink_to_fit();
        Ok((samples, receipt))
    }

    fn resolve(&mut self, _: Env, output: Self::Output) -> Result<CoreAudioRead> {
        Ok(CoreAudioRead {
            samples: Float32Array::new(output.0),
            receipt: output.1,
        })
    }
}
