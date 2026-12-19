use crate::loaded_library::{LoadedLibrary, request_string};
use napi::{Env, Error, Result, Status, Task};
use std::sync::Arc;

pub struct DataAppendTask {
    pub library: Arc<LoadedLibrary>,
    pub request: String,
    pub pcm: Vec<u8>,
}

impl Task for DataAppendTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<String> {
        let append = self.library.data_append.ok_or_else(|| {
            Error::new(
                Status::GenericFailure,
                "Native Data does not provide binary audio append",
            )
        })?;
        let request = request_string(std::mem::take(&mut self.request))?;
        // SAFETY: The ABI borrows the live request and owned PCM vector for this synchronous call.
        unsafe {
            self.library
                .take_response(append(request.as_ptr(), self.pcm.as_ptr(), self.pcm.len()))
        }
    }

    fn resolve(&mut self, _: Env, output: String) -> Result<String> {
        Ok(output)
    }
}
