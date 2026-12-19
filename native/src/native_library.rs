use crate::call_task::CallTask;
use crate::core_audio_task::CoreAudioTask;
use crate::core_read_task::CoreReadTask;
use crate::data_append_task::DataAppendTask;
use crate::data_read_task::DataReadTask;
use crate::loaded_library::LoadedLibrary;
use napi::bindgen_prelude::{AsyncTask, Buffer};
use napi::{Error, Result, Status};
use napi_derive::napi;
use std::sync::Arc;

#[napi]
pub struct NativeLibrary {
    library: Arc<LoadedLibrary>,
}

#[napi]
impl NativeLibrary {
    #[napi(constructor)]
    pub fn new(path: String, kind: String) -> Result<Self> {
        Ok(Self {
            library: LoadedLibrary::load(path, kind)?,
        })
    }

    #[napi]
    pub fn call(&self, request: String) -> AsyncTask<CallTask> {
        AsyncTask::new(CallTask {
            library: self.library.clone(),
            request,
        })
    }

    #[napi]
    pub fn write_audio(
        &self,
        engine_id: f64,
        session_id: String,
        track_id: String,
        frame: AudioFrame,
    ) -> Result<AsyncTask<CoreAudioTask>> {
        let engine_id = integer(engine_id, "engine ID")?;
        let AudioFrame {
            start_sample,
            sample_rate,
            channels,
            samples,
        } = frame;
        let start_sample = integer(start_sample, "sample position")?;
        if samples.len() > 2_097_152
            || channels == 0
            || channels > 8
            || !samples.len().is_multiple_of(usize::from(channels))
        {
            return Err(Error::new(
                Status::InvalidArg,
                "Audio frame must fit 8 MiB and contain complete interleaved frames",
            ));
        }
        // Workers own a snapshot so JavaScript can reuse its input after this call returns.
        Ok(AsyncTask::new(CoreAudioTask {
            library: self.library.clone(),
            engine_id,
            session_id,
            track_id,
            start_sample,
            sample_rate,
            channels,
            samples: samples.to_vec(),
        }))
    }

    #[napi]
    pub fn append_audio(&self, request: String, pcm: Buffer) -> Result<AsyncTask<DataAppendTask>> {
        if pcm.len() > 8_388_608 || !pcm.len().is_multiple_of(2) {
            return Err(Error::new(
                Status::InvalidArg,
                "PCM16 append must fit 8 MiB and contain complete samples",
            ));
        }
        Ok(AsyncTask::new(DataAppendTask {
            library: self.library.clone(),
            request,
            pcm: pcm.to_vec(),
        }))
    }

    #[napi]
    pub fn read_audio(&self, request: String, capacity: u32) -> Result<AsyncTask<DataReadTask>> {
        if capacity > 8_388_608 {
            return Err(Error::new(Status::InvalidArg, "Audio read exceeds 8 MiB"));
        }
        Ok(AsyncTask::new(DataReadTask {
            library: self.library.clone(),
            request,
            capacity: capacity as usize,
        }))
    }

    #[napi]
    pub fn read_core_audio(
        &self,
        engine_id: f64,
        session_id: String,
        capacity: u32,
    ) -> Result<AsyncTask<CoreReadTask>> {
        if !(1..=2_097_152).contains(&capacity) {
            return Err(Error::new(
                Status::InvalidArg,
                "Core audio read requires 1–2097152 sample capacity",
            ));
        }
        Ok(AsyncTask::new(CoreReadTask {
            library: self.library.clone(),
            engine_id: integer(engine_id, "engine ID")?,
            session_id,
            capacity: capacity as usize,
        }))
    }
}

fn integer(value: f64, field: &str) -> Result<u64> {
    if !value.is_finite() || value < 0.0 || value.fract() != 0.0 || value > 9_007_199_254_740_991.0
    {
        return Err(Error::new(Status::InvalidArg, format!("Invalid {field}")));
    }
    Ok(value as u64)
}
use crate::audio_frame::AudioFrame;
