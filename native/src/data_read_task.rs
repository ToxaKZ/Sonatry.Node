use crate::audio_read::AudioRead;
use crate::loaded_library::{LoadedLibrary, request_string};
use napi::{Env, Error, Result, Status, Task};
use std::sync::Arc;

pub struct DataReadTask {
    pub library: Arc<LoadedLibrary>,
    pub request: String,
    pub capacity: usize,
}

impl Task for DataReadTask {
    type Output = (Vec<u8>, String);
    type JsValue = AudioRead;

    fn compute(&mut self) -> Result<Self::Output> {
        let read = self.library.data_read.ok_or_else(|| {
            Error::new(
                Status::GenericFailure,
                "Native Data does not provide binary audio read",
            )
        })?;
        let request = request_string(std::mem::take(&mut self.request))?;
        let mut pcm = vec![0; self.capacity];
        // SAFETY: The owned output vector stays live; the ABI writes at most the supplied capacity.
        let receipt = unsafe {
            self.library
                .take_response(read(request.as_ptr(), pcm.as_mut_ptr(), pcm.len()))
        }?;
        Ok((pcm, receipt))
    }

    fn resolve(&mut self, _: Env, output: Self::Output) -> Result<AudioRead> {
        Ok(AudioRead {
            pcm: output.0.into(),
            receipt: output.1,
        })
    }
}
