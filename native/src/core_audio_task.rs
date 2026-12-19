use crate::loaded_library::LoadedLibrary;
use napi::{Env, Error, Result, Status, Task};
use std::ffi::CString;
use std::sync::Arc;

pub struct CoreAudioTask {
    pub library: Arc<LoadedLibrary>,
    pub engine_id: u64,
    pub session_id: String,
    pub track_id: String,
    pub start_sample: u64,
    pub sample_rate: u32,
    pub channels: u16,
    pub samples: Vec<f32>,
}

impl Task for CoreAudioTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<String> {
        let write = self.library.core_write.ok_or_else(|| {
            Error::new(
                Status::GenericFailure,
                "Native Core does not provide binary audio input",
            )
        })?;
        let session = CString::new(self.session_id.as_str())
            .map_err(|_| Error::new(Status::InvalidArg, "Invalid session ID"))?;
        let track = CString::new(self.track_id.as_str())
            .map_err(|_| Error::new(Status::InvalidArg, "Invalid track ID"))?;
        // SAFETY: The ABI only borrows the live CStrings and owned sample vector during this call.
        unsafe {
            self.library.take_response(write(
                self.engine_id,
                session.as_ptr(),
                track.as_ptr(),
                self.start_sample,
                self.sample_rate,
                self.channels,
                self.samples.as_ptr(),
                self.samples.len(),
            ))
        }
    }

    fn resolve(&mut self, _: Env, output: String) -> Result<String> {
        Ok(output)
    }
}
