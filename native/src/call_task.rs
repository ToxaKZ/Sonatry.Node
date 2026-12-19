use crate::loaded_library::LoadedLibrary;
use napi::{Env, Result, Task};
use std::sync::Arc;

pub struct CallTask {
    pub library: Arc<LoadedLibrary>,
    pub request: String,
}

impl Task for CallTask {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> Result<String> {
        self.library.call(std::mem::take(&mut self.request))
    }

    fn resolve(&mut self, _: Env, output: String) -> Result<String> {
        Ok(output)
    }
}
